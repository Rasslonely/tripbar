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

function createPrng(initialSeed) {
  let state = initialSeed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
}

function createBandpass() {
  let lp = 0;
  let hpPrevX = 0;
  let hpPrevY = 0;
  return (x, cutoffHz) => {
    const safeCutoff = Math.max(40, Math.min(SAMPLE_RATE * 0.4, cutoffHz));
    const alpha = (2 * Math.PI * safeCutoff) / (2 * Math.PI * safeCutoff + SAMPLE_RATE);
    lp += alpha * (x - lp);
    const hp = lp - hpPrevX + 0.96 * hpPrevY;
    hpPrevX = lp;
    hpPrevY = hp;
    return hp;
  };
}

// Legacy 5 SFX WAVs (kept intact so TripbarUserflow remains unbroken)
{
  const nextNoise = createPrng(0x51a7beef);
  const bp = createBandpass();
  writeStereoWav("sfx-whoosh.wav", 0.34, (t) => {
    const progress = Math.min(1, t / 0.34);
    const val =
      bp(nextNoise(), 280 + 1650 * Math.sin(progress * Math.PI)) *
      Math.sin(progress * Math.PI) ** 1.4 *
      0.42;
    const pan = 0.25 + 0.5 * progress;
    return [val * (1 - pan * 0.5), val * (0.5 + pan * 0.5)];
  });
}
{
  const nextNoise = createPrng(0x1100beef);
  writeStereoWav("sfx-click.wav", 0.07, (t) => {
    const hi = Math.sin(2 * Math.PI * 1680 * t) * Math.exp(-95 * t) * 0.55;
    const mid = Math.sin(2 * Math.PI * 440 * t) * Math.exp(-62 * t) * 0.35;
    const transient = nextNoise() * Math.exp(-260 * t) * 0.22;
    const fadeOut = t > 0.055 ? (0.07 - t) / 0.015 : 1;
    const v = (hi + mid + transient) * fadeOut * 0.72;
    return [v, v * 0.98];
  });
}
{
  const nextNoise = createPrng(0x2200beef);
  writeStereoWav("sfx-breaker-trip.wav", 0.45, (t) => {
    const sub = Math.sin(2 * Math.PI * (108 - 32 * t) * t) * Math.exp(-12 * t) * 0.68;
    const metallic = Math.sin(2 * Math.PI * 2380 * t) * Math.exp(-75 * t) * 0.38;
    const doubleTap =
      t > 0.022
        ? Math.sin(2 * Math.PI * 690 * (t - 0.022)) * Math.exp(-38 * (t - 0.022)) * 0.42
        : 0;
    const snap = nextNoise() * Math.exp(-140 * t) * 0.4;
    const tail = t > 0.38 ? (0.45 - t) / 0.07 : 1;
    const v = (sub + metallic + doubleTap + snap) * tail * 0.78;
    return [v, v * 0.96];
  });
}
writeStereoWav("sfx-chime.wav", 0.38, (t) => {
  const attack = Math.min(1, t / 0.008);
  const fade = t > 0.28 ? (0.38 - t) / 0.1 : 1;
  const s1 = Math.sin(2 * Math.PI * 523.25 * t) * Math.exp(-7.2 * t) * 0.36;
  const s2 = Math.sin(2 * Math.PI * 783.99 * t) * Math.exp(-9.0 * t) * 0.24;
  const s3 = Math.sin(2 * Math.PI * 1046.5 * t) * Math.exp(-11.5 * t) * 0.14;
  const v = (s1 + s2 + s3) * attack * fade * 0.75;
  return [v, v];
});
{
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
}

// Upgraded 12-asset multi-layer 48kHz stereo library for TripbarPitchDemo

