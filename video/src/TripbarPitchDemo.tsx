import {
  Audio,
  Easing,
  interpolate,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
} from "remotion";
import { PitchHookScene, PitchOutroDeck, RecordlyToast } from "./components/PitchMotionScenes";
import { DitherPixelWipe, ImpactShake } from "./components/TripbarMotionKit";
import { WAYFIND } from "./theme";
import { getVoDuckGain, VO_BEATS } from "./voiceover-map";

const EASE_OUT_EXPO = Easing.bezier(0.16, 1, 0.3, 1);

const FOOTAGE_STYLE = {
  width: "100%",
  height: "100%",
  objectFit: "cover" as const,
};

function EntrySettle({ children }: { readonly children: React.ReactNode }) {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, 18], [1.03, 1.0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT_EXPO,
  });
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        overflow: "hidden",
        transform: `scale(${scale.toFixed(4)})`,
      }}
    >
      {children}
    </div>
  );
}

/**
 * Edge-only inset shock flash for Act 2 attack/block beats (zero center dimming, zero double-bezel).
 */
function EdgeShockFlash({
  triggerFrame,
  duration = 10,
  color,
}: {
  readonly triggerFrame: number;
  readonly duration?: number;
  readonly color: string;
}) {
  const frame = useCurrentFrame();
  const dt = frame - triggerFrame;
  if (dt < 0 || dt > duration) {
    return null;
  }
  const op = interpolate(dt, [0, 2, duration], [0, 0.85, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        boxShadow: `inset 0 0 140px 26px ${color}`,
        opacity: op,
        pointerEvents: "none",
        zIndex: 35,
      }}
    />
  );
}

function bgmVolumeAt(frame: number): number {
  // Deliberate brief silence pocket (0.3s) right before the 4853f atomic BLOCKED climax
  if (frame >= 4834 && frame <= 4851) {
    return 0.035;
  }
  return getVoDuckGain(frame, 0.22, 0.085, 12);
}

/**
 * 120.0s @ 60fps (7,200 frames) — Tripbar Hybrid Pitch & Live Demo Video V2
 * - Living Motion Kit (ImpactShake, GlitchBurst, PolarityCircleWipe, DitherPixelWipe, RackFocus, SpecularCard, 3D Fan, OrbitalArcs, BracketScramble, MorphToastPill)
 * - Real Openverse CC0 BGM + Foley layered with tanh-saturated cinema SFX
 * - 15 Broadcast-normalized English marketing VO beats (auto-ducked BGM)
 */
