import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const isPitch = process.argv.includes("--pitch");
const VIDEO_ROOT = resolve(import.meta.dirname, "..");

const RAW_PATH = resolve(VIDEO_ROOT, isPitch ? "out/tripbar-pitch-raw.mp4" : "out/tripbar-raw.mp4");
const FINAL_PATH = resolve(
  VIDEO_ROOT,
  isPitch ? "out/tripbar-pitch-demo-1080p60.mp4" : "out/tripbar-userflow-1080p60.mp4",
);
const AUDIT_DIR = resolve(VIDEO_ROOT, isPitch ? "out/audit-frames-pitch" : "out/audit-frames");
const PROBE_PATH = resolve(VIDEO_ROOT, isPitch ? "out/probe-pitch.json" : "out/probe.json");

const REMOTION_FFMPEG = resolve(
  VIDEO_ROOT,
  "node_modules/.pnpm/@remotion+compositor-win32-x64-msvc@4.0.550/node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe",
);
const REMOTION_FFPROBE = resolve(
  VIDEO_ROOT,
  "node_modules/.pnpm/@remotion+compositor-win32-x64-msvc@4.0.550/node_modules/@remotion/compositor-win32-x64-msvc/ffprobe.exe",
);

if (!existsSync(REMOTION_FFMPEG) || !existsSync(REMOTION_FFPROBE)) {
  throw new Error(
    `Missing Remotion bundled FFmpeg/FFprobe binaries. Expected:\n- ${REMOTION_FFMPEG}\n- ${REMOTION_FFPROBE}`,
  );
}

const FFMPEG_BIN = REMOTION_FFMPEG;
const FFPROBE_BIN = REMOTION_FFPROBE;

if (!existsSync(RAW_PATH)) {
  throw new Error(`Missing raw render: ${RAW_PATH}`);
}

rmSync(AUDIT_DIR, { recursive: true, force: true });
mkdirSync(AUDIT_DIR, { recursive: true });

function buildLoudnormFilter() {
  if (!isPitch) {
    return "loudnorm=I=-14:TP=-1.5:LRA=11";
  }

  console.log("Pass 1/2: Analyzing EBU R128 loudness stats...");
  const pass1 = spawnSync(
    FFMPEG_BIN,
    [
      "-hide_banner",
      "-nostats",
      "-i",
      RAW_PATH,
      "-af",
      "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json",
      "-vn",
      "-f",
      "null",
      "-",
    ],
    { encoding: "utf8" },
  );

  if (pass1.status !== 0) {
    throw new Error(
      `FFmpeg loudnorm pass 1 failed (exit ${String(pass1.status)}):\n${pass1.stderr}`,
    );
  }

  const stderr = pass1.stderr || "";
  const match = stderr.match(/\{\s*"input_i"[\s\S]*?\}/);
  if (!match) {
    throw new Error(`Could not parse loudnorm JSON from pass 1 stderr:\n${stderr}`);
  }

  const stats = JSON.parse(match[0]);
  console.log("Pass 1 stats:", {
    input_i: stats.input_i,
    input_tp: stats.input_tp,
    input_lra: stats.input_lra,
    input_thresh: stats.input_thresh,
    target_offset: stats.target_offset,
  });

  return [
    "loudnorm=I=-14",
    "TP=-1.5",
    "LRA=11",
    `measured_I=${stats.input_i}`,
    `measured_TP=${stats.input_tp}`,
    `measured_LRA=${stats.input_lra}`,
    `measured_thresh=${stats.input_thresh}`,
    `offset=${stats.target_offset}`,
    "linear=true",
    "print_format=summary",
  ].join(":");
}

const loudnormFilter = buildLoudnormFilter();

console.log(
  isPitch
    ? "Pass 2/2: Mastering 120s 1080p60 pitch demo MP4 with linear loudnorm..."
    : "Mastering final 1080p60 MP4 with Remotion FFmpeg...",
);

const masterRes = spawnSync(
  FFMPEG_BIN,
  [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    RAW_PATH,
    "-c:v",
    "libx264",
    "-crf",
    "16",
    "-preset",
    isPitch ? "medium" : "slow",
    "-pix_fmt",
    "yuv420p",
    "-r",
    "60",
    "-vsync",
    "cfr",
    "-movflags",
    "+faststart",
    "-af",
    loudnormFilter,
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-ar",
    "48000",
    FINAL_PATH,
  ],
  { stdio: "inherit" },
);

if (masterRes.status !== 0) {
  throw new Error(`FFmpeg master encode failed (exit ${String(masterRes.status)})`);
}

