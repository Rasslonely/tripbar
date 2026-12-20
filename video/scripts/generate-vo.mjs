import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const FPS = 60;
const VOICES = ["en-US-AndrewMultilingualNeural", "en-US-AndrewNeural", "en-US-BrianNeural"];
const VIDEO_ROOT = resolve(import.meta.dirname, "..");
const SCRIPT_PATH = resolve(VIDEO_ROOT, "scripts/vo_script.json");
const VO_DIR = resolve(VIDEO_ROOT, "public/vo");
const TMP_DIR = resolve(VO_DIR, "_raw_tmp");
const OUT_MAP = resolve(VIDEO_ROOT, "src/voiceover-map.ts");

const RAEA_FFMPEG = "C:\\Users\\PC\\.raea\\bin\\ffmpeg.exe";
const REMOTION_FFMPEG = resolve(
  VIDEO_ROOT,
  "node_modules/.pnpm/@remotion+compositor-win32-x64-msvc@4.0.550/node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe",
);
const AUDIO_FFMPEG = existsSync(RAEA_FFMPEG) ? RAEA_FFMPEG : REMOTION_FFMPEG;
const REMOTION_FFPROBE = resolve(
  VIDEO_ROOT,
  "node_modules/.pnpm/@remotion+compositor-win32-x64-msvc@4.0.550/node_modules/@remotion/compositor-win32-x64-msvc/ffprobe.exe",
);

if (!existsSync(AUDIO_FFMPEG) || !existsSync(REMOTION_FFPROBE)) {
  throw new Error("Missing FFmpeg/FFprobe binaries.");
}

mkdirSync(VO_DIR, { recursive: true });
mkdirSync(TMP_DIR, { recursive: true });

const VOCAL_CHAIN_BASE =
  "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,highpass=f=75,acompressor=threshold=-20dB:ratio=2.5:attack=10:release=120:makeup=2,equalizer=f=3200:t=q:w=1.2:g=1.5,loudnorm=I=-14:TP=-1.5:LRA=7";

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function runEdgeTtsWithRetry(text, rateStr, outMp3) {
  let lastErr = "";
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const voice = VOICES[attempt < 2 ? 0 : Math.min(VOICES.length - 1, attempt - 1)];
    const res = spawnSync(
      "edge-tts",
      ["--voice", voice, `--rate=${rateStr}`, "--text", text, "--write-media", outMp3],
      { encoding: "utf8" },
    );
    if (res.status === 0 && existsSync(outMp3)) {
      return voice;
    }
    lastErr = (res.stderr || res.stdout || "").trim().split("\n").slice(-3).join(" ");
    const waitMs = 1500 + attempt * 1200;
    console.warn(
      `[vo] retry ${String(attempt + 1)}/4 (${voice}) after ${String(waitMs)}ms: ${lastErr}`,
    );
    sleepSync(waitMs);
  }
  throw new Error(`edge-tts failed after 4 retries: ${lastErr}`);
}

function normalizeClip(inMp3, outM4a, extraTempo = 1.0) {
  const af =
    extraTempo > 1.005 ? `atempo=${extraTempo.toFixed(3)},${VOCAL_CHAIN_BASE}` : VOCAL_CHAIN_BASE;
  const res = spawnSync(
    AUDIO_FFMPEG,
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      inMp3,
      "-af",
      af,
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-ar",
      "48000",
      "-ac",
      "2",
      outM4a,
    ],
    { encoding: "utf8" },
  );
  if (res.status !== 0) {
    throw new Error(`FFmpeg normalize failed for ${outM4a}: ${res.stderr}`);
  }
}

function probeDurationSec(filePath) {
  const res = spawnSync(
    REMOTION_FFPROBE,
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath,
    ],
    { encoding: "utf8" },
  );
  if (res.status !== 0) {
    throw new Error(`ffprobe failed for ${filePath}: ${res.stderr}`);
  }
  const val = Number.parseFloat(res.stdout.trim());
  if (!Number.isFinite(val) || val <= 0) {
    throw new Error(`Invalid duration probed for ${filePath}: "${res.stdout}"`);
  }
  return val;
}

const scriptBeats = JSON.parse(readFileSync(SCRIPT_PATH, "utf8"));
const mappedBeats = [];
const forceRegen = process.argv.includes("--force");

