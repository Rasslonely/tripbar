import type { CSSProperties } from "react";
import { Easing, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { CHIVO_MONO, WAYFIND } from "../theme";
import {
  BracketScrambleText,
  ConcentricShockwave,
  DitherPixelWipe,
  EASE_IN_CUBIC,
  EASE_OUT_EXPO,
  EASE_OUT_QUART,
  GlitchBurst,
  ImpactShake,
  MorphToastPill,
  OrbitalArcs,
  PolarityCircleWipe,
  RackFocusLayer,
  SpecularCard,
  StaggerWords,
} from "./TripbarMotionKit";

export { MorphToastPill as RecordlyToast };

function SurfaceTexture({
  dark,
  frame,
  gridSize = 120,
  crosshairs = false,
  panX = 0,
}: {
  readonly dark: boolean;
  readonly frame: number;
  readonly gridSize?: number;
  readonly crosshairs?: boolean;
  readonly panX?: number;
}) {
  const driftX = (frame * 0.34 + panX) % gridSize;
  const driftY = (frame * 0.16) % gridSize;
  const gridColor = dark ? `${WAYFIND.inkRule}55` : `${WAYFIND.rule}88`;
  const radial = dark
    ? "radial-gradient(ellipse 75% 65% at 50% 42%, oklch(25% 0.035 262 / 0.58) 0%, transparent 72%)"
    : "radial-gradient(ellipse 75% 65% at 52% 45%, oklch(99% 0.008 250 / 0.85) 0%, transparent 72%)";

  return (
    <>
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: -gridSize,
          backgroundImage: `linear-gradient(${gridColor} 1px, transparent 1px), linear-gradient(90deg, ${gridColor} 1px, transparent 1px)`,
          backgroundSize: `${gridSize}px ${gridSize}px`,
          transform: `translate3d(${-driftX.toFixed(2)}px, ${-driftY.toFixed(2)}px, 0)`,
          opacity: dark ? 0.44 : 0.62,
          pointerEvents: "none",
        }}
      />
      {crosshairs ? (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            opacity: dark ? 0.25 : 0.32,
          }}
        >
          <div
            style={{
              position: "absolute",
              left: "12%",
              top: 0,
              bottom: 0,
              width: 1,
              backgroundColor: dark ? WAYFIND.accent : WAYFIND.ink,
            }}
          />
          <div
            style={{
              position: "absolute",
              left: "88%",
              top: 0,
              bottom: 0,
              width: 1,
              backgroundColor: dark ? WAYFIND.accent : WAYFIND.ink,
            }}
          />
          <div
            style={{
              position: "absolute",
              top: "14%",
              left: 0,
              right: 0,
              height: 1,
              backgroundColor: dark ? WAYFIND.accent : WAYFIND.ink,
            }}
          />
          <div
            style={{
              position: "absolute",
              top: "86%",
              left: 0,
              right: 0,
              height: 1,
              backgroundColor: dark ? WAYFIND.accent : WAYFIND.ink,
            }}
          />
        </div>
      ) : null}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: radial,
          pointerEvents: "none",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: `url(${staticFile("grain.png")})`,
          backgroundRepeat: "repeat",
          backgroundSize: "256px 256px",
          opacity: dark ? 0.28 : 0.18,
          pointerEvents: "none",
        }}
      />
    </>
  );
}

function getExitBlurStyle(
  frame: number,
  exitStart: number,
  exitEnd: number,
  maxPx = 9,
): CSSProperties {
  if (frame <= exitStart || frame > exitEnd) {
    return {};
  }
  const p = interpolate(frame, [exitStart, exitEnd], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_CUBIC,
  });
  return p > 0.05 ? { filter: `blur(${(p * maxPx).toFixed(1)}px)` } : {};
}

/**
 * ACT 1 V2: PitchHookScene (960 frames = 16.0s @ 60fps | Comp 0:00 - 0:16)
 * Beat 1A (0..330):   ImpactShake + GlitchBurst + red scanline + ConcentricShockwave on 300 bps breach
 * Beat 1B (330..660): PolarityCircleWipe to Paper + CAD crosshairs + wireframe->SpecularCard inflation
 * Beat 1C (660..960): DitherPixelWipe -> knife-switch slam + ImpactShake + OrbitalArcs -> DitherPixelWipe exit
 */
