import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CHIVO_MONO, WAYFIND } from "../theme";

/**
 * Cold Open Scene (0 - 300 frames / 5.0s @ 60fps):
 * Establishes the $10.8M YieldBlox exploit urgency, then wipes into Tripbar brand plate.
 */
export function ColdOpenScene() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Phase A: $10.8M problem hook (0..155)
  const hookIn = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 120, mass: 0.9 },
  });
  const hookOut = interpolate(frame, [140, 172], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.7, 0, 0.84, 0),
  });

  // Phase B: Tripbar reveal (155..300)
  const brandIn = spring({
    frame: Math.max(0, frame - 155),
    fps,
    config: { damping: 18, stiffness: 140, mass: 0.85 },
  });
  const wipeOut = interpolate(frame, [268, 300], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.65, 0, 0.35, 1),
  });

  const barScale = interpolate(frame, [15, 95], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.16, 1, 0.3, 1),
  });

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        backgroundColor: WAYFIND.ink,
        color: WAYFIND.paper,
        fontFamily: CHIVO_MONO,
        position: "relative",
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {/* Architectural grid */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: `linear-gradient(${WAYFIND.inkRule}40 1px, transparent 1px), linear-gradient(90deg, ${WAYFIND.inkRule}40 1px, transparent 1px)`,
          backgroundSize: "120px 120px",
          opacity: 0.45,
        }}
      />

      {/* Phase A: Problem Hook */}
      {frame < 180 ? (
        <div
          style={{
            position: "relative",
            zIndex: 2,
            maxWidth: 1320,
            padding: "0 80px",
            opacity: (1 - hookOut) * Math.min(1, hookIn * 1.4),
            transform: `translate3d(0, ${(1 - hookIn) * 48 - hookOut * 36}px, 0)`,
          }}
        >
          <div
            style={{
              display: "inline-block",
              border: `2px solid ${WAYFIND.error}`,
              color: WAYFIND.accent2,
              padding: "8px 18px",
              fontSize: 22,
              fontWeight: 800,
              marginBottom: 28,
            }}
          >
            FEB 2026 STELLAR EXPLOIT
          </div>
          <div
            style={{
              fontSize: 168,
              fontWeight: 800,
              color: WAYFIND.accent2,
              lineHeight: 0.94,
              letterSpacing: "-0.04em",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            $10.8M
          </div>
          <div
            style={{
              marginTop: 22,
              height: 4,
              width: 520,
              backgroundColor: WAYFIND.error,
              transformOrigin: "left center",
              transform: `scaleX(${barScale})`,
            }}
          />
          <div
            style={{
              marginTop: 28,
              fontSize: 34,
              fontWeight: 500,
              color: WAYFIND.paper2,
              lineHeight: 1.35,
            }}
          >
            One thin-book SDEX spike fooled a single oracle and drained YieldBlox.
          </div>
        </div>
      ) : null}

      {/* Phase B: Tripbar Solution Plate */}
      {frame >= 150 ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 3,
            opacity: Math.min(1, brandIn * 1.4) * (1 - wipeOut),
            transform: `scale(${0.92 + 0.08 * brandIn + wipeOut * 0.08})`,
          }}
        >
          <div
            style={{
              border: `3px solid ${WAYFIND.accent}`,
              backgroundColor: WAYFIND.accent,
              color: WAYFIND.accentInk,
              padding: "14px 32px",
              fontSize: 22,
              fontWeight: 800,
              marginBottom: 28,
            }}
          >
            PROTOCOL 30 · SEP-40
          </div>
          <div
            style={{
              fontSize: 148,
              fontWeight: 800,
              color: WAYFIND.paper,
              letterSpacing: "-0.04em",
              lineHeight: 1,
            }}
          >
            Tripbar
          </div>
          <div
            style={{
              marginTop: 26,
              fontSize: 32,
              fontWeight: 500,
              color: WAYFIND.inkMuted,
            }}
          >
            Multi-oracle circuit breaker &amp; live liquidity risk radar
          </div>
        </div>
      ) : null}

      {/* Cobalt exit shutter wipe */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: WAYFIND.accent,
          transformOrigin: "right center",
          transform: `scaleX(${wipeOut})`,
          opacity: wipeOut > 0.01 ? 1 : 0,
          zIndex: 10,
        }}
      />
    </div>
  );
}

/**
 * Outro Plate (0 - 540 frames / 9.0s local @ 60fps):
 */
export function OutroScene() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 120, mass: 0.9 },
  });

  const pills = [
    { label: "DROP-IN SEP-40", value: "0 Lines Changed" },
    { label: "FORMAL PROOF", value: "6,480 States" },
    { label: "LIVE TESTNET", value: "25 Verified Txs" },
  ] as const;

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        backgroundColor: WAYFIND.ink,
        color: WAYFIND.paper,
        fontFamily: CHIVO_MONO,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: `linear-gradient(${WAYFIND.inkRule}38 1px, transparent 1px), linear-gradient(90deg, ${WAYFIND.inkRule}38 1px, transparent 1px)`,
          backgroundSize: "120px 120px",
          opacity: 0.45,
        }}
      />

      <div
        style={{
          position: "relative",
          zIndex: 2,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          transform: `translate3d(0, ${(1 - enter) * 32}px, 0)`,
          opacity: Math.min(1, enter * 1.4),
        }}
      >
        <div
          style={{
            fontSize: 124,
            fontWeight: 800,
            letterSpacing: "-0.04em",
            color: WAYFIND.paper,
            lineHeight: 1,
          }}
        >
          Tripbar
        </div>
        <div
          style={{
            marginTop: 18,
            fontSize: 30,
            color: WAYFIND.inkMuted,
            fontWeight: 500,
          }}
        >
          Snap shut before Transaction #1.
        </div>

        <div
          style={{
            marginTop: 48,
            display: "flex",
            border: `2px solid ${WAYFIND.inkRule}`,
            backgroundColor: WAYFIND.ink,
          }}
        >
          {pills.map((item, idx) => (
            <div
              key={item.label}
              style={{
                padding: "24px 40px",
                borderLeft: idx > 0 ? `2px solid ${WAYFIND.inkRule}` : undefined,
                textAlign: "center",
              }}
            >
              <div style={{ fontSize: 16, color: WAYFIND.inkMuted, fontWeight: 500 }}>
                {item.label}
              </div>
              <div
                style={{
                  fontSize: 28,
                  color: WAYFIND.accent2,
                  fontWeight: 800,
                  marginTop: 8,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {item.value}
              </div>
            </div>
          ))}
        </div>

        <div
          style={{
            marginTop: 48,
            backgroundColor: WAYFIND.accent,
            color: WAYFIND.accentInk,
            padding: "16px 36px",
            fontSize: 26,
            fontWeight: 800,
          }}
        >
          pnpm demo
        </div>
      </div>
    </div>
  );
}
