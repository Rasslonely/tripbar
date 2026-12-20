import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const VIDEO_ROOT = resolve(import.meta.dirname, "..");
const SFX_DIR = resolve(VIDEO_ROOT, "public/sfx");
const SAMPLE_RATE = 48_000;

mkdirSync(SFX_DIR, { recursive: true });

function writeStereoWav(filename, durationSecs, renderSample) {
  const numFrames = Math.ceil(durationSecs * SAMPLE_RATE);
  const numChannels = 2;
  const bytesPerSample = 2;
  const dataSize = numFrames * numChannels * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * numChannels * bytesPerSample, 28);
  buffer.writeUInt16LE(numChannels * bytesPerSample, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < numFrames; i += 1) {
    const t = i / SAMPLE_RATE;
    const sample = renderSample(t, i);
    const left = Math.max(-1, Math.min(1, sample[0]));
    const right = Math.max(-1, Math.min(1, sample[1]));
    buffer.writeInt16LE(Math.round(left * 32767), offset);
    buffer.writeInt16LE(Math.round(right * 32767), offset + 2);
    offset += 4;
  }

  writeFileSync(resolve(SFX_DIR, filename), buffer);
  console.log(`Generated ${filename} (${durationSecs.toFixed(2)}s, ${String(numFrames)} frames)`);
}

// Seeded PRNG for deterministic procedural noise
let seed = 0x51a7beef;
function nextNoise() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 0xffffffff) * 2 - 1;
}

// 1. Eased camera whip-pan whoosh (bandpass-swept filtered noise, 0.34s)
let whooshLp = 0;
let whooshHpPrevX = 0;
let whooshHpPrevY = 0;
writeStereoWav("sfx-whoosh.wav", 0.34, (t) => {
  const n = nextNoise();
  const progress = Math.min(1, t / 0.34);
  const cutoff = 280 + 1650 * Math.sin(progress * Math.PI);
  const alpha = (2 * Math.PI * cutoff) / (2 * Math.PI * cutoff + SAMPLE_RATE);
  whooshLp += alpha * (n - whooshLp);
  const hp = whooshLp - whooshHpPrevX + 0.96 * whooshHpPrevY;
  whooshHpPrevX = whooshLp;
  whooshHpPrevY = hp;

  const env = Math.sin(progress * Math.PI) ** 1.4;
  const pan = 0.25 + 0.5 * progress;
  const val = hp * env * 0.42;
  return [val * (1 - pan * 0.5), val * (0.5 + pan * 0.5)];
});

// 2. Tactile switchgear detent click (0.07s)
writeStereoWav("sfx-click.wav", 0.07, (t) => {
  const hi = Math.sin(2 * Math.PI * 1680 * t) * Math.exp(-95 * t) * 0.55;
  const mid = Math.sin(2 * Math.PI * 440 * t) * Math.exp(-62 * t) * 0.35;
  const transient = nextNoise() * Math.exp(-260 * t) * 0.22;
  const fadeOut = t > 0.055 ? (0.07 - t) / 0.015 : 1;
  const v = (hi + mid + transient) * fadeOut * 0.72;
  return [v, v * 0.98];
});

// 3. Authoritative industrial circuit-breaker relay clack (0.45s)
writeStereoWav("sfx-breaker-trip.wav", 0.45, (t) => {
  const sub = Math.sin(2 * Math.PI * (108 - 32 * t) * t) * Math.exp(-12 * t) * 0.68;
  const metallic = Math.sin(2 * Math.PI * 2380 * t) * Math.exp(-75 * t) * 0.38;
  const doubleTap =
    t > 0.022 ? Math.sin(2 * Math.PI * 690 * (t - 0.022)) * Math.exp(-38 * (t - 0.022)) * 0.42 : 0;
  const snap = nextNoise() * Math.exp(-140 * t) * 0.4;
  const tail = t > 0.38 ? (0.45 - t) / 0.07 : 1;
  const v = (sub + metallic + doubleTap + snap) * tail * 0.78;
  return [v, v * 0.96];
});

// 4. Clean harmonic confirmation chime (0.38s)
writeStereoWav("sfx-chime.wav", 0.38, (t) => {
  const attack = Math.min(1, t / 0.008);
  const fade = t > 0.28 ? (0.38 - t) / 0.1 : 1;
  const s1 = Math.sin(2 * Math.PI * 523.25 * t) * Math.exp(-7.2 * t) * 0.36;
  const s2 = Math.sin(2 * Math.PI * 783.99 * t) * Math.exp(-9.0 * t) * 0.24;
  const s3 = Math.sin(2 * Math.PI * 1046.5 * t) * Math.exp(-11.5 * t) * 0.14;
  const v = (s1 + s2 + s3) * attack * fade * 0.75;
  return [v, v];
});

// 5. Subtle warm technical ambient drone bed (49.0s)
let bedLp = 0;
const bedAlpha = (2 * Math.PI * 260) / (2 * Math.PI * 260 + SAMPLE_RATE);
writeStereoWav("sfx-ambient-bed.wav", 49.0, (t) => {
  const fadeIn = Math.min(1, t / 1.8);
  const fadeOut = t > 45.5 ? Math.max(0, (49.0 - t) / 3.5) : 1;
  const lfo = 0.76 + 0.24 * Math.sin(2 * Math.PI * 0.17 * t);
  const raw =
    0.26 * Math.sin(2 * Math.PI * 55 * t) +
    0.16 * Math.sin(2 * Math.PI * 82.41 * t) +
    0.09 * Math.sin(2 * Math.PI * 110 * t);
  bedLp += bedAlpha * (raw - bedLp);
  const v = bedLp * lfo * fadeIn * fadeOut * 0.28;
  return [v, v * 0.99];
});

console.log("All 5 procedural switchgear SFX WAVs generated cleanly.");