export function PitchHookScene() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Beat 1A: YieldBlox Spike (0..330)
  const spikeProgress = interpolate(frame, [24, 134], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
  const counterProgress = interpolate(frame, [38, 148], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT_EXPO,
  });
  const drainAmount = (counterProgress * 10.8).toFixed(1);
  const macroPush1A = interpolate(frame, [0, 330], [1.0, 1.06], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT_QUART,
  });
  const hook1Exit = interpolate(frame, [308, 330], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_CUBIC,
  });

  // Exact polyline tip tracking
  const spikeCoords: readonly (readonly [number, number])[] = [
    [0, 340],
    [160, 336],
    [290, 332],
    [410, 330],
    [480, 326],
    [520, 255],
    [565, 122],
    [612, 38],
    [690, 46],
    [820, 42],
  ];
  const spikePoints = spikeCoords.map(([x, y]) => `${x},${y}`).join(" ");
  let pathLength = 0;
  const segLens: number[] = [];
  for (let i = 0; i < spikeCoords.length - 1; i += 1) {
    const a = spikeCoords[i];
    const b = spikeCoords[i + 1];
    if (!a || !b) continue;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segLens.push(len);
    pathLength += len;
  }
  const targetDist = pathLength * spikeProgress;
  let tipX = 0;
  let tipY = 340;
  let acc = 0;
  for (let i = 0; i < segLens.length; i += 1) {
    const len = segLens[i] ?? 0;
    const a = spikeCoords[i];
    const b = spikeCoords[i + 1];
    if (!a || !b) continue;
    if (acc + len >= targetDist || i === segLens.length - 1) {
      const localT = len > 0 ? Math.max(0, Math.min(1, (targetDist - acc) / len)) : 0;
      tipX = a[0] + (b[0] - a[0]) * localT;
      tipY = a[1] + (b[1] - a[1]) * localT;
      break;
    }
    acc += len;
  }
  const dashOffset = pathLength * (1 - spikeProgress);
  const datumY = 290;
  const breachCrossed = tipY <= datumY;
  const spotReadout = (
    1 +
    interpolate(tipY, [38, 340], [105.4, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    })
  ).toFixed(2);
  const breachFlash =
    frame >= 91 && frame <= 116
      ? interpolate(frame, [91, 96, 116], [0, 0.28, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 0;

  // Beat 1B: $5B+ vs $58 Skew (330..660)
  const f1B = frame - 330;
  const rwaEnter = spring({
    frame: Math.max(0, f1B - 8),
    fps,
    config: { damping: 18, stiffness: 160, mass: 0.85 },
  });
  const inflateTile1 = spring({
    frame: Math.max(0, f1B - 24),
    fps,
    config: { damping: 16, stiffness: 185, mass: 0.8 },
  });
  const inflateTile2 = spring({
    frame: Math.max(0, f1B - 42),
    fps,
    config: { damping: 16, stiffness: 185, mass: 0.8 },
  });
  const barFill = interpolate(f1B, [34, 104], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT_EXPO,
  });
  const hook2Exit = interpolate(frame, [638, 660], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_CUBIC,
  });

  // Beat 1C: Knife-switch slam + OrbitalArcs + Tripbar reveal (660..960)
  const f1C = frame - 660;
  const switchClose = spring({
    frame: Math.max(0, f1C - 4),
    fps,
    config: { damping: 14, stiffness: 230, mass: 0.7 },
  });
  const bladeAngle = interpolate(switchClose, [0, 1], [-52, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const brandIn = spring({
    frame: Math.max(0, f1C - 10),
    fps,
    config: { damping: 18, stiffness: 160, mass: 0.86 },
  });

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        overflow: "hidden",
        backgroundColor: WAYFIND.ink,
        fontFamily: CHIVO_MONO,
      }}
    >
      {/* Beat 1A: Exploit Spike with ImpactShake + GlitchBurst + Scanline + Shockwave */}
      {frame < 342 ? (
        <ImpactShake triggerFrame={94} duration={16} amplitude={15} rotDeg={0.75}>
          <GlitchBurst triggerFrame={94} duration={16} intensity={11} scanline>
            <div
              style={{
                width: "100%",
                height: "100%",
                position: "relative",
                transform: `scale(${macroPush1A.toFixed(4)})`,
                transformOrigin: "64% 58%",
              }}
            >
              <SurfaceTexture dark frame={frame} crosshairs />
              {breachFlash > 0.005 ? (
                <div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    inset: 0,
                    backgroundColor: WAYFIND.error,
                    opacity: breachFlash,
                    pointerEvents: "none",
                    zIndex: 1,
                  }}
                />
              ) : null}

              <ConcentricShockwave
                triggerFrame={94}
                duration={36}
                color={WAYFIND.error}
                size={620}
                x="62%"
                y="62%"
              />

              <div
                style={{
                  position: "relative",
                  zIndex: 2,
                  width: "100%",
                  height: "100%",
                  padding: "104px 112px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  opacity: 1 - hook1Exit,
                  ...getExitBlurStyle(frame, 308, 330),
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                  }}
                >
                  <div style={{ maxWidth: 920 }}>
                    <StaggerWords
                      text="Feb 2026: one thin-book oracle spike drained YieldBlox."
                      startFrame={4}
                      staggerFrames={3}
                      style={{
                        fontSize: 28,
                        fontWeight: 500,
                        color: WAYFIND.inkMuted,
                        marginBottom: 18,
                      }}
                    />
                    <div
                      style={{
                        fontSize: 178,
                        fontWeight: 800,
                        color: WAYFIND.accent2,
                        lineHeight: 0.92,
                        letterSpacing: "-0.045em",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      -${drainAmount}M
                    </div>
                  </div>

                  <SpecularCard
                    dark
                    accentColor={breachCrossed ? WAYFIND.error : WAYFIND.accent}
                    borderColor={breachCrossed ? WAYFIND.error : WAYFIND.inkRule}
                    backgroundColor={breachCrossed ? `${WAYFIND.error}26` : `${WAYFIND.ink2}88`}
                    padding="16px 26px"
                    sweepDelay={86}
                    sweepDuration={36}
                  >
                    <div
                      style={{
                        fontSize: 17,
                        color: WAYFIND.inkMuted,
                        fontWeight: 500,
                        textAlign: "right",
                      }}
                    >
                      USTRY SPOT FEED
                    </div>
                    <div
                      style={{
                        fontSize: 40,
                        fontWeight: 800,
                        color: breachCrossed ? WAYFIND.accent2 : WAYFIND.paper,
                        marginTop: 6,
                        textAlign: "right",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      ${spotReadout}
                    </div>
                  </SpecularCard>
                </div>

                {/* Animated SVG Price Spike Trace */}
                <div style={{ position: "relative", width: "100%", height: 390 }}>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 840 380"
                    width="100%"
                    height="100%"
                    preserveAspectRatio="none"
                  >
                    <line
                      x1={0}
                      y1={datumY}
                      x2={840}
                      y2={datumY}
                      stroke={WAYFIND.error}
                      strokeWidth={2.5}
                      strokeDasharray="12 8"
                    />
                    <line
                      x1={0}
                      y1={340}
                      x2={840}
                      y2={340}
                      stroke={WAYFIND.inkRule}
                      strokeWidth={2}
                    />
                    {breachCrossed ? (
                      <line
                        x1={502}
                        y1={0}
                        x2={502}
                        y2={340}
                        stroke={WAYFIND.accent2}
                        strokeWidth={2.5}
                        opacity={Math.min(1, (frame - 65) / 10)}
                      />
                    ) : null}
                    <polyline
                      fill="none"
                      stroke={WAYFIND.accent2}
                      strokeWidth={7}
                      strokeLinecap="square"
                      strokeLinejoin="miter"
                      points={spikePoints}
                      strokeDasharray={pathLength}
                      strokeDashoffset={dashOffset}
                    />
                    {spikeProgress > 0.02 && spikeProgress < 0.995 ? (
                      <circle cx={tipX} cy={tipY} r={11} fill={WAYFIND.paper} />
                    ) : null}
                  </svg>
                  <div
                    style={{
                      position: "absolute",
                      right: 12,
                      top: 248,
                      fontSize: 20,
                      fontWeight: 800,
                      color: WAYFIND.error,
                      backgroundColor: WAYFIND.ink,
                      border: `1.5px solid ${WAYFIND.error}`,
                      padding: "4px 12px",
                    }}
                  >
                    300 bps safe limit breached
                  </div>
                </div>
              </div>
            </div>
          </GlitchBurst>
        </ImpactShake>
      ) : null}

      {/* Beat 1B: PolarityCircleWipe -> Paper + CAD Crosshairs + Wireframe->Solid SpecularCard Inflation */}
      {frame >= 324 && frame < 680 ? (
        <PolarityCircleWipe durationFrames={24} origin="78% 24%">
          <div
            style={{
              position: "absolute",
              inset: 0,
              backgroundColor: WAYFIND.paper,
              overflow: "hidden",
              zIndex: 4,
            }}
          >
            <SurfaceTexture dark={false} frame={frame} gridSize={96} crosshairs />
            <div
              style={{
                position: "relative",
                zIndex: 2,
                width: "100%",
                height: "100%",
                padding: "108px 112px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                opacity: 1 - hook2Exit,
                ...getExitBlurStyle(frame, 638, 660),
              }}
            >
              <StaggerWords
                text="Billions sit on Stellar today. Moving a single feed still costs pocket change."
                startFrame={336}
                staggerFrames={3}
                style={{
                  fontSize: 38,
                  fontWeight: 500,
                  color: WAYFIND.ink,
                  maxWidth: 1200,
                  lineHeight: 1.28,
                }}
              />

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1.1fr 0.9fr",
                  gap: 64,
                  alignItems: "end",
                }}
              >
                <div
                  style={{
                    borderLeft: `8px solid ${WAYFIND.accent}`,
                    paddingLeft: 36,
                    transform: `translate3d(0, ${((1 - rwaEnter) * 44).toFixed(1)}px, 0)`,
                    opacity: Math.min(1, rwaEnter * 1.4),
                  }}
                >
                  <div
                    style={{
                      fontSize: 22,
                      fontWeight: 800,
                      color: WAYFIND.accent,
                      letterSpacing: "0.02em",
                    }}
                  >
                    STELLAR RWAs &amp; DEFI
                  </div>
                  <div
                    style={{
                      fontSize: 186,
                      fontWeight: 800,
                      color: WAYFIND.ink,
                      lineHeight: 0.92,
                      letterSpacing: "-0.045em",
                      marginTop: 12,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    $5B+
                  </div>
                </div>

                {/* Wireframe -> Solid SpecularCard elastic stack */}
                <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
                  <div
                    style={{
                      transform: `scale(${(0.92 + 0.08 * inflateTile1).toFixed(4)}) translate3d(${((1 - inflateTile1) * 44).toFixed(1)}px, 0, 0)`,
                      opacity: Math.min(1, inflateTile1 * 1.35),
                    }}
                  >
                    <SpecularCard
                      dark
                      accentColor={WAYFIND.error}
                      borderColor={WAYFIND.ink}
                      backgroundColor={inflateTile1 > 0.45 ? WAYFIND.ink : "transparent"}
                      padding="28px 34px"
                      sweepDelay={355}
                      sweepDuration={42}
                    >
                      <div
                        style={{
                          fontSize: 20,
                          color: inflateTile1 > 0.45 ? WAYFIND.inkMuted : WAYFIND.ink,
                          fontWeight: 500,
                        }}
                      >
                        Live USTRY 2% SDEX skew cost
                      </div>
                      <div
                        style={{
                          fontSize: 88,
                          fontWeight: 800,
                          color: inflateTile1 > 0.45 ? WAYFIND.accent2 : WAYFIND.error,
                          lineHeight: 1.0,
                          marginTop: 10,
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        $58
                      </div>
                      <div
                        style={{
                          marginTop: 16,
                          height: 8,
                          width: "100%",
                          backgroundColor: WAYFIND.inkRule,
                        }}
                      >
                        <div
                          style={{
                            height: "100%",
                            width: "100%",
                            backgroundColor: WAYFIND.error,
                            transformOrigin: "left center",
                            transform: `scaleX(${barFill})`,
                          }}
                        />
                      </div>
                    </SpecularCard>
                  </div>

                  <div
                    style={{
                      transform: `scale(${(0.92 + 0.08 * inflateTile2).toFixed(4)}) translate3d(${((1 - inflateTile2) * 44).toFixed(1)}px, 0, 0)`,
                      opacity: Math.min(1, inflateTile2 * 1.35),
                    }}
                  >
                    <SpecularCard
                      dark={false}
                      accentColor={WAYFIND.accent}
                      borderColor={WAYFIND.ink}
                      padding="22px 34px"
                      sweepDelay={372}
                      sweepDuration={40}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "baseline",
                        }}
                      >
                        <div style={{ fontSize: 22, fontWeight: 500, color: WAYFIND.ink2 }}>
                          EURC 2% depth skew
                        </div>
                        <div
                          style={{
                            fontSize: 52,
                            fontWeight: 800,
                            color: WAYFIND.error,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          $8.9k
                        </div>
                      </div>
                    </SpecularCard>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </PolarityCircleWipe>
      ) : null}

      {/* Beat 1C: DitherPixelWipe -> Knife-Switch Slam + ImpactShake + Shockwave + OrbitalArcs */}
      {frame >= 654 ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: WAYFIND.ink,
            zIndex: 6,
            overflow: "hidden",
          }}
        >
          <ImpactShake triggerFrame={672} duration={16} amplitude={13} rotDeg={0.6}>
            <SurfaceTexture dark frame={frame} crosshairs />
            <OrbitalArcs
              size={640}
              primaryColor={WAYFIND.accent}
              secondaryColor={WAYFIND.accent2}
              opacity={0.72}
            />
            <ConcentricShockwave
              triggerFrame={672}
              duration={34}
              color={WAYFIND.accent2}
              size={680}
              x="50%"
              y="44%"
            />

            <div
              style={{
                position: "relative",
                zIndex: 2,
                width: "100%",
                height: "100%",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                opacity: Math.min(1, brandIn * 1.4),
                transform: `scale(${(0.93 + 0.07 * brandIn).toFixed(4)})`,
              }}
            >
              {/* Mechanical Busbar Knife-Switch SVG */}
              <svg
                aria-hidden="true"
                width={320}
                height={116}
                viewBox="0 0 320 116"
                style={{ marginBottom: 24 }}
              >
                <line x1={12} y1={78} x2={112} y2={78} stroke={WAYFIND.paper2} strokeWidth={8} />
                <line x1={208} y1={78} x2={308} y2={78} stroke={WAYFIND.paper2} strokeWidth={8} />
                <circle cx={112} cy={78} r={11} fill={WAYFIND.accent} />
                <circle cx={208} cy={78} r={11} fill={WAYFIND.accent2} />
                <g transform={`translate(112, 78) rotate(${bladeAngle.toFixed(2)})`}>
                  <rect x={0} y={-8} width={104} height={16} fill={WAYFIND.accent} />
                  <rect x={82} y={-14} width={22} height={28} fill={WAYFIND.accent2} />
                </g>
              </svg>

              <div
                style={{
                  border: `2px solid ${WAYFIND.accent}`,
                  backgroundColor: WAYFIND.accent,
                  color: WAYFIND.accentInk,
                  padding: "10px 26px",
                  fontSize: 22,
                  fontWeight: 800,
                  marginBottom: 22,
                }}
              >
                PROTOCOL 30 | SEP-40
              </div>

              <div
                style={{
                  fontSize: 158,
                  fontWeight: 800,
                  color: WAYFIND.paper,
                  letterSpacing: "-0.045em",
                  lineHeight: 0.96,
                }}
              >
                Tripbar
              </div>

              <StaggerWords
                text="Drop-in SEP-40 circuit breaker. Zero pool lines changed."
                startFrame={684}
                staggerFrames={3}
                style={{
                  marginTop: 28,
                  fontSize: 32,
                  fontWeight: 500,
                  color: WAYFIND.inkMuted,
                  justifyContent: "center",
                }}
              />
            </div>
          </ImpactShake>
        </div>
      ) : null}

      {/* DitherPixelWipe into Beat 1C */}
      {frame >= 650 && frame < 672 ? (
        <div style={{ position: "absolute", inset: 0, zIndex: 18 }}>
          <DitherPixelWipe
            durationFrames={22}
            mode="cover-and-reveal"
            color={WAYFIND.accent}
            accentColor={WAYFIND.ink}
          />
        </div>
      ) : null}

      {/* DitherPixelWipe exiting Act 1 into Act 2 Live Demo */}
      {frame >= 936 ? (
        <div style={{ position: "absolute", inset: 0, zIndex: 24 }}>
          <DitherPixelWipe
            durationFrames={24}
            mode="cover"
            color={WAYFIND.accent}
            accentColor={WAYFIND.ink}
          />
        </div>
      ) : null}
    </div>
  );
}