// 1. sfx-ambient-bed-120s.wav (121.0s): audible mid-warm harmonics (> 150 Hz) for laptop speakers
{
  let lpL = 0;
  let lpR = 0;
  const alpha = (2 * Math.PI * 950) / (2 * Math.PI * 950 + SAMPLE_RATE);
  const nextNoise = createPrng(0x7a12c0de);
  let airLp = 0;
  const airAlpha = (2 * Math.PI * 1400) / (2 * Math.PI * 1400 + SAMPLE_RATE);
  writeStereoWav("sfx-ambient-bed-120s.wav", 121.0, (t) => {
    const fadeIn = Math.min(1, t / 2.0);
    const fadeOut = t > 117.5 ? Math.max(0, (121.0 - t) / 3.5) : 1;
    const breath = 0.78 + 0.22 * Math.sin(2 * Math.PI * 0.11 * t);
    const slowPulse = 0.86 + 0.14 * Math.sin(2 * Math.PI * 0.5 * t);
    const base =
      0.22 * Math.sin(2 * Math.PI * 110 * t) +
      0.2 * Math.sin(2 * Math.PI * 164.81 * t) +
      0.16 * Math.sin(2 * Math.PI * 220 * t) +
      0.11 * Math.sin(2 * Math.PI * 329.63 * t) +
      0.06 * Math.sin(2 * Math.PI * 440 * t + 0.35 * Math.sin(2 * Math.PI * 0.08 * t));
    const shimmerL = 0.04 * Math.sin(2 * Math.PI * 220.4 * t);
    const shimmerR = 0.04 * Math.sin(2 * Math.PI * 219.6 * t);
    airLp += airAlpha * (nextNoise() - airLp);
    const air = airLp * 0.018 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.07 * t));

    lpL += alpha * (base + shimmerL - lpL);
    lpR += alpha * (base + shimmerR - lpR);
    const env = breath * slowPulse * fadeIn * fadeOut * 0.34;
    return [lpL * env + air * fadeIn * fadeOut, lpR * env - air * 0.8 * fadeIn * fadeOut];
  });
}

// 2. sfx-whoosh-a.wav (0.36s): 4-layer rising transition whoosh, stereo pan L -> R
{
  const nextNoise = createPrng(0xa100c001);
  const nextAir = createPrng(0xa100c002);
  const bpMid = createBandpass();
  const bpAir = createBandpass();
  writeStereoWav("sfx-whoosh-a.wav", 0.36, (t) => {
    const p = Math.min(1, t / 0.36);
    const subEnv = Math.sin(p * Math.PI) ** 1.8;
    const sub = Math.sin(2 * Math.PI * (52 + 18 * p) * t) * subEnv * 0.24;
    const midFreq = 260 + (2200 - 260) * p ** 1.15;
    const mid = bpMid(nextNoise(), midFreq) * Math.sin(p * Math.PI) ** 1.25 * 0.56;
    const air = bpAir(nextAir(), 4800) * Math.sin(p * Math.PI) ** 1.6 * 0.18;
    const peakDist = Math.abs(t - 0.19);
    const snap = Math.exp(-peakDist * peakDist * 4200) * Math.sin(2 * Math.PI * 1120 * t) * 0.14;
    const val = sub + mid + air + snap;
    const pan = 0.18 + 0.64 * p;
    return [val * Math.cos(pan * Math.PI * 0.5), val * Math.sin(pan * Math.PI * 0.5)];
  });
}

// 3. sfx-whoosh-b.wav (0.32s): 4-layer falling/whip whoosh, stereo pan R -> L
{
  const nextNoise = createPrng(0xb200c001);
  const nextAir = createPrng(0xb200c002);
  const bpMid = createBandpass();
  const bpAir = createBandpass();
  writeStereoWav("sfx-whoosh-b.wav", 0.32, (t) => {
    const p = Math.min(1, t / 0.32);
    const subEnv = Math.sin(p * Math.PI) ** 1.6;
    const sub = Math.sin(2 * Math.PI * (74 - 24 * p) * t) * subEnv * 0.22;
    const midFreq = 2400 - (2400 - 320) * p ** 0.9;
    const mid = bpMid(nextNoise(), midFreq) * Math.sin(p * Math.PI) ** 1.2 * 0.58;
    const air = bpAir(nextAir(), 5200 - 1600 * p) * Math.sin(p * Math.PI) ** 1.45 * 0.2;
    const peakDist = Math.abs(t - 0.14);
    const snap = Math.exp(-peakDist * peakDist * 4600) * Math.sin(2 * Math.PI * 1380 * t) * 0.14;
    const val = sub + mid + air + snap;
    const pan = 0.82 - 0.64 * p;
    return [val * Math.cos(pan * Math.PI * 0.5), val * Math.sin(pan * Math.PI * 0.5)];
  });
}

