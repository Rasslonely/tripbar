import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const VIDEO_ROOT = resolve(import.meta.dirname, "..");
const SFX_DIR = resolve(VIDEO_ROOT, "public/sfx");
const TMP_DIR = resolve(SFX_DIR, "_ov_tmp");

const RAEA_FFMPEG = "C:\\Users\\PC\\.raea\\bin\\ffmpeg.exe";
const REMOTION_FFMPEG = resolve(
  VIDEO_ROOT,
  "node_modules/.pnpm/@remotion+compositor-win32-x64-msvc@4.0.550/node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe",
);
const AUDIO_FFMPEG = existsSync(RAEA_FFMPEG) ? RAEA_FFMPEG : REMOTION_FFMPEG;

if (!existsSync(AUDIO_FFMPEG)) {
  throw new Error(`Missing FFmpeg binary for audio DSP: ${AUDIO_FFMPEG}`);
}

mkdirSync(SFX_DIR, { recursive: true });
mkdirSync(TMP_DIR, { recursive: true });

const OPENVERSE_ASSETS = [
  {
    out: "ov-bgm-cc0.wav",
    title: "Chillout - IT Man 128bpm (CC0)",
    url: "https://cdn.freesound.org/previews/628/628377_16058-hq.mp3",
    fallbackUrl: "https://cdn.freesound.org/previews/51/51230_179538-hq.mp3",
    isBgm: true,
    filter:
      "highpass=f=40,lowpass=f=5800,afade=t=in:st=0:d=1.2,afade=t=out:st=117.5:d=3.5,loudnorm=I=-16:TP=-2:LRA=9",
    durationSec: 121,
  },
  {
    out: "ov-whoosh-fast.wav",
    title: "whoosh.wav (CC0)",
    url: "https://cdn.freesound.org/previews/332/332003_2567799-hq.mp3",
    maxSec: 0.65,
    filter:
      "silenceremove=start_periods=1:start_threshold=-45dB,afade=t=out:st=0.50:d=0.15,loudnorm=I=-15:TP=-1.5:LRA=9",
  },
  {
    out: "ov-whoosh-deep.wav",
    title: "Deep Whoosh #1 (CC0)",
    url: "https://cdn.freesound.org/previews/351/351256_2247456-hq.mp3",
    maxSec: 0.75,
    filter:
      "silenceremove=start_periods=1:start_threshold=-45dB,afade=t=out:st=0.60:d=0.15,loudnorm=I=-15:TP=-1.5:LRA=9",
  },
  {
    out: "ov-impact-sub.wav",
    title: "Cinematic impact.wav (CC0)",
    url: "https://cdn.freesound.org/previews/546/546622_12197619-hq.mp3",
    maxSec: 1.15,
    filter:
      "silenceremove=start_periods=1:start_threshold=-45dB,afade=t=out:st=0.90:d=0.25,loudnorm=I=-14:TP=-1.5:LRA=9",
  },
  {
    out: "ov-lever-snap.wav",
    title: "switching_a_rattling_lever_with_room_ambience.wav (CC0)",
    url: "https://cdn.freesound.org/previews/623/623712_13793250-hq.mp3",
    maxSec: 0.48,
    filter:
      "silenceremove=start_periods=1:start_threshold=-45dB,afade=t=out:st=0.40:d=0.08,loudnorm=I=-14:TP=-1.5:LRA=9",
  },
  {
    out: "ov-click-a.wav",
    title: "SFX UI Button Click (CC0)",
    url: "https://cdn.freesound.org/previews/253/253168_4404552-hq.mp3",
    maxSec: 0.18,
    filter: "silenceremove=start_periods=1:start_threshold=-45dB,loudnorm=I=-15:TP=-1.5:LRA=9",
  },
  {
    out: "ov-click-b.wav",
    title: "UI Button Click (CC0)",
    url: "https://cdn.freesound.org/previews/467/467951_6769414-hq.mp3",
    maxSec: 0.16,
    filter: "silenceremove=start_periods=1:start_threshold=-45dB,loudnorm=I=-15:TP=-1.5:LRA=9",
  },
  {
    out: "ov-glitch.wav",
    title: "interference.aif (CC0)",
    url: "https://cdn.freesound.org/previews/58/58929_593503-hq.mp3",
    maxSec: 0.42,
    filter:
      "silenceremove=start_periods=1:start_threshold=-45dB,afade=t=out:st=0.34:d=0.08,loudnorm=I=-15:TP=-1.5:LRA=9",
  },
  {
    out: "ov-riser.wav",
    title: "Inhale with glass.wav (CC0)",
    url: "https://cdn.freesound.org/previews/608/608217_11586128-hq.mp3",
    maxSec: 1.75,
    filter:
      "silenceremove=start_periods=1:start_threshold=-45dB,afade=t=out:st=1.60:d=0.15,loudnorm=I=-15:TP=-1.5:LRA=9",
  },
];