const ECOSYSTEM_TARGETS = [
  { name: "Blend v2.1", role: "Lending pools", x: 1360, y: 120 },
  { name: "Etherfuse USTRY", role: "Tokenized T-bills", x: 1360, y: 244 },
  { name: "DeFindex", role: "Vault routers", x: 1360, y: 368 },
  { name: "Templar", role: "Credit markets", x: 1360, y: 492 },
  { name: "Soroswap", role: "DEX liquidity", x: 1360, y: 616 },
  { name: "AI Agents", role: "Public Guard API", x: 1360, y: 740 },
] as const;

const MOAT_ROWS = [
  { name: "Single-feed Oracle", detail: "No quorum or emergency stop", highlight: false },
  { name: "Haircut (LTV)", detail: "Complementary sizing, not a SEP-40 breaker", highlight: false },
  { name: "Validator Freeze", detail: "Reactive after funds drain", highlight: false },
  {
    name: "Tripbar (SEP-40)",
    detail: "Atomic pre-borrow block | Dual FailMode | Live SDEX radar",
    highlight: true,
  },
] as const;

const ROADMAP_PHASES = [
  {
    quarter: "Q1 2027",
    title: "External Rust audit",
    detail: "Blend v2.1 & USTRY Mainnet launch",
    pct: 0.34,
  },
  {
    quarter: "Q2 2027",
    title: "3-source quorum",
    detail: "Reflector + Pyth + RedStone Mainnet feeds",
    pct: 0.68,
  },
  {
    quarter: "Q3 2027",
    title: "Post-quantum multisig",
    detail: "ML-DSA-65 (CAP-87) guardian governance",
    pct: 1.0,
  },
] as const;