// 4. sfx-whoosh-soft.wav (0.42s): gentle airy scroll whoosh
{
  const nextNoise = createPrng(0xc300c001);
  const bp = createBandpass();
  writeStereoWav("sfx-whoosh-soft.wav", 0.42, (t) => {
    const p = Math.min(1, t / 0.42);
    const env = Math.sin(p * Math.PI) ** 1.7;
    const val = bp(nextNoise(), 360 + 820 * Math.sin(p * Math.PI)) * env * 0.26;
    const pan = 0.35 + 0.3 * p;
    return [val * (1 - pan * 0.3), val * (0.7 + pan * 0.3)];
  });
}

// 5. sfx-click-a.wav (0.065s): crisp switchgear detent click
{
  const nextNoise = createPrng(0xd400c001);
  writeStereoWav("sfx-click-a.wav", 0.065, (t) => {
    const hi = Math.sin(2 * Math.PI * 1720 * t) * Math.exp(-105 * t) * 0.54;
    const mid = Math.sin(2 * Math.PI * 440 * t) * Math.exp(-66 * t) * 0.36;
    const transient = nextNoise() * Math.exp(-290 * t) * 0.28;
    const fadeOut = t > 0.05 ? (0.065 - t) / 0.015 : 1;
    const v = (hi + mid + transient) * fadeOut * 0.74;
    return [v, v * 0.97];
  });
}

// 6. sfx-click-b.wav (0.060s): slightly pitched-down secondary click
{
  const nextNoise = createPrng(0xd500c002);
  writeStereoWav("sfx-click-b.wav", 0.06, (t) => {
    const hi = Math.sin(2 * Math.PI * 1420 * t) * Math.exp(-98 * t) * 0.5;
    const mid = Math.sin(2 * Math.PI * 380 * t) * Math.exp(-62 * t) * 0.38;
    const transient = nextNoise() * Math.exp(-270 * t) * 0.25;
    const fadeOut = t > 0.045 ? (0.06 - t) / 0.015 : 1;
    const v = (hi + mid + transient) * fadeOut * 0.72;
    return [v * 0.97, v];
  });
}

// 7. sfx-data-tick.wav (0.085s): subtle high-precision telemetry tick
{
  const nextNoise = createPrng(0xe600c001);
  writeStereoWav("sfx-data-tick.wav", 0.085, (t) => {
    const p1 = Math.sin(2 * Math.PI * 2480 * t) * Math.exp(-88 * t) * 0.36;
    const p2 =
      t > 0.02 ? Math.sin(2 * Math.PI * 1860 * (t - 0.02)) * Math.exp(-95 * (t - 0.02)) * 0.2 : 0;
    const click = nextNoise() * Math.exp(-340 * t) * 0.14;
    const fadeOut = t > 0.068 ? (0.085 - t) / 0.017 : 1;
    const v = (p1 + p2 + click) * fadeOut * 0.62;
    return [v * 0.92, v];
  });
}

// 8. sfx-breaker-trip-heavy.wav (0.52s): 4-layer industrial breaker snap
{
  const nextNoise = createPrng(0xf700c001);
  const bpTail = createBandpass();
  writeStereoWav("sfx-breaker-trip-heavy.wav", 0.52, (t) => {
    const subFreq = 42 + 53 * Math.exp(-16 * t);
    const sub = Math.sin(2 * Math.PI * subFreq * t) * Math.exp(-8.5 * t) * 0.68;
    const latch1 = Math.sin(2 * Math.PI * 690 * t) * Math.exp(-44 * t) * 0.34;
    const latch2 =
      t > 0.026
        ? Math.sin(2 * Math.PI * 2380 * (t - 0.026)) * Math.exp(-62 * (t - 0.026)) * 0.38
        : 0;
    const latch2Body =
      t > 0.026
        ? Math.sin(2 * Math.PI * 690 * (t - 0.026)) * Math.exp(-36 * (t - 0.026)) * 0.34
        : 0;
    const rawN = nextNoise();
    const crack = rawN * Math.exp(-150 * t) * 0.44;
    const tailNoise = bpTail(rawN, 1200) * Math.exp(-11 * t) * 0.16;
    const fade = t > 0.44 ? (0.52 - t) / 0.08 : 1;
    const vL = (sub + latch1 + latch2 + latch2Body + crack + tailNoise) * fade * 0.82;
    const vR =
      (sub + latch1 * 0.95 + latch2 * 1.04 + latch2Body + crack * 0.94 + tailNoise) * fade * 0.8;
    return [vL, vR];
  });
}