for (const beat of scriptBeats) {
  const rawMp3 = resolve(TMP_DIR, `${beat.id}.mp3`);
  const outM4a = resolve(VO_DIR, `${beat.id}.m4a`);

  let dur = 0;
  let rateUsed = "cached";

  if (!forceRegen && existsSync(outM4a)) {
    try {
      const existingDur = probeDurationSec(outM4a);
      if (existingDur > 0.5 && existingDur <= beat.maxSec) {
        dur = existingDur;
      }
    } catch (cacheErr) {
      console.warn(
        `[vo] Cached clip invalid for ${beat.id}, regenerating: ${cacheErr instanceof Error ? cacheErr.message : String(cacheErr)}`,
      );
    }
  }

  if (dur === 0) {
    const usedVoice = runEdgeTtsWithRetry(beat.text, "+5%", rawMp3);
    normalizeClip(rawMp3, outM4a, 1.0);
    dur = probeDurationSec(outM4a);
    rateUsed = `${usedVoice}@+5%`;

    if (dur > beat.maxSec) {
      const neededTempo = Math.min(1.14, dur / beat.maxSec + 0.015);
      console.log(
        `[vo] ${beat.id} ${dur.toFixed(2)}s > ${beat.maxSec}s, gentle atempo=${neededTempo.toFixed(3)}x`,
      );
      normalizeClip(rawMp3, outM4a, neededTempo);
      dur = probeDurationSec(outM4a);
      rateUsed = `${usedVoice}@+5%+${neededTempo.toFixed(2)}x`;
    }
    // Gentle spacing between Edge-TTS requests to prevent 1006 rate-limit drops
    sleepSync(900);
  }

  const audioFrames = Math.ceil(dur * FPS);
  const endFrame = beat.startFrame + audioFrames;
  mappedBeats.push({
    id: beat.id,
    file: `vo/${beat.id}.m4a`,
    startFrame: beat.startFrame,
    endFrame,
    durationSec: Number(dur.toFixed(3)),
    audioFrames,
    maxSec: beat.maxSec,
    caption: beat.caption,
  });

  const status = dur <= beat.maxSec ? "OK" : "OVER_BUDGET";
  console.log(
    `[vo] ${beat.id} [${status}] ${dur.toFixed(2)}s / ${beat.maxSec}s (${rateUsed}) frames ${String(beat.startFrame)}..${String(endFrame)}`,
  );
}

let overlaps = 0;
for (let i = 0; i < mappedBeats.length - 1; i += 1) {
  const cur = mappedBeats[i];
  const next = mappedBeats[i + 1];
  if (cur.endFrame >= next.startFrame) {
    overlaps += 1;
    console.warn(
      `[vo] OVERLAP: ${cur.id} ends at f${String(cur.endFrame)} >= ${next.id} starts at f${String(next.startFrame)}`,
    );
  }
}

try {
  rmSync(TMP_DIR, { recursive: true, force: true });
} catch (cleanupErr) {
  console.warn(
    `[vo] Temp directory cleanup skipped: ${cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr)}`,
  );
}

const tsOut = `/* Auto-generated by scripts/generate-vo.mjs from real ffprobe durations. */

export interface VoBeatEntry {
  readonly id: string;
  readonly file: string;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly durationSec: number;
  readonly audioFrames: number;
  readonly maxSec: number;
  readonly caption: string;
}

export const VO_BEATS: readonly VoBeatEntry[] = ${JSON.stringify(mappedBeats, null, 2)} as const;

export function isVoActiveAtFrame(globalFrame: number): boolean {
  for (const beat of VO_BEATS) {
    if (globalFrame >= beat.startFrame && globalFrame <= beat.endFrame) {
      return true;
    }
  }
  return false;
}

/**
 * Smooth BGM ducking envelope with 12-frame attack/release around every VO beat.
 */
export function getVoDuckGain(
  globalFrame: number,
  baseVol = 0.22,
  duckVol = 0.085,
  rampFrames = 12,
): number {
  let maxDuck = 0;
  for (const beat of VO_BEATS) {
    const startRamp = beat.startFrame - rampFrames;
    const endRamp = beat.endFrame + rampFrames;
    if (globalFrame < startRamp || globalFrame > endRamp) {
      continue;
    }
    if (globalFrame >= beat.startFrame && globalFrame <= beat.endFrame) {
      return duckVol;
    }
    if (globalFrame < beat.startFrame) {
      const t = (globalFrame - startRamp) / rampFrames;
      if (t > maxDuck) maxDuck = t;
    } else {
      const t = (endRamp - globalFrame) / rampFrames;
      if (t > maxDuck) maxDuck = t;
    }
  }
  return baseVol + (duckVol - baseVol) * maxDuck;
}
`;

writeFileSync(OUT_MAP, tsOut, "utf8");
console.log(
  `[vo] Wrote ${OUT_MAP} (${String(mappedBeats.length)} beats, overlaps=${String(overlaps)})`,
);
if (overlaps > 0) {
  process.exitCode = 1;
}