/**
 * ACT 3 V2: PitchOutroDeck (1740 frames = 29.0s @ 60fps | Comp 1:31 - 2:00)
 * Beat 3A (0..480):     PolarityCircleWipe + 3D perspective card fan & animated cobalt packets
 * Beat 3B (480..960):   DitherPixelWipe + RackFocusLayer DOF (competitors blur, Tripbar pops 3D)
 * Beat 3C (960..1380):  PolarityCircleWipe + Graph-paper workbench conveyor + cubic-bezier spline + circular rings
 * Beat 3D (1380..1740): DitherPixelWipe + BracketScrambleText + OrbitalArcs + Closing CTA
 */
export function PitchOutroDeck() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Beat 3A: B2B Ecosystem
  const ecoIn = spring({ frame, fps, config: { damping: 18, stiffness: 155, mass: 0.88 } });
  const ecoOut = interpolate(frame, [458, 480], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_CUBIC,
  });
  const pulsePhase = (frame * 0.022) % 1;

  // Beat 3B: Moat Comparison with RackFocus DOF
  const f3B = frame - 480;
  const rackProgress = interpolate(f3B, [120, 168], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT_EXPO,
  });
  const moatOut = interpolate(frame, [938, 960], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_CUBIC,
  });

  // Beat 3C: Graph-Paper Conveyor + Bezier Spline + Circular Rings
  const f3C = frame - 960;
  const conveyorPan = interpolate(f3C, [0, 420], [0, 96], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const splineDraw = interpolate(f3C, [20, 260], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT_QUART,
  });
  const roadOut = interpolate(frame, [1358, 1380], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_CUBIC,
  });

  // Beat 3D: BracketScramble -> OrbitalArcs + CTA
  const f3D = frame - 1380;
  const showScramble = f3D < 74;
  const lockupIn = spring({
    frame: Math.max(0, f3D - 72),
    fps,
    config: { damping: 18, stiffness: 160, mass: 0.88 },
  });
  const closePush = interpolate(f3D, [72, 360], [1.0, 1.038], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const proofMetrics = [
    { label: "DROP-IN SEP-40", value: "0 Lines Changed" },
    { label: "FORMAL CHECKS", value: "6,480 States" },
    { label: "LIVE TESTNET", value: "103 Tests | 26 Txs" },
  ] as const;

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        overflow: "hidden",
        backgroundColor: WAYFIND.paper,
        fontFamily: CHIVO_MONO,
      }}
    >
      {/* Beat 3A: PolarityCircleWipe -> 3D Perspective Card Fan Ecosystem */}
      {frame < 495 ? (
        <PolarityCircleWipe durationFrames={22} origin="50% 50%">
          <div
            style={{
              position: "absolute",
              inset: 0,
              backgroundColor: WAYFIND.paper,
              overflow: "hidden",
              zIndex: 2,
            }}
          >
            <SurfaceTexture dark={false} frame={frame} gridSize={96} crosshairs />
            <div
              style={{
                position: "relative",
                zIndex: 2,
                width: "100%",
                height: "100%",
                opacity: 1 - ecoOut,
                ...getExitBlurStyle(frame, 458, 480),
              }}
            >
              <div style={{ position: "absolute", top: 72, left: 108, maxWidth: 1080 }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: WAYFIND.accent }}>
                  B2B STELLAR INFRASTRUCTURE
                </div>
                <StaggerWords
                  text="Built for B2B Stellar DeFi and autonomous agents."
                  startFrame={6}
                  staggerFrames={3}
                  style={{
                    fontSize: 54,
                    fontWeight: 800,
                    color: WAYFIND.ink,
                    lineHeight: 1.12,
                    marginTop: 12,
                    letterSpacing: "-0.025em",
                  }}
                />
              </div>

              {/* Animated cobalt busbar + traveling square data packets */}
              <svg
                aria-hidden="true"
                viewBox="0 0 1920 1080"
                width={1920}
                height={1080}
                style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
              >
                <line x1={1080} y1={174} x2={1080} y2={794} stroke={WAYFIND.ink} strokeWidth={4} />
                <line
                  x1={740}
                  y1={484}
                  x2={1080}
                  y2={484}
                  stroke={WAYFIND.accent}
                  strokeWidth={6}
                />
                <rect
                  x={740 + pulsePhase * 332}
                  y={476}
                  width={16}
                  height={16}
                  fill={WAYFIND.accent2}
                  stroke={WAYFIND.ink}
                  strokeWidth={2}
                />
                {ECOSYSTEM_TARGETS.map((node, idx) => {
                  const cy = node.y + 54;
                  const localP = (pulsePhase + idx * 0.14) % 1;
                  return (
                    <g key={node.name}>
                      <line
                        x1={1080}
                        y1={cy}
                        x2={1358}
                        y2={cy}
                        stroke={WAYFIND.ink}
                        strokeWidth={3}
                      />
                      <rect
                        x={1080 + localP * 268}
                        y={cy - 6}
                        width={12}
                        height={12}
                        fill={WAYFIND.accent}
                      />
                      <circle cx={1080} cy={cy} r={6} fill={WAYFIND.ink} />
                    </g>
                  );
                })}
              </svg>

              {/* Central Guard Specular Hub */}
              <div
                style={{
                  position: "absolute",
                  left: 108,
                  top: 374,
                  width: 632,
                  transform: `translate3d(${((1 - ecoIn) * -36).toFixed(1)}px, 0, 0)`,
                }}
              >
                <SpecularCard
                  dark
                  accentColor={WAYFIND.accent}
                  borderColor={WAYFIND.accent}
                  padding="40px 44px"
                  sweepDelay={18}
                  sweepDuration={50}
                >
                  <div style={{ fontSize: 20, color: WAYFIND.accent2, fontWeight: 800 }}>
                    DROP-IN ORACLE LAYER
                  </div>
                  <div
                    style={{
                      fontSize: 52,
                      fontWeight: 800,
                      color: WAYFIND.paper,
                      marginTop: 10,
                      letterSpacing: "-0.03em",
                    }}
                  >
                    Tripbar SEP-40 Guard
                  </div>
                  <div style={{ fontSize: 22, color: WAYFIND.inkMuted, marginTop: 12 }}>
                    Multi-oracle quorum | Dual FailMode | Guard API
                  </div>
                </SpecularCard>
              </div>

              {/* 3D Perspective Fanned Protocol Nodes */}
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  perspective: "1400px",
                  pointerEvents: "none",
                }}
              >
                {ECOSYSTEM_TARGETS.map((node, idx) => {
                  const rowIn = spring({
                    frame: Math.max(0, frame - 14 - idx * 5),
                    fps,
                    config: { damping: 18, stiffness: 175, mass: 0.8 },
                  });
                  const tiltY = -10 + (idx - 2.5) * 1.4;
                  const driftZ = Math.sin(frame * 0.05 + idx * 0.7) * 6;
                  return (
                    <div
                      key={node.name}
                      style={{
                        position: "absolute",
                        left: node.x,
                        top: node.y,
                        width: 444,
                        height: 108,
                        backgroundColor: WAYFIND.paper3,
                        border: `3px solid ${WAYFIND.ink}`,
                        padding: "18px 26px",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        opacity: Math.min(1, rowIn * 1.4),
                        boxShadow: "0 18px 34px -14px rgba(10, 14, 24, 0.24)",
                        transform: `translate3d(${((1 - rowIn) * 64).toFixed(1)}px, 0, ${driftZ.toFixed(1)}px) rotateY(${tiltY.toFixed(1)}deg)`,
                        transformOrigin: "left center",
                      }}
                    >
                      <div style={{ fontSize: 28, fontWeight: 800, color: WAYFIND.ink }}>
                        {node.name}
                      </div>
                      <div
                        style={{
                          fontSize: 18,
                          fontWeight: 500,
                          color: WAYFIND.muted,
                          marginTop: 4,
                        }}
                      >
                        {node.role}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </PolarityCircleWipe>
      ) : null}

      {/* Beat 3B: Moat Comparison with RackFocus DOF Attenuation */}
      {frame >= 474 && frame < 972 ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: WAYFIND.ink,
            zIndex: 4,
            overflow: "hidden",
          }}
        >
          <ImpactShake triggerFrame={604} duration={12} amplitude={8} rotDeg={0.35}>
            <SurfaceTexture dark frame={frame} />
            <ConcentricShockwave
              triggerFrame={604}
              duration={30}
              color={WAYFIND.accent2}
              size={620}
              x="50%"
              y="72%"
            />
            <div
              style={{
                position: "relative",
                zIndex: 2,
                width: "100%",
                height: "100%",
                padding: "108px 112px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                opacity: 1 - moatOut,
                ...getExitBlurStyle(frame, 938, 960),
              }}
            >
              <div style={{ fontSize: 22, fontWeight: 800, color: WAYFIND.accent2 }}>
                DEFENSE BEFORE BORROW
              </div>
              <StaggerWords
                text="How Tripbar compares"
                startFrame={488}
                staggerFrames={4}
                style={{
                  fontSize: 60,
                  fontWeight: 800,
                  color: WAYFIND.paper,
                  marginTop: 10,
                  marginBottom: 54,
                  letterSpacing: "-0.03em",
                }}
              />

              <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
                {MOAT_ROWS.map((row, idx) => {
                  const enter = spring({
                    frame: Math.max(0, f3B - 14 - idx * 8),
                    fps,
                    config: { damping: 18, stiffness: 170, mass: 0.85 },
                  });
                  const isWinner = row.highlight;
                  return (
                    <RackFocusLayer key={row.name} focused={isWinner} progress={rackProgress}>
                      <div
                        style={{
                          opacity: Math.min(1, enter * 1.4),
                          transform: `translate3d(${((1 - enter) * -48).toFixed(1)}px, 0, 0)`,
                        }}
                      >
                        {isWinner ? (
                          <SpecularCard
                            dark
                            accentColor={WAYFIND.accent2}
                            borderColor={WAYFIND.accent2}
                            backgroundColor={WAYFIND.accent}
                            padding="34px 40px"
                            sweepDelay={124}
                            sweepDuration={44}
                          >
                            <div
                              style={{
                                display: "grid",
                                gridTemplateColumns: "0.9fr 1.6fr",
                                alignItems: "center",
                              }}
                            >
                              <div
                                style={{ fontSize: 38, fontWeight: 800, color: WAYFIND.accentInk }}
                              >
                                {row.name}
                              </div>
                              <div
                                style={{
                                  fontSize: 28,
                                  fontWeight: 800,
                                  color: WAYFIND.accent2,
                                  borderLeft: `3px solid ${WAYFIND.accent2}`,
                                  paddingLeft: 32,
                                }}
                              >
                                {row.detail}
                              </div>
                            </div>
                          </SpecularCard>
                        ) : (
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "0.9fr 1.6fr",
                              alignItems: "center",
                              border: `2.5px solid ${WAYFIND.inkRule}`,
                              backgroundColor: `${WAYFIND.ink2}55`,
                              padding: "26px 40px",
                            }}
                          >
                            <div style={{ fontSize: 30, fontWeight: 800, color: WAYFIND.paper2 }}>
                              {row.name}
                            </div>
                            <div
                              style={{
                                fontSize: 24,
                                fontWeight: 500,
                                color: WAYFIND.inkMuted,
                                borderLeft: `2px solid ${WAYFIND.inkRule}`,
                                paddingLeft: 32,
                              }}
                            >
                              {row.detail}
                            </div>
                          </div>
                        )}
                      </div>
                    </RackFocusLayer>
                  );
                })}
              </div>
            </div>
          </ImpactShake>
        </div>
      ) : null}

      {/* DitherPixelWipe into 3B */}
      {frame >= 468 && frame < 490 ? (
        <div style={{ position: "absolute", inset: 0, zIndex: 18 }}>
          <DitherPixelWipe
            durationFrames={22}
            mode="cover-and-reveal"
            color={WAYFIND.accent}
            accentColor={WAYFIND.ink}
          />
        </div>
      ) : null}

      {/* Beat 3C: Graph-Paper Workbench Conveyor + Bezier Spline + Circular Progress Rings */}
      {frame >= 954 && frame < 1392 ? (
        <PolarityCircleWipe durationFrames={22} origin="20% 50%">
          <div
            style={{
              position: "absolute",
              inset: 0,
              backgroundColor: WAYFIND.paper,
              overflow: "hidden",
              zIndex: 6,
            }}
          >
            <SurfaceTexture
              dark={false}
              frame={frame}
              gridSize={48}
              crosshairs
              panX={conveyorPan}
            />
            <div
              style={{
                position: "relative",
                zIndex: 2,
                width: "100%",
                height: "100%",
                padding: "104px 112px",
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                opacity: 1 - roadOut,
                ...getExitBlurStyle(frame, 1358, 1380),
              }}
            >
              <div style={{ fontSize: 22, fontWeight: 800, color: WAYFIND.accent }}>
                EXECUTION ROADMAP
              </div>
              <StaggerWords
                text="Path to Mainnet 2027"
                startFrame={968}
                staggerFrames={4}
                style={{
                  fontSize: 64,
                  fontWeight: 800,
                  color: WAYFIND.ink,
                  marginTop: 10,
                  marginBottom: 42,
                  letterSpacing: "-0.03em",
                }}
              />

              {/* Animated cubic-bezier timeline spline SVG */}
              <div style={{ position: "relative", height: 96, marginBottom: 18 }}>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 1696 96"
                  width="100%"
                  height="100%"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M 40 72 C 420 72, 480 24, 848 24 C 1220 24, 1280 72, 1656 72"
                    fill="none"
                    stroke={WAYFIND.rule}
                    strokeWidth={4}
                    strokeDasharray="10 8"
                  />
                  <path
                    d="M 40 72 C 420 72, 480 24, 848 24 C 1220 24, 1280 72, 1656 72"
                    fill="none"
                    stroke={WAYFIND.accent}
                    strokeWidth={6}
                    strokeDasharray={1720}
                    strokeDashoffset={1720 * (1 - splineDraw)}
                  />
                  <circle cx={40} cy={72} r={9} fill={WAYFIND.accent} />
                  <circle
                    cx={848}
                    cy={24}
                    r={9}
                    fill={splineDraw > 0.45 ? WAYFIND.accent : WAYFIND.rule}
                  />
                  <circle
                    cx={1656}
                    cy={72}
                    r={9}
                    fill={splineDraw > 0.9 ? WAYFIND.accent2 : WAYFIND.rule}
                    stroke={WAYFIND.ink}
                    strokeWidth={2}
                  />
                </svg>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 36 }}>
                {ROADMAP_PHASES.map((phase, idx) => {
                  const enter = spring({
                    frame: Math.max(0, f3C - 20 - idx * 32),
                    fps,
                    config: { damping: 18, stiffness: 165, mass: 0.85 },
                  });
                  const ringFill = interpolate(
                    f3C,
                    [26 + idx * 36, 98 + idx * 36],
                    [0, phase.pct],
                    {
                      extrapolateLeft: "clamp",
                      extrapolateRight: "clamp",
                      easing: EASE_OUT_EXPO,
                    },
                  );
                  const radius = 26;
                  const circ = 2 * Math.PI * radius;
                  return (
                    <div
                      key={phase.quarter}
                      style={{
                        opacity: Math.min(1, enter * 1.4),
                        transform: `translate3d(0, ${((1 - enter) * 38).toFixed(1)}px, 0)`,
                      }}
                    >
                      <SpecularCard
                        dark={false}
                        accentColor={WAYFIND.accent}
                        borderColor={WAYFIND.ink}
                        padding="32px 32px"
                        sweepDelay={28 + idx * 34}
                        sweepDuration={40}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                          }}
                        >
                          <div
                            style={{
                              fontSize: 24,
                              fontWeight: 800,
                              color: WAYFIND.accent,
                              fontVariantNumeric: "tabular-nums",
                            }}
                          >
                            {phase.quarter}
                          </div>
                          {/* Circular radial progress ring */}
                          <svg aria-hidden="true" width={64} height={64} viewBox="0 0 64 64">
                            <circle
                              cx={32}
                              cy={32}
                              r={radius}
                              fill="none"
                              stroke={WAYFIND.rule}
                              strokeWidth={5}
                            />
                            <circle
                              cx={32}
                              cy={32}
                              r={radius}
                              fill="none"
                              stroke={WAYFIND.accent}
                              strokeWidth={5}
                              strokeDasharray={circ}
                              strokeDashoffset={circ * (1 - ringFill)}
                              transform="rotate(-90 32 32)"
                            />
                            <text
                              x={32}
                              y={37}
                              textAnchor="middle"
                              fontSize={14}
                              fontWeight={800}
                              fill={WAYFIND.ink}
                            >
                              {Math.round(ringFill * 100)}%
                            </text>
                          </svg>
                        </div>
                        <div
                          style={{
                            fontSize: 32,
                            fontWeight: 800,
                            color: WAYFIND.ink,
                            marginTop: 18,
                            lineHeight: 1.15,
                          }}
                        >
                          {phase.title}
                        </div>
                        <div
                          style={{
                            fontSize: 21,
                            fontWeight: 500,
                            color: WAYFIND.muted,
                            marginTop: 12,
                            lineHeight: 1.38,
                          }}
                        >
                          {phase.detail}
                        </div>
                      </SpecularCard>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </PolarityCircleWipe>
      ) : null}

      {/* Beat 3D: BracketScrambleText -> OrbitalArcs + ImpactShake + Closing Mark & CTA */}
      {frame >= 1372 ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: WAYFIND.ink,
            zIndex: 8,
            overflow: "hidden",
          }}
        >
          <ImpactShake triggerFrame={1454} duration={14} amplitude={11} rotDeg={0.45}>
            <SurfaceTexture dark frame={frame} crosshairs />
            <OrbitalArcs
              size={760}
              primaryColor={WAYFIND.accent}
              secondaryColor={WAYFIND.accent2}
              opacity={showScramble ? 0.35 : 0.78}
            />
            <ConcentricShockwave
              triggerFrame={1454}
              duration={36}
              color={WAYFIND.accent2}
              size={740}
              x="50%"
              y="48%"
            />

            <div
              style={{
                position: "relative",
                zIndex: 2,
                width: "100%",
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {showScramble ? (
                <BracketScrambleText
                  words={["AUDIT", "GUARD", "SNAP SHUT"]}
                  startFrame={1386}
                  framesPerWord={22}
                  fontSize={72}
                  color={WAYFIND.paper}
                  bracketColor={WAYFIND.accent2}
                />
              ) : (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    opacity: Math.min(1, lockupIn * 1.45),
                    transform: `scale(${((0.93 + 0.07 * lockupIn) * closePush).toFixed(4)})`,
                  }}
                >
                  <div
                    style={{
                      fontSize: 138,
                      fontWeight: 800,
                      letterSpacing: "-0.045em",
                      color: WAYFIND.paper,
                      lineHeight: 0.96,
                    }}
                  >
                    Tripbar
                  </div>
                  <div
                    style={{
                      marginTop: 18,
                      fontSize: 32,
                      color: WAYFIND.inkMuted,
                      fontWeight: 500,
                    }}
                  >
                    Snap shut before Transaction #1.
                  </div>

                  <div
                    style={{
                      marginTop: 46,
                      display: "flex",
                      border: `2px solid ${WAYFIND.inkRule}`,
                      backgroundColor: WAYFIND.ink,
                    }}
                  >
                    {proofMetrics.map((item, idx) => (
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

                  <div style={{ marginTop: 50, display: "flex", alignItems: "center", gap: 24 }}>
                    <SpecularCard
                      dark
                      accentColor={WAYFIND.accent2}
                      borderColor={WAYFIND.accent}
                      backgroundColor={WAYFIND.accent}
                      padding="18px 44px"
                      sweepDelay={1480}
                      sweepDuration={46}
                    >
                      <div style={{ fontSize: 30, fontWeight: 800, color: WAYFIND.accentInk }}>
                        tripbar.vercel.app
                      </div>
                    </SpecularCard>
                    <div
                      style={{
                        border: `2px solid ${WAYFIND.inkRule}`,
                        color: WAYFIND.paper2,
                        padding: "18px 28px",
                        fontSize: 22,
                        fontWeight: 500,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      CAB7K...X4LSCU
                    </div>
                  </div>
                </div>
              )}
            </div>
          </ImpactShake>
        </div>
      ) : null}

      {/* DitherPixelWipe into 3D */}
      {frame >= 1368 && frame < 1390 ? (
        <div style={{ position: "absolute", inset: 0, zIndex: 18 }}>
          <DitherPixelWipe
            durationFrames={22}
            mode="cover-and-reveal"
            color={WAYFIND.accent}
            accentColor={WAYFIND.ink}
          />
        </div>
      ) : null}
    </div>
  );
}
