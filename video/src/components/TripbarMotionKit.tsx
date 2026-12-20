import type { CSSProperties, ReactNode } from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CHIVO_MONO, WAYFIND } from "../theme";

export const EASE_OUT_EXPO = Easing.bezier(0.16, 1, 0.3, 1);
export const EASE_OUT_QUART = Easing.bezier(0.25, 1, 0.5, 1);
export const EASE_IN_CUBIC = Easing.bezier(0.32, 0, 0.67, 0);
export const EASE_IN_OUT_CUBIC = Easing.bezier(0.65, 0, 0.35, 1);

/**
 * Deterministic damped high-frequency camera vibration on impacts (breach, snap, 100x, BLOCKED).
 */
export function ImpactShake({
  triggerFrame,
  duration = 14,
  amplitude = 14,
  rotDeg = 0.7,
  children,
  style,
}: {
  readonly triggerFrame: number;
  readonly duration?: number;
  readonly amplitude?: number;
  readonly rotDeg?: number;
  readonly children: ReactNode;
  readonly style?: CSSProperties;
}) {
  const frame = useCurrentFrame();
  const dt = frame - triggerFrame;
  if (dt < 0 || dt > duration) {
    return <div style={{ width: "100%", height: "100%", ...style }}>{children}</div>;
  }
  const decay = Math.exp(-dt * 0.24);
  const dx = Math.sin(dt * 2.9) * amplitude * decay;
  const dy = Math.cos(dt * 3.7) * (amplitude * 0.62) * decay;
  const rot = Math.sin(dt * 2.3 + 0.6) * rotDeg * decay;

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        transform: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) rotate(${rot.toFixed(3)}deg)`,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/**
 * Chromatic red/cobalt RGB split drop-shadow + horizontal jitter + optional red scanline sweep.
 */
export function GlitchBurst({
  triggerFrame,
  duration = 16,
  intensity = 10,
  scanline = false,
  children,
  style,
}: {
  readonly triggerFrame: number;
  readonly duration?: number;
  readonly intensity?: number;
  readonly scanline?: boolean;
  readonly children: ReactNode;
  readonly style?: CSSProperties;
}) {
  const frame = useCurrentFrame();
  const dt = frame - triggerFrame;
  if (dt < 0 || dt > duration) {
    return (
      <div style={{ width: "100%", height: "100%", position: "relative", ...style }}>
        {children}
      </div>
    );
  }
  const env = 1 - dt / duration;
  const dx = Math.sin(dt * 4.3) * intensity * env;
  const dy = Math.cos(dt * 5.9) * (intensity * 0.28) * env;
  const split = Math.max(1.5, env * 7.5);
  const scanPct = (dt / duration) * 100;

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        transform: `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`,
        filter: `drop-shadow(${split.toFixed(1)}px 0 0 rgba(220, 38, 38, 0.72)) drop-shadow(-${split.toFixed(1)}px 0 0 rgba(37, 99, 235, 0.72))`,
        ...style,
      }}
    >
      {children}
      {scanline ? (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: `${scanPct.toFixed(1)}%`,
            height: 6,
            backgroundColor: WAYFIND.error,
            boxShadow: `0 0 28px ${WAYFIND.error}`,
            opacity: Math.max(0.25, env),
            pointerEvents: "none",
            zIndex: 30,
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Circular clip-path expansion wipe for dark <-> light polarity switches.
 */
export function PolarityCircleWipe({
  durationFrames = 24,
  origin = "50% 50%",
  children,
  style,
}: {
  readonly durationFrames?: number;
  readonly origin?: string;
  readonly children: ReactNode;
  readonly style?: CSSProperties;
}) {
  const frame = useCurrentFrame();
  const pct = interpolate(frame, [0, durationFrames], [0, 155], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT_EXPO,
  });

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        clipPath: pct >= 152 ? undefined : `circle(${pct.toFixed(1)}% at ${origin})`,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/**
 * Deterministic 16x9 stippled pixel-curtain transition (inspired by ref07).
 * Mode "cover" wipes from transparent -> solid color; "cover-and-reveal" sweeps in then clears out.
 */
export function DitherPixelWipe({
  durationFrames = 20,
  mode = "cover-and-reveal",
  color = WAYFIND.accent,
  accentColor = WAYFIND.ink,
}: {
  readonly durationFrames?: number;
  readonly mode?: "cover" | "reveal" | "cover-and-reveal";
  readonly color?: string;
  readonly accentColor?: string;
}) {
  const frame = useCurrentFrame();
  const cols = 16;
  const rows = 9;
  const cells: number[] = [];
  for (let i = 0; i < cols * rows; i += 1) {
    cells.push(i);
  }
  const progress = Math.max(0, Math.min(1, frame / Math.max(1, durationFrames)));

  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        display: "grid",
        gridTemplateColumns: `repeat(${cols}, 1fr)`,
        gridTemplateRows: `repeat(${rows}, 1fr)`,
        pointerEvents: "none",
        zIndex: 55,
      }}
    >
      {cells.map((idx) => {
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        // Deterministic spatial + hash jitter for organic Swiss dither curtain
        const hash = ((c * 37 + r * 91 + c * r * 13) % 100) / 100;
        const threshold = (c / (cols - 1)) * 0.56 + hash * 0.24;
        let visible = false;
        if (mode === "cover") {
          visible = progress >= threshold * 0.92;
        } else if (mode === "reveal") {
          visible = progress < threshold * 0.92 + 0.14;
        } else {
          // Sweep in during first half, sweep out during second half
          const half = progress * 2;
          if (half <= 1) {
            visible = half >= threshold * 0.85;
          } else {
            visible = half - 1 < threshold * 0.85 + 0.08;
          }
        }
        const useAlt = (c + r * 3) % 7 === 0;
        return (
          <div
            key={idx}
            style={{
              backgroundColor: visible ? (useAlt ? accentColor : color) : "transparent",
              margin: -0.5,
            }}
          />
        );
      })}
    </div>
  );
}

/**
 * Architectural card with crisp 1px top specular hairline and animated diagonal rim-light sweep.
 */
export function SpecularCard({
  children,
  dark = true,
  accentColor = WAYFIND.accent,
  borderColor,
  backgroundColor,
  padding = "28px 34px",
  sweepDelay = 10,
  sweepDuration = 46,
  style,
}: {
  readonly children: ReactNode;
  readonly dark?: boolean;
  readonly accentColor?: string;
  readonly borderColor?: string;
  readonly backgroundColor?: string;
  readonly padding?: string;
  readonly sweepDelay?: number;
  readonly sweepDuration?: number;
  readonly style?: CSSProperties;
}) {
  const frame = useCurrentFrame();
  const sweep = interpolate(frame, [sweepDelay, sweepDelay + sweepDuration], [-40, 140], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT_QUART,
  });
  const sweepAlpha = interpolate(
    frame,
    [sweepDelay, sweepDelay + sweepDuration * 0.45, sweepDelay + sweepDuration],
    [0, dark ? 0.22 : 0.16, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );

  return (
    <div
      style={{
        position: "relative",
        backgroundColor: backgroundColor ?? (dark ? WAYFIND.ink : WAYFIND.paper3),
        border: `2.5px solid ${borderColor ?? (dark ? WAYFIND.inkRule : WAYFIND.ink)}`,
        padding,
        overflow: "hidden",
        boxShadow: dark
          ? "0 24px 56px -18px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.14)"
          : "0 20px 44px -18px rgba(10, 14, 24, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.9)",
        ...style,
      }}
    >
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          top: 0,
          left: "6%",
          right: "6%",
          height: 2,
          background: `linear-gradient(90deg, transparent 0%, ${accentColor} 50%, transparent 100%)`,
          opacity: 0.85,
          pointerEvents: "none",
        }}
      />
      {sweepAlpha > 0.005 ? (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            background: `linear-gradient(115deg, transparent ${(sweep - 18).toFixed(1)}%, ${accentColor} ${sweep.toFixed(1)}%, transparent ${(sweep + 18).toFixed(1)}%)`,
            opacity: sweepAlpha,
            pointerEvents: "none",
          }}
        />
      ) : null}
      <div style={{ position: "relative", zIndex: 1 }}>{children}</div>
    </div>
  );
}

/**
 * Shallow DOF rack-focus attenuation wrapper. Skips CSS blur filter when focused.
 */
export function RackFocusLayer({
  focused,
  progress,
  children,
  style,
}: {
  readonly focused: boolean;
  readonly progress: number;
  readonly children: ReactNode;
  readonly style?: CSSProperties;
}) {
  const clamped = Math.max(0, Math.min(1, progress));
  const opacity = focused ? 1 : interpolate(clamped, [0, 1], [1, 0.28]);
  const scale = focused
    ? interpolate(clamped, [0, 1], [1, 1.035])
    : interpolate(clamped, [0, 1], [1, 0.962]);
  const blurPx = focused ? 0 : interpolate(clamped, [0, 1], [0, 4.5]);

  return (
    <div
      style={{
        opacity,
        transform: `scale(${scale.toFixed(4)})`,
        filter: blurPx > 0.2 ? `blur(${blurPx.toFixed(2)}px)` : undefined,
        transformOrigin: "center center",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

const SCRAMBLE_CHARS = "01#X@/%$*+=<>{}[]";

/**
 * Viewfinder corner brackets with deterministic glyph-scramble decode (inspired by ref05).
 */
export function BracketScrambleText({
  words,
  startFrame = 0,
  framesPerWord = 22,
  fontSize = 54,
  color = WAYFIND.paper,
  bracketColor = WAYFIND.accent2,
}: {
  readonly words: readonly string[];
  readonly startFrame?: number;
  readonly framesPerWord?: number;
  readonly fontSize?: number;
  readonly color?: string;
  readonly bracketColor?: string;
}) {
  const frame = useCurrentFrame();
  const rel = Math.max(0, frame - startFrame);
  const idx = Math.min(words.length - 1, Math.floor(rel / framesPerWord));
  const wordFrame = rel - idx * framesPerWord;
  const target = words[idx] ?? "";
  const decodeRatio = Math.min(1, wordFrame / Math.max(6, framesPerWord * 0.62));
  const settledCount = Math.floor(decodeRatio * target.length);

  let display = "";
  for (let i = 0; i < target.length; i += 1) {
    const ch = target[i] ?? "";
    if (ch === " " || i < settledCount) {
      display += ch;
    } else {
      const pick = (Math.floor(frame * 1.7) + i * 7 + idx * 13) % SCRAMBLE_CHARS.length;
      display += SCRAMBLE_CHARS[pick] ?? "#";
    }
  }

  return (
    <div
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "18px 42px",
        fontFamily: CHIVO_MONO,
        fontSize,
        fontWeight: 800,
        letterSpacing: "0.06em",
        color,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      {/* 4 Viewfinder corner brackets */}
      <span
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: 22,
          height: 22,
          borderTop: `4px solid ${bracketColor}`,
          borderLeft: `4px solid ${bracketColor}`,
        }}
      />
      <span
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          width: 22,
          height: 22,
          borderTop: `4px solid ${bracketColor}`,
          borderRight: `4px solid ${bracketColor}`,
        }}
      />
      <span
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          width: 22,
          height: 22,
          borderBottom: `4px solid ${bracketColor}`,
          borderLeft: `4px solid ${bracketColor}`,
        }}
      />
      <span
        style={{
          position: "absolute",
          bottom: 0,
          right: 0,
          width: 22,
          height: 22,
          borderBottom: `4px solid ${bracketColor}`,
          borderRight: `4px solid ${bracketColor}`,
        }}
      />
      <span>{display}</span>
    </div>
  );
}

/**
 * Concentric geometric shockwave pulse radiating outward from an impact point (inspired by ref02).
 */
export function ConcentricShockwave({
  triggerFrame,
  duration = 32,
  color = WAYFIND.accent2,
  size = 520,
  x = "50%",
  y = "50%",
}: {
  readonly triggerFrame: number;
  readonly duration?: number;
  readonly color?: string;
  readonly size?: number;
  readonly x?: string;
  readonly y?: string;
}) {
  const frame = useCurrentFrame();
  const dt = frame - triggerFrame;
  if (dt < 0 || dt > duration) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: size,
        height: size,
        transform: "translate(-50%, -50%)",
        pointerEvents: "none",
        zIndex: 18,
      }}
    >
      {[0, 5, 10].map((lag, idx) => {
        const local = dt - lag;
        if (local < 0 || local > duration) {
          return null;
        }
        const p = local / duration;
        const sc = 0.14 + EASE_OUT_EXPO(p) * 1.15;
        const op = (1 - p) ** 1.45 * (0.85 - idx * 0.18);
        return (
          <div
            key={lag}
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: "50%",
              border: `${idx === 0 ? 5 : 2.5}px solid ${color}`,
              transform: `scale(${sc.toFixed(4)})`,
              opacity: op,
            }}
          />
        );
      })}
    </div>
  );
}

/**
 * Twin rotating glowing SVG comet-tail orbital arcs framing hero brand lockups (inspired by ref05).
 */
export function OrbitalArcs({
  size = 540,
  primaryColor = WAYFIND.accent,
  secondaryColor = WAYFIND.accent2,
  opacity = 0.85,
}: {
  readonly size?: number;
  readonly primaryColor?: string;
  readonly secondaryColor?: string;
  readonly opacity?: number;
}) {
  const frame = useCurrentFrame();
  const rot1 = (frame * 1.1) % 360;
  const rot2 = (-frame * 0.78 + 140) % 360;

  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        left: "50%",
        top: "50%",
        width: size,
        height: size,
        transform: "translate(-50%, -50%)",
        pointerEvents: "none",
        opacity,
        zIndex: 1,
      }}
    >
      <svg aria-hidden="true" viewBox="0 0 200 200" width={size} height={size}>
        <g transform={`rotate(${rot1.toFixed(2)} 100 100)`}>
          <circle
            cx={100}
            cy={100}
            r={88}
            fill="none"
            stroke={primaryColor}
            strokeWidth={2.2}
            strokeDasharray="138 420"
            strokeLinecap="round"
          />
        </g>
        <g transform={`rotate(${rot2.toFixed(2)} 100 100)`}>
          <circle
            cx={100}
            cy={100}
            r={76}
            fill="none"
            stroke={secondaryColor}
            strokeWidth={1.8}
            strokeDasharray="96 420"
            strokeLinecap="round"
            opacity={0.75}
          />
        </g>
      </svg>
    </div>
  );
}

/**
 * Per-word spring + short vertical blur reveal. Drops CSS blur once settled for speed & crispness.
 */
export function StaggerWords({
  text,
  startFrame = 0,
  staggerFrames = 4,
  style,
}: {
  readonly text: string;
  readonly startFrame?: number;
  readonly staggerFrames?: number;
  readonly style?: CSSProperties;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = text.split(" ");
  const seen = new Map<string, number>();

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        columnGap: "0.32em",
        rowGap: "0.1em",
        ...style,
      }}
    >
      {words.map((word, idx) => {
        const count = (seen.get(word) ?? 0) + 1;
        seen.set(word, count);
        const lf = frame - startFrame - idx * staggerFrames;
        const p =
          lf <= 0
            ? 0
            : spring({
                frame: lf,
                fps,
                config: { damping: 20, stiffness: 175, mass: 0.82 },
              });
        const opacity = interpolate(lf, [0, 8], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: EASE_OUT_EXPO,
        });
        const ty = interpolate(p, [0, 1], [28, 0]);
        const blur =
          lf < 10
            ? interpolate(lf, [0, 10], [7, 0], {
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              })
            : 0;

        return (
          <span
            key={`${word}-${String(count)}`}
            style={{
              display: "inline-block",
              opacity,
              transform: `translate3d(0, ${ty.toFixed(1)}px, 0)`,
              filter: blur > 0.25 ? `blur(${blur.toFixed(1)}px)` : undefined,
            }}
          >
            {word}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Expanding Wayfind story toast pill (inspired by ref09 + AEGIS-MCP MorphPill).
 * Starts as a compact accent tag, expands horizontally with specular sweep, then collapses cleanly.
 */
export function MorphToastPill({
  enterFrame,
  exitFrame,
  tag,
  text,
  accent = WAYFIND.accent2,
}: {
  readonly enterFrame: number;
  readonly exitFrame: number;
  readonly tag: string;
  readonly text: string;
  readonly accent?: string;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (frame < enterFrame || frame > exitFrame + 18) {
    return null;
  }

  const lf = frame - enterFrame;
  const tagIn = spring({
    frame: lf,
    fps,
    config: { damping: 18, stiffness: 200, mass: 0.8 },
  });
  const expand = spring({
    frame: Math.max(0, lf - 5),
    fps,
    config: { damping: 20, stiffness: 165, mass: 0.85 },
  });
  const exit = interpolate(frame, [exitFrame, exitFrame + 15], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_IN_CUBIC,
  });

  const bodyReveal = Math.max(0, Math.min(1, expand)) * (1 - exit);
  const opacity = Math.min(1, tagIn * 1.4) * (1 - exit);
  const ty = (1 - tagIn) * 22 - exit * 12;
  const sweep = interpolate(lf, [10, 48], [-35, 135], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: EASE_OUT_QUART,
  });

  return (
    <div
      style={{
        position: "absolute",
        bottom: 28,
        left: 36,
        display: "inline-flex",
        alignItems: "stretch",
        border: `2px solid ${WAYFIND.inkRule}`,
        backgroundColor: WAYFIND.ink,
        boxShadow: "0 18px 42px rgba(0, 0, 0, 0.55)",
        opacity,
        transform: `translate3d(0, ${ty.toFixed(1)}px, 0)`,
        overflow: "hidden",
        fontFamily: CHIVO_MONO,
        zIndex: 42,
      }}
    >
      <div
        style={{
          backgroundColor: accent,
          color: WAYFIND.ink,
          padding: "11px 18px",
          fontSize: 16,
          fontWeight: 800,
          display: "flex",
          alignItems: "center",
          letterSpacing: "0.03em",
          whiteSpace: "nowrap",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {tag}
      </div>
      <div
        style={{
          position: "relative",
          maxWidth: Math.round(bodyReveal * 960),
          overflow: "hidden",
          whiteSpace: "nowrap",
          display: "flex",
          alignItems: "center",
        }}
      >
        <div
          style={{
            padding: "11px 22px",
            fontSize: 20,
            fontWeight: 500,
            color: WAYFIND.paper,
            opacity: bodyReveal,
          }}
        >
          {text}
        </div>
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            background: `linear-gradient(115deg, transparent ${(sweep - 18).toFixed(1)}%, ${accent}44 ${sweep.toFixed(1)}%, transparent ${(sweep + 18).toFixed(1)}%)`,
            pointerEvents: "none",
          }}
        />
      </div>
    </div>
  );
}