// 9. sfx-breaker-trip-light.wav (0.32s): lighter mechanical relay snap
{
  const nextNoise = createPrng(0xf800c002);
  writeStereoWav("sfx-breaker-trip-light.wav", 0.32, (t) => {
    const sub = Math.sin(2 * Math.PI * (120 - 30 * t) * t) * Math.exp(-18 * t) * 0.42;
    const relay = Math.sin(2 * Math.PI * 1560 * t) * Math.exp(-68 * t) * 0.3;
    const rebound =
      t > 0.018
        ? Math.sin(2 * Math.PI * 840 * (t - 0.018)) * Math.exp(-52 * (t - 0.018)) * 0.28
        : 0;
    const snap = nextNoise() * Math.exp(-190 * t) * 0.26;
    const fade = t > 0.25 ? (0.32 - t) / 0.07 : 1;
    const v = (sub + relay + rebound + snap) * fade * 0.72;
    return [v, v * 0.97];
  });
}

// 10. sfx-riser-tension.wav (2.25s): harmonic swell peaking cleanly at 2.20s
{
  const nextNoise = createPrng(0x9900c001);
  const bpAir = createBandpass();
  let phase1 = 0;
  let phase2 = 0;
  writeStereoWav("sfx-riser-tension.wav", 2.25, (t) => {
    const p = Math.min(1, t / 2.2);
    const curve = p ** 2.1;
    const f1 = 160 + (480 - 160) * curve;
    const f2 = f1 * 1.5;
    phase1 += (2 * Math.PI * f1) / SAMPLE_RATE;
    phase2 += (2 * Math.PI * f2) / SAMPLE_RATE;
    const tone = (Math.sin(phase1) * 0.38 + Math.sin(phase2) * 0.22) * (0.12 + 0.88 * curve);
    const air = bpAir(nextNoise(), 420 + 4800 * curve) * (0.08 + 0.92 * curve) * 0.36;
    const tail = t > 2.2 ? Math.max(0, (2.25 - t) / 0.05) : 1;
    const attack = Math.min(1, t / 0.14);
    const env = attack * tail * 0.72;
    return [(tone + air * 0.92) * env, (tone * 0.96 + air * 1.04) * env];
  });
}

// 11. sfx-chime-confirm.wav (0.48s): warm harmonic fifth/octave confirmation
writeStereoWav("sfx-chime-confirm.wav", 0.48, (t) => {
  const attack = Math.min(1, t / 0.022);
  const fade = t > 0.36 ? (0.48 - t) / 0.12 : 1;
  const s1 = Math.sin(2 * Math.PI * 523.25 * t) * Math.exp(-5.4 * t) * 0.34;
  const s2 = Math.sin(2 * Math.PI * 783.99 * t) * Math.exp(-6.6 * t) * 0.22;
  const s3 = Math.sin(2 * Math.PI * 1046.5 * t) * Math.exp(-8.5 * t) * 0.11;
  const v = (s1 + s2 + s3) * attack * fade * 0.74;
  return [v * 0.98, v];
});

// 12. sfx-caution-ping.wav (0.30s): muted technical dual-tone ping (587 Hz -> 440 Hz)
writeStereoWav("sfx-caution-ping.wav", 0.3, (t) => {
  const env1 = Math.min(1, t / 0.008) * Math.exp(-16 * t);
  const t2 = Math.max(0, t - 0.11);
  const env2 = t >= 0.11 ? Math.min(1, t2 / 0.008) * Math.exp(-14 * t2) : 0;
  const fade = t > 0.24 ? (0.3 - t) / 0.06 : 1;
  const v =
    (Math.sin(2 * Math.PI * 587.33 * t) * env1 * 0.42 +
      Math.sin(2 * Math.PI * 440 * t2) * env2 * 0.44) *
    fade *
    0.72;
  return [v, v * 0.98];
});