async function downloadFile(url, destPath, timeoutMs = 25000) {
  const res = await fetch(url, {
    headers: { "User-Agent": "Tripbar-Audio-Curator/1.0" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${String(res.status)} fetching ${url}`);
  }
  const ab = await res.arrayBuffer();
  if (ab.byteLength < 512) {
    throw new Error(`Tiny/empty body (${String(ab.byteLength)}B) from ${url}`);
  }
  writeFileSync(destPath, Buffer.from(ab));
}

function transcodeToWav(inPath, outPath, asset) {
  const args = ["-y", "-hide_banner", "-loglevel", "error"];
  if (asset.isBgm) {
    args.push("-stream_loop", "-1", "-i", inPath, "-t", String(asset.durationSec));
  } else {
    args.push("-i", inPath, "-t", String(asset.maxSec));
  }
  args.push("-af", asset.filter, "-ac", "2", "-ar", "48000", "-c:a", "pcm_s16le", outPath);

  const res = spawnSync(AUDIO_FFMPEG, args, { encoding: "utf8" });
  if (res.status !== 0) {
    throw new Error(`FFmpeg transcode failed for ${asset.out}: ${res.stderr}`);
  }
}

const creditsLines = [
  "# Tripbar Video V2 — Openverse Public Domain (CC0) Audio Credits",
  "# Sourced via https://api.openverse.org/v1/audio/ (Freesound CC0)",
  "",
];
let okCount = 0;
let failCount = 0;

for (const asset of OPENVERSE_ASSETS) {
  const tmpMp3 = resolve(TMP_DIR, `${asset.out}.mp3`);
  const outWav = resolve(SFX_DIR, asset.out);
  let usedUrl = asset.url;
  let downloaded = false;

  try {
    await downloadFile(asset.url, tmpMp3);
    downloaded = true;
  } catch (err) {
    console.warn(`[openverse] Primary failed for ${asset.out}: ${err.message}`);
    if (asset.fallbackUrl) {
      try {
        usedUrl = asset.fallbackUrl;
        await downloadFile(asset.fallbackUrl, tmpMp3);
        downloaded = true;
        console.log(`[openverse] Fallback downloaded for ${asset.out}`);
      } catch (fbErr) {
        console.warn(`[openverse] Fallback failed for ${asset.out}: ${fbErr.message}`);
      }
    }
  }

  if (downloaded) {
    try {
      transcodeToWav(tmpMp3, outWav, asset);
      okCount += 1;
      creditsLines.push(`- ${asset.out} | ${asset.title} | ${usedUrl}`);
      console.log(`[openverse] Ready: ${asset.out}`);
    } catch (err) {
      failCount += 1;
      console.warn(`[openverse] Transcode failed for ${asset.out}: ${err.message}`);
    } finally {
      if (existsSync(tmpMp3)) {
        try {
          unlinkSync(tmpMp3);
        } catch (cleanupErr) {
          console.warn(
            `[openverse] Temp cleanup skipped for ${tmpMp3}: ${cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr)}`,
          );
        }
      }
    }
  } else {
    failCount += 1;
  }
}

writeFileSync(resolve(SFX_DIR, "credits-openverse.txt"), `${creditsLines.join("\n")}\n`, "utf8");
console.log(
  `[openverse] Complete: ${String(okCount)}/${String(OPENVERSE_ASSETS.length)} CC0 assets ready (${String(failCount)} failed).`,
);