export function TripbarPitchDemo() {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        backgroundColor: WAYFIND.ink,
        position: "relative",
        overflow: "hidden",
      }}
    >
      {/* Continuous Openverse CC0 BGM auto-ducked smoothly underneath VO beats */}
      <Sequence from={0} durationInFrames={7200}>
        <Audio src={staticFile("sfx/ov-bgm-cc0.wav")} volume={bgmVolumeAt} />
      </Sequence>

      {/* === 15 ENGLISH MARKETING VOICEOVER BEATS === */}
      {VO_BEATS.map((beat) => (
        <Sequence key={beat.id} from={beat.startFrame} durationInFrames={beat.audioFrames + 4}>
          <Audio src={staticFile(beat.file)} volume={1.0} />
        </Sequence>
      ))}

      {/* ACT 1 (0 - 960f | 0:00 - 0:16): Living Motion Hook & Brand Reveal */}
      <Sequence from={0} durationInFrames={960}>
        <PitchHookScene />
      </Sequence>

      {/* ACT 2 (960 - 5460f | 0:16 - 1:31): Full-bleed Recordly Live Demo with subtle climax shakes */}
      <Sequence from={960} durationInFrames={4500}>
        <ImpactShake triggerFrame={300} duration={12} amplitude={7} rotDeg={0.3}>
          <ImpactShake triggerFrame={3892} duration={14} amplitude={9} rotDeg={0.4}>
            <div style={{ width: "100%", height: "100%", position: "relative" }}>
              {/* Seg 2A: src 0.50s -> 43.00s @ 1.0x */}
              <Sequence from={0} durationInFrames={2550}>
                <EntrySettle>
                  <OffthreadVideo
                    src={staticFile("captures/user-live-demo.mp4")}
                    trimBefore={30}
                    style={FOOTAGE_STYLE}
                    muted
                  />
                </EntrySettle>
              </Sequence>

              {/* Seg 2B: src 43.00s -> 46.00s @ 2.0x (compresses Freighter spinner) */}
              <Sequence from={2550} durationInFrames={90}>
                <OffthreadVideo
                  src={staticFile("captures/user-live-demo.mp4")}
                  trimBefore={2580}
                  playbackRate={2.0}
                  style={FOOTAGE_STYLE}
                  muted
                />
              </Sequence>

              {/* Seg 2C: src 46.00s -> 64.50s @ 1.0x (Freighter connect + 3D rig + click Replay) */}
              <Sequence from={2640} durationInFrames={1110}>
                <OffthreadVideo
                  src={staticFile("captures/user-live-demo.mp4")}
                  trimBefore={2760}
                  style={FOOTAGE_STYLE}
                  muted
                />
              </Sequence>

              {/* Seg 2D: src 64.50s -> 67.88s @ 1.5x (Testnet 4-step relayer submission) */}
              <Sequence from={3750} durationInFrames={135}>
                <OffthreadVideo
                  src={staticFile("captures/user-live-demo.mp4")}
                  trimBefore={3870}
                  playbackRate={1.5}
                  style={FOOTAGE_STYLE}
                  muted
                />
              </Sequence>

              {/* Seg 2E: src 67.88s -> 72.88s @ 1.0x (CLIMAX APPROVED vs BLOCKED + click Stellar Expert) */}
              <Sequence from={3885} durationInFrames={300}>
                <OffthreadVideo
                  src={staticFile("captures/user-live-demo.mp4")}
                  trimBefore={4073}
                  style={FOOTAGE_STYLE}
                  muted
                />
              </Sequence>

              {/* Seg 2F: src 77.40s -> 82.65s @ 1.0x (Stellar Expert JSON + 26-tx proof ledger) */}
              <Sequence from={4185} durationInFrames={315}>
                <OffthreadVideo
                  src={staticFile("captures/user-live-demo.mp4")}
                  trimBefore={4644}
                  style={FOOTAGE_STYLE}
                  muted
                />
              </Sequence>
            </div>
          </ImpactShake>
        </ImpactShake>
      </Sequence>

      {/* Edge-only shock flashes on 100x attack & atomic BLOCKED climax */}
      <EdgeShockFlash triggerFrame={1260} duration={11} color="rgba(220, 38, 38, 0.42)" />
      <EdgeShockFlash triggerFrame={4852} duration={13} color="rgba(37, 99, 235, 0.45)" />

      {/* DitherPixelWipe skipping black tab / Stellar Expert spinner (73.0s -> 77.4s) */}
      <Sequence from={5136} durationInFrames={20}>
        <DitherPixelWipe
          durationFrames={20}
          mode="cover-and-reveal"
          color={WAYFIND.accent}
          accentColor={WAYFIND.ink}
        />
      </Sequence>

      {/* DitherPixelWipe exiting Act 2 into Act 3 */}
      <Sequence from={5442} durationInFrames={18}>
        <DitherPixelWipe
          durationFrames={18}
          mode="cover"
          color={WAYFIND.accent}
          accentColor={WAYFIND.ink}
        />
      </Sequence>

      {/* DitherPixelWipe revealing Act 2 entry from Act 1 */}
      <Sequence from={960} durationInFrames={16}>
        <DitherPixelWipe
          durationFrames={16}
          mode="reveal"
          color={WAYFIND.accent}
          accentColor={WAYFIND.ink}
        />
      </Sequence>

      {/* 6 expanding MorphToastPill proof callouts */}
      <RecordlyToast
        enterFrame={1255}
        exitFrame={1495}
        tag="LIVE SIM"
        text="100x fake spike: Unprotected drains $10.69M | Tripbar locks $0 lost"
        accent={WAYFIND.accent2}
      />
      <RecordlyToast
        enterFrame={2595}
        exitFrame={2835}
        tag="DUAL FAILMODE"
        text="Switch Emergency Freeze or Lock Safe Price with live Blend CLI"
        accent={WAYFIND.accent}
      />
      <RecordlyToast
        enterFrame={3195}
        exitFrame={3420}
        tag="GUARD API"
        text="Public /api/v1/guard endpoint for AI agents and DeFi routers"
        accent={WAYFIND.accent2}
      />
      <RecordlyToast
        enterFrame={3765}
        exitFrame={3990}
        tag="SELF-DEPLOY"
        text="Non-custodial Freighter deploy from verified Testnet WASM"
        accent={WAYFIND.accent}
      />
      <RecordlyToast
        enterFrame={4850}
        exitFrame={5110}
        tag="ON-CHAIN PROOF"
        text="Atomic Testnet tx: Unprotected drained | Tripbar blocked"
        accent={WAYFIND.accent2}
      />
      <RecordlyToast
        enterFrame={5165}
        exitFrame={5420}
        tag="STELLAR EXPERT"
        text="Verified Ledger #6,349,839 | 26 live Testnet receipts"
        accent={WAYFIND.accent}
      />

      {/* ACT 3 (5460 - 7200f | 1:31 - 2:00): 3D Fan Ecosystem, Rack-Focus Moat, Conveyor Roadmap, Scramble CTA */}
      <Sequence from={5460} durationInFrames={1740}>
        <PitchOutroDeck />
      </Sequence>

      {/* === REAL CC0 OPENVERSE FOLEY + TANH CINEMA SFX (BALANCED UNDERNEATH VO) === */}

      {/* Act 1 SFX */}
      <Sequence from={18} durationInFrames={42}>
        <Audio src={staticFile("sfx/ov-whoosh-fast.wav")} volume={0.34} />
      </Sequence>
      <Sequence from={94} durationInFrames={72}>
        <Audio src={staticFile("sfx/sfx-sub-boom.wav")} volume={0.56} />
      </Sequence>
      <Sequence from={94} durationInFrames={26}>
        <Audio src={staticFile("sfx/ov-glitch.wav")} volume={0.44} />
      </Sequence>
      <Sequence from={95} durationInFrames={24}>
        <Audio src={staticFile("sfx/sfx-glitch-pulse.wav")} volume={0.36} />
      </Sequence>
      <Sequence from={324} durationInFrames={46}>
        <Audio src={staticFile("sfx/ov-whoosh-deep.wav")} volume={0.38} />
      </Sequence>
      <Sequence from={652} durationInFrames={42}>
        <Audio src={staticFile("sfx/ov-whoosh-fast.wav")} volume={0.36} />
      </Sequence>
      <Sequence from={672} durationInFrames={30}>
        <Audio src={staticFile("sfx/ov-lever-snap.wav")} volume={0.52} />
      </Sequence>
      <Sequence from={672} durationInFrames={30}>
        <Audio src={staticFile("sfx/sfx-mech-lock-thud.wav")} volume={0.54} />
      </Sequence>
      <Sequence from={936} durationInFrames={46}>
        <Audio src={staticFile("sfx/ov-whoosh-deep.wav")} volume={0.38} />
      </Sequence>

      {/* Act 2 SFX (verified against fine contact sheets, balanced underneath VO) */}
      <Sequence from={1260} durationInFrames={14}>
        <Audio src={staticFile("sfx/ov-click-a.wav")} volume={0.42} />
      </Sequence>
      <Sequence from={1261} durationInFrames={72}>
        <Audio src={staticFile("sfx/ov-impact-sub.wav")} volume={0.52} />
      </Sequence>
      <Sequence from={1261} durationInFrames={30}>
        <Audio src={staticFile("sfx/sfx-mech-lock-thud.wav")} volume={0.5} />
      </Sequence>
      <Sequence from={1560} durationInFrames={28}>
        <Audio src={staticFile("sfx/sfx-whoosh-soft.wav")} volume={0.28} />
      </Sequence>
      <Sequence from={2011} durationInFrames={12}>
        <Audio src={staticFile("sfx/sfx-data-tick.wav")} volume={0.38} />
      </Sequence>
      <Sequence from={2245} durationInFrames={42}>
        <Audio src={staticFile("sfx/ov-whoosh-fast.wav")} volume={0.34} />
      </Sequence>
      <Sequence from={2245} durationInFrames={12}>
        <Audio src={staticFile("sfx/ov-click-b.wav")} volume={0.4} />
      </Sequence>
      <Sequence from={2491} durationInFrames={12}>
        <Audio src={staticFile("sfx/ov-click-a.wav")} volume={0.38} />
      </Sequence>
      <Sequence from={2611} durationInFrames={12}>
        <Audio src={staticFile("sfx/ov-click-b.wav")} volume={0.4} />
      </Sequence>
      <Sequence from={2611} durationInFrames={12}>
        <Audio src={staticFile("sfx/sfx-data-tick.wav")} volume={0.36} />
      </Sequence>
      <Sequence from={2851} durationInFrames={12}>
        <Audio src={staticFile("sfx/ov-click-a.wav")} volume={0.38} />
      </Sequence>
      <Sequence from={3091} durationInFrames={12}>
        <Audio src={staticFile("sfx/ov-click-b.wav")} volume={0.38} />
      </Sequence>
      <Sequence from={3211} durationInFrames={22}>
        <Audio src={staticFile("sfx/sfx-caution-ping.wav")} volume={0.4} />
      </Sequence>
      <Sequence from={3481} durationInFrames={12}>
        <Audio src={staticFile("sfx/ov-click-a.wav")} volume={0.38} />
      </Sequence>
      <Sequence from={3721} durationInFrames={12}>
        <Audio src={staticFile("sfx/ov-click-b.wav")} volume={0.4} />
      </Sequence>
      <Sequence from={3781} durationInFrames={32}>
        <Audio src={staticFile("sfx/sfx-chime-confirm.wav")} volume={0.42} />
      </Sequence>
      <Sequence from={4076} durationInFrames={46}>
        <Audio src={staticFile("sfx/ov-whoosh-deep.wav")} volume={0.34} />
      </Sequence>
      <Sequence from={4076} durationInFrames={12}>
        <Audio src={staticFile("sfx/ov-click-a.wav")} volume={0.38} />
      </Sequence>
      <Sequence from={4321} durationInFrames={12}>
        <Audio src={staticFile("sfx/ov-click-b.wav")} volume={0.4} />
      </Sequence>
      <Sequence from={4321} durationInFrames={30}>
        <Audio src={staticFile("sfx/ov-lever-snap.wav")} volume={0.46} />
      </Sequence>
      <Sequence from={4711} durationInFrames={12}>
        <Audio src={staticFile("sfx/ov-click-a.wav")} volume={0.44} />
      </Sequence>
      <Sequence from={4748} durationInFrames={106}>
        <Audio src={staticFile("sfx/ov-riser.wav")} volume={0.42} />
      </Sequence>
      {/* CLIMAX: Atomic BLOCKED on Stellar Testnet */}
      <Sequence from={4852} durationInFrames={72}>
        <Audio src={staticFile("sfx/sfx-sub-boom.wav")} volume={0.62} />
      </Sequence>
      <Sequence from={4852} durationInFrames={30}>
        <Audio src={staticFile("sfx/sfx-mech-lock-thud.wav")} volume={0.58} />
      </Sequence>
      <Sequence from={4864} durationInFrames={32}>
        <Audio src={staticFile("sfx/sfx-chime-confirm.wav")} volume={0.44} />
      </Sequence>
      <Sequence from={5123} durationInFrames={12}>
        <Audio src={staticFile("sfx/ov-click-b.wav")} volume={0.38} />
      </Sequence>
      <Sequence from={5134} durationInFrames={42}>
        <Audio src={staticFile("sfx/ov-whoosh-fast.wav")} volume={0.38} />
      </Sequence>
      <Sequence from={5155} durationInFrames={32}>
        <Audio src={staticFile("sfx/sfx-chime-confirm.wav")} volume={0.38} />
      </Sequence>
      <Sequence from={5442} durationInFrames={46}>
        <Audio src={staticFile("sfx/ov-whoosh-deep.wav")} volume={0.36} />
      </Sequence>

      {/* Act 3 SFX */}
      <Sequence from={5470} durationInFrames={12}>
        <Audio src={staticFile("sfx/sfx-data-tick.wav")} volume={0.36} />
      </Sequence>
      <Sequence from={5934} durationInFrames={42}>
        <Audio src={staticFile("sfx/ov-whoosh-fast.wav")} volume={0.34} />
      </Sequence>
      <Sequence from={6064} durationInFrames={30}>
        <Audio src={staticFile("sfx/sfx-mech-lock-thud.wav")} volume={0.46} />
      </Sequence>
      <Sequence from={6416} durationInFrames={46}>
        <Audio src={staticFile("sfx/ov-whoosh-deep.wav")} volume={0.34} />
      </Sequence>
      <Sequence from={6846} durationInFrames={24}>
        <Audio src={staticFile("sfx/sfx-glitch-pulse.wav")} volume={0.32} />
      </Sequence>
      <Sequence from={6914} durationInFrames={72}>
        <Audio src={staticFile("sfx/sfx-sub-boom.wav")} volume={0.54} />
      </Sequence>
      <Sequence from={6914} durationInFrames={30}>
        <Audio src={staticFile("sfx/ov-lever-snap.wav")} volume={0.48} />
      </Sequence>
      <Sequence from={6928} durationInFrames={32}>
        <Audio src={staticFile("sfx/sfx-chime-confirm.wav")} volume={0.44} />
      </Sequence>
    </div>
  );
}
