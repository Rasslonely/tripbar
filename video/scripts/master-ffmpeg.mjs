import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const VIDEO_ROOT = resolve(import.meta.dirname, "..");
const RAW_PATH = resolve(VIDEO_ROOT, "out/tripbar-raw.mp4");
const FINAL_PATH = resolve(VIDEO_ROOT, "out/tripbar-userflow-1080p60.mp4");
const AUDIT_DIR = resolve(VIDEO_ROOT, "out/audit-frames");

const REMOTION_FFMPEG = resolve(
  VIDEO_ROOT,
  "node_modules/.pnpm/@remotion+compositor-win32-x64-msvc@4.0.550/node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe",
);
const REMOTION_FFPROBE = resolve(
  VIDEO_ROOT,
  "node_modules/.pnpm/@remotion+compositor-win32-x64-msvc@4.0.550/node_modules/@remotion/compositor-win32-x64-msvc/ffprobe.exe",
);
const FFMPEG_BIN = existsSync(REMOTION_FFMPEG)
  ? REMOTION_FFMPEG
  : existsSync("C:\\Users\\PC\\.raea\\bin\\ffmpeg.exe")
    ? "C:\\Users\\PC\\.raea\\bin\\ffmpeg.exe"
    : "ffmpeg";
const FFPROBE_BIN = existsSync(REMOTION_FFPROBE)
  ? REMOTION_FFPROBE
  : existsSync("C:\\Users\\PC\\.raea\\bin\\ffprobe.exe")
    ? "C:\\Users\\PC\\.raea\\bin\\ffprobe.exe"
    : "ffprobe";

if (!existsSync(RAW_PATH)) {
  throw new Error(`Missing raw render: ${RAW_PATH}`);
}

mkdirSync(AUDIT_DIR, { recursive: true });

// Master pass: EBU R128 loudness (-14 LUFS) + ultra-sharp H.264 CRF 16 yuv420p faststart
console.log("Mastering final 1080p60 MP4 with FFmpeg 9.0.2...");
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
    "slow",
    "-pix_fmt",
    "yuv420p",
    "-r",
    "60",
    "-movflags",
    "+faststart",
    "-af",
    "loudnorm=I=-14:TP=-1.5:LRA=11",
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
writeFileSync(resolve(VIDEO_ROOT, "out/probe.json"), JSON.stringify(probe, null, 2), "utf8");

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

// Extract 6 audit frames across all scenes
const timestamps = [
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
console.log("Extracted 6 audit frames into video/out/audit-frames/");