console.log("All 5 legacy + 12 pitch-demo 48kHz stereo SFX WAVs generated cleanly.");

// 3 Cinema-Weight tanh-saturated stereo SFX (inspired by AEGIS-MCP + earshot design chain)

// 13. sfx-sub-boom.wav (1.20s): 36-120 Hz swept sub + tanh saturation + sharp click transient
{
  const nextNoise = createPrng(0x17020001);
  let phase = 0;
  let subPhase = 0;
  writeStereoWav("sfx-sub-boom.wav", 1.2, (t) => {
    const freq = 36 + 84 * Math.exp(-t * 14);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    subPhase += (2 * Math.PI * (freq * 0.5)) / SAMPLE_RATE;
    const attack = Math.min(1, t / 0.004);
    const env = attack * Math.exp(-t * 3.8);
    const click = nextNoise() * Math.exp(-t * 180) * 0.16;
    const body = Math.sin(phase) * 0.72 + Math.sin(subPhase) * 0.25;
    const saturated = Math.tanh((body + click) * 1.3);
    const v = saturated * env * 0.88;
    const side = Math.sin(phase * 1.005) * env * 0.04;
    return [v + side, v - side];
  });
}

// 14. sfx-mech-lock-thud.wav (0.46s): dual-stage metallic latch + heavy low bolt thud
{
  const nextNoise = createPrng(0x17020004);
  let latchPhase = 0;
  let boltPhase = 0;
  writeStereoWav("sfx-mech-lock-thud.wav", 0.46, (t) => {
    const latchFreq = 420 + 620 * Math.exp(-t * 70);
    latchPhase += (2 * Math.PI * latchFreq) / SAMPLE_RATE;
    const latchEnv = Math.min(1, t / 0.002) * Math.exp(-t * 36);
    const latch = (Math.sin(latchPhase) * 0.5 + nextNoise() * 0.28) * latchEnv;

    const boltT = Math.max(0, t - 0.018);
    const boltGate = t >= 0.018 ? 1 : 0;
    const boltFreq = 54 + 115 * Math.exp(-boltT * 28);
    boltPhase += (2 * Math.PI * boltFreq) / SAMPLE_RATE;
    const boltEnv = boltGate * Math.min(1, boltT / 0.003) * Math.exp(-boltT * 14);
    const bolt = Math.sin(boltPhase) * boltEnv * 0.88;

    const tail = t > 0.39 ? (0.46 - t) / 0.07 : 1;
    const v = Math.tanh((latch + bolt) * 1.25) * tail * 0.88;
    return [v, v * 0.96];
  });
}

// 15. sfx-glitch-pulse.wav (0.36s): gated bit-quantized FM carrier + stepped digital noise
{
  const nextNoise = createPrng(0x17020005);
  let heldNoise = 0;
  writeStereoWav("sfx-glitch-pulse.wav", 0.36, (t, i) => {
    if (i % 96 === 0) {
      heldNoise = nextNoise();
    }
    const gateStep = Math.floor(t * 28) % 2 === 0 ? 1 : 0.32;
    const env = Math.min(1, t / 0.003) * Math.exp(-t * 10.5) * gateStep;
    const mod = Math.sin(2 * Math.PI * 58 * t) * 4.5;
    const carrier = Math.sin(2 * Math.PI * 240 * t + mod);
    const quantized = Math.round(carrier * 6) / 6;
    const fade = t > 0.3 ? (0.36 - t) / 0.06 : 1;
    const l = (quantized * 0.65 + heldNoise * 0.28) * env * fade * 0.78;
    const r = (quantized * 0.62 - heldNoise * 0.24) * env * fade * 0.78;
    return [l, r];
  });
}

console.log("All 3 cinema-weight tanh-saturated SFX WAVs generated cleanly.");