// Probe and verify contract
const probeRes = spawnSync(
  FFPROBE_BIN,
  ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", FINAL_PATH],
  { encoding: "utf8" },
);
if (probeRes.status !== 0) {
  throw new Error(`ffprobe failed (exit ${String(probeRes.status)})`);
}
const probe = JSON.parse(probeRes.stdout);
writeFileSync(PROBE_PATH, JSON.stringify(probe, null, 2), "utf8");

const videoStream = probe.streams.find((s) => s.codec_type === "video");
const audioStream = probe.streams.find((s) => s.codec_type === "audio");
console.log("VERIFIED MASTER:", {
  file: FINAL_PATH,
  sizeMB: (Number(probe.format.size) / (1024 * 1024)).toFixed(2),
  durationSec: Number(probe.format.duration).toFixed(2),
  resolution: `${videoStream?.width}x${videoStream?.height}`,
  fps: videoStream?.r_frame_rate,
  pixFmt: videoStream?.pix_fmt,
  videoCodec: videoStream?.codec_name,
  audioCodec: audioStream?.codec_name,
  sampleRate: audioStream?.sample_rate,
});

// Extract audit frames across all scenes
const timestamps = isPitch
  ? [
      { label: "01-hook-spike-1.7s", ts: "1.7" },
      { label: "02-hook-rwa-8s", ts: "8.0" },
      { label: "03-hook-brand-13.5s", ts: "13.5" },
      { label: "04-demo-100x-21.5s", ts: "21.5" },
      { label: "05-demo-inspect-34s", ts: "34.0" },
      { label: "06-demo-policy-44s", ts: "44.0" },
      { label: "07-demo-guard-54s", ts: "54.0" },
      { label: "08-demo-selfdeploy-63.5s", ts: "63.5" },
      { label: "09-demo-3d-72s", ts: "72.0" },
      { label: "10-demo-climax-81.5s", ts: "81.5" },
      { label: "11-demo-explorer-87s", ts: "87.0" },
      { label: "12-outro-eco-94s", ts: "94.0" },
      { label: "13-outro-moat-102.5s", ts: "102.5" },
      { label: "14-outro-road-110s", ts: "110.0" },
      { label: "15-outro-scramble-114.6s", ts: "114.6" },
      { label: "16-outro-cta-118.5s", ts: "118.5" },
    ]
  : [
      { label: "01-cold-open-3s", ts: "3.0" },
      { label: "02-monitor-hero-9s", ts: "9.0" },
      { label: "03-policy-lab-20s", ts: "20.0" },
      { label: "04-attack-3d-32s", ts: "32.0" },
      { label: "05-proof-ledger-37s", ts: "37.0" },
      { label: "06-outro-45s", ts: "45.0" },
    ];

for (const shot of timestamps) {
  const frameOut = resolve(AUDIT_DIR, `${shot.label}.png`);
  const fRes = spawnSync(
    FFMPEG_BIN,
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-ss",
      shot.ts,
      "-i",
      FINAL_PATH,
      "-frames:v",
      "1",
      frameOut,
    ],
    { stdio: "inherit" },
  );
  if (fRes.status !== 0) {
    throw new Error(`Frame extraction failed at ${shot.ts}s`);
  }
}

if (isPitch) {
  console.log("Stitching 2 labeled 4x2 contact sheets...");
  const pyScript = `
import os, glob
from PIL import Image, ImageDraw
d = r"${AUDIT_DIR}"
files = sorted(glob.glob(os.path.join(d, "*.png")))
for idx in range(0, len(files), 8):
    batch = files[idx:idx+8]
    sheet = Image.new("RGB", (2560, 720), (14, 16, 22))
    draw = ImageDraw.Draw(sheet)
    for i, fp in enumerate(batch):
        im = Image.open(fp).convert("RGB").resize((640, 360))
        r, c = divmod(i, 4)
        y = r * 360
        x = c * 640
        sheet.paste(im, (x, y))
        lbl = os.path.basename(fp).replace(".png", "")
        draw.rectangle([x + 8, y + 8, x + 240, y + 36], fill=(0, 0, 0))
        draw.text((x + 14, y + 15), lbl, fill=(255, 215, 0))
    out_p = os.path.join(d, f"audit_sheet_{idx // 8 + 1}.jpg")
    sheet.save(out_p, quality=88)
    print("SAVED SHEET:", out_p, len(batch), "frames")
`;
  const pyRes = spawnSync("python", ["-c", pyScript], { stdio: "inherit" });
  if (pyRes.status !== 0) {
    console.warn("Python Pillow contact sheet skipped (raw PNGs remain available).");
  }
}

console.log(`Extracted ${String(timestamps.length)} audit frames into ${AUDIT_DIR}`);
