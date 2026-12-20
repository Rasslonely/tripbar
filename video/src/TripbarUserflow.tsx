import { Audio, OffthreadVideo, Sequence, staticFile } from "remotion";
import { CameraRig, FocusCallout } from "./components/CameraRig";
import { ColdOpenScene, OutroScene } from "./components/KineticTypography";
import { WAYFIND } from "./theme";

/**
 * 48.0s @ 60fps (2,880 frames) — Tripbar Userflow Launch Film
 * Combines live Playwright CDP 1080p60 captures with Remocn-style eased 3D camera rigs
 * and procedural mechanical switchgear SFX.
 */
export function TripbarUserflow() {
  return (
    <div style={{ width: "100%", height: "100%", backgroundColor: WAYFIND.ink }}>
      {/* Continuous subtle technical ambient bed across the 48s film */}
      <Audio src={staticFile("sfx/sfx-ambient-bed.wav")} volume={0.38} />

      {/* SCENE 1 (0 - 300f | 0:00 - 0:05): Cold Open & Brand Plate */}
      <Sequence from={0} durationInFrames={300}>
        <ColdOpenScene />
      </Sequence>
      <Sequence from={265} durationInFrames={35}>
        <Audio src={staticFile("sfx/sfx-whoosh.wav")} volume={0.55} />
      </Sequence>

      {/* SCENE 2 (300 - 870f | 0:05 - 0:14.5): View 1 Risk Monitor */}
      <Sequence from={300} durationInFrames={570}>
        <CameraRig
          stageLabel="01 / RISK MONITOR"
          keyframes={[
            { frame: 0, x: 0, y: 0, scale: 0.9, rotateX: 7, rotateY: -6 },
            { frame: 52, x: 0, y: 0, scale: 1.0, rotateX: 0, rotateY: 0, ease: "outExpo" },
            { frame: 95, x: 0, y: 0, scale: 1.0, rotateX: 0, rotateY: 0 },
            // Gentle ease-in-out push keeping full sticky navbar + $59 plate + SVG chart inside bezel
            { frame: 170, x: 0, y: 0, scale: 1.03, rotateX: 0, rotateY: 0, ease: "inOutCubic" },
            { frame: 290, x: 0, y: 0, scale: 1.04, rotateX: 0, rotateY: 0, ease: "outCubic" },
            // Subtle settle while inspecting matrix table drawer
            { frame: 410, x: 0, y: 0, scale: 1.03, rotateX: 0, rotateY: 0, ease: "inOutQuart" },
            { frame: 500, x: 0, y: 0, scale: 1.01, rotateX: 0, rotateY: 0, ease: "inOutCubic" },
            // Whip-pan pull-out exit
            { frame: 570, x: -14, y: 0, scale: 0.9, rotateX: 4, rotateY: 8, ease: "inOutCubic" },
          ]}
        >
          <OffthreadVideo
            src={staticFile("captures/clip-01-monitor.mp4")}
            playbackRate={1.52}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
            muted
          />
        </CameraRig>
        <FocusCallout
          enterFrame={105}
          exitFrame={255}
          tag="RISK"
          label="$59 SDEX 2% attack cost on USTRY"
          accentColor={WAYFIND.accent2}
        />
        <FocusCallout
          enterFrame={300}
          exitFrame={470}
          tag="CHART"
          label="Live spread vs 300 bps breaker limit"
          accentColor={WAYFIND.accent}
        />
      </Sequence>
      <Sequence from={460} durationInFrames={15}>
        <Audio src={staticFile("sfx/sfx-click.wav")} volume={0.55} />
      </Sequence>
      <Sequence from={840} durationInFrames={35}>
        <Audio src={staticFile("sfx/sfx-whoosh.wav")} volume={0.55} />
      </Sequence>

      {/* SCENE 3 (870 - 1500f | 0:14.5 - 0:25): View 2 Policy & Stress Lab */}
      <Sequence from={870} durationInFrames={630}>
        <CameraRig
          stageLabel="02 / POLICY LAB"
          keyframes={[
            { frame: 0, x: 14, y: 0, scale: 0.9, rotateX: 4, rotateY: -7 },
            { frame: 52, x: 0, y: 0, scale: 1.0, rotateX: 0, rotateY: 0, ease: "outExpo" },
            // Balanced unclipped framing: full navbar, ALL sliders, verdict banner, SVG curve & CLI snippet
            { frame: 130, x: 0, y: 0, scale: 1.02, rotateX: 0, rotateY: 0, ease: "inOutCubic" },
            { frame: 290, x: 0, y: 0, scale: 1.04, rotateX: 0, rotateY: 0, ease: "outCubic" },
            { frame: 420, x: 0, y: 0, scale: 1.03, rotateX: 0, rotateY: 0, ease: "inOutQuart" },
            { frame: 545, x: 0, y: 0, scale: 1.01, rotateX: 0, rotateY: 0, ease: "inOutCubic" },
            { frame: 630, x: -14, y: 0, scale: 0.9, rotateX: 5, rotateY: 7, ease: "inOutCubic" },
          ]}
        >
          <OffthreadVideo
            src={staticFile("captures/clip-02-policy.mp4")}
            playbackRate={1.5}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
            muted
          />
        </CameraRig>
        <FocusCallout
          enterFrame={105}
          exitFrame={255}
          tag="SIM"
          label="Sweep shock 1x to 100x in real time"
          accentColor={WAYFIND.accent2}
        />
        <FocusCallout
          enterFrame={330}
          exitFrame={520}
          tag="CONFIG"
          label="Auto-generated Soroban CLI & Blend read"
          accentColor={WAYFIND.accent}
        />
      </Sequence>
      <Sequence from={1185} durationInFrames={35}>
        <Audio src={staticFile("sfx/sfx-breaker-trip.wav")} volume={0.62} />
      </Sequence>
      <Sequence from={1380} durationInFrames={30}>
        <Audio src={staticFile("sfx/sfx-chime.wav")} volume={0.5} />
      </Sequence>
      <Sequence from={1470} durationInFrames={35}>
        <Audio src={staticFile("sfx/sfx-whoosh.wav")} volume={0.55} />
      </Sequence>

      {/* SCENE 4A (1500 - 2160f | 0:25 - 0:36): View 3 Interactive 3D Switchgear Anatomy */}
      <Sequence from={1500} durationInFrames={660}>
        <CameraRig
          stageLabel="03 / 3D ANATOMY"
          keyframes={[
            { frame: 0, x: 14, y: 0, scale: 0.9, rotateX: 6, rotateY: -6 },
            { frame: 50, x: 0, y: 0, scale: 1.0, rotateX: 0, rotateY: 0, ease: "outExpo" },
            // Keep full navbar, full 3D switchgear rig AND full Replay panel cleanly inside bezel
            { frame: 130, x: 0, y: 0, scale: 1.02, rotateX: 0, rotateY: 0, ease: "inOutCubic" },
            { frame: 360, x: 0, y: 0, scale: 1.04, rotateX: 0, rotateY: 0, ease: "outCubic" },
            // Subtle punch-in during Preview trip (still cleanly inside bezel)
            { frame: 425, x: 0, y: 0, scale: 1.05, rotateX: 0, rotateY: 0, ease: "outExpo" },
            { frame: 590, x: 0, y: 0, scale: 1.02, rotateX: 0, rotateY: 0, ease: "inOutCubic" },
            { frame: 660, x: 0, y: 0, scale: 0.98, rotateX: 0, rotateY: 0, ease: "inOutCubic" },
          ]}
        >
          <OffthreadVideo
            src={staticFile("captures/clip-03-attack-3d.mp4")}
            playbackRate={1.62}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
            muted
          />
        </CameraRig>
        <FocusCallout
          enterFrame={120}
          exitFrame={340}
          tag="3D RIG"
          label="Drag to orbit · Inspect all 4 breaker stages"
          accentColor={WAYFIND.accent}
        />
        <FocusCallout
          enterFrame={390}
          exitFrame={610}
          tag="TRIPPED"
          label="Knife-switch opens · Signal flow halted"
          accentColor={WAYFIND.accent2}
        />
      </Sequence>
      <Sequence from={1890} durationInFrames={35}>
        <Audio src={staticFile("sfx/sfx-breaker-trip.wav")} volume={0.78} />
      </Sequence>

      {/* SCENE 4B (2160 - 2460f | 0:36 - 0:41): Expanded Verified Proof Ledger */}
      <Sequence from={2160} durationInFrames={300}>
        <CameraRig
          stageLabel="04 / PROOF LEDGER"
          keyframes={[
            { frame: 0, x: 0, y: 0, scale: 0.96, rotateX: 3, rotateY: 0 },
            { frame: 45, x: 0, y: 0, scale: 1.02, rotateX: 0, rotateY: 0, ease: "inOutCubic" },
            { frame: 235, x: 0, y: 0, scale: 1.04, rotateX: 0, rotateY: 0, ease: "outCubic" },
            { frame: 300, x: 0, y: 0, scale: 0.9, rotateX: 6, rotateY: 0, ease: "inOutCubic" },
          ]}
        >
          {/* Start at 7.2s into clip-04 so rows 01-06 of Verified Testnet proof ledger fill the viewport */}
          <OffthreadVideo
            src={staticFile("captures/clip-04-proof-ledger.mp4")}
            trimBefore={432}
            playbackRate={0.22}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
            muted
          />
        </CameraRig>
        <FocusCallout
          enterFrame={45}
          exitFrame={245}
          tag="ON-CHAIN"
          label="25 verified Testnet transactions on Stellar Expert"
          accentColor={WAYFIND.accent2}
        />
      </Sequence>
      <Sequence from={2220} durationInFrames={15}>
        <Audio src={staticFile("sfx/sfx-click.wav")} volume={0.55} />
      </Sequence>
      <Sequence from={2435} durationInFrames={35}>
        <Audio src={staticFile("sfx/sfx-whoosh.wav")} volume={0.52} />
      </Sequence>

      {/* SCENE 5 (2460 - 2880f | 0:41 - 0:48): Outro */}
      <Sequence from={2460} durationInFrames={420}>
        <OutroScene />
      </Sequence>
      <Sequence from={2495} durationInFrames={35}>
        <Audio src={staticFile("sfx/sfx-chime.wav")} volume={0.6} />
      </Sequence>
    </div>
  );
}
