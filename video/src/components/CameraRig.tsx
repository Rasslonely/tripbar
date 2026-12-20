import type { ReactNode } from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { CHIVO_MONO, WAYFIND } from "../theme";

export type CameraEase = "inOutCubic" | "outExpo" | "inOutQuart" | "outCubic";

export interface CameraKeyframe {
  readonly frame: number;
  readonly x: number; // percent translation offset (-50..50)
  readonly y: number; // percent translation offset (-50..50)
  readonly scale: number;
  readonly rotateX: number; // degrees
  readonly rotateY: number; // degrees
  readonly ease?: CameraEase;
}

const EASE_MAP: Record<CameraEase, (t: number) => number> = {
  inOutCubic: Easing.bezier(0.65, 0, 0.35, 1),
  outExpo: Easing.bezier(0.16, 1, 0.3, 1),
  inOutQuart: Easing.bezier(0.76, 0, 0.24, 1),
  outCubic: Easing.bezier(0.33, 1, 0.68, 1),
};

function sampleKeyframes(frame: number, keyframes: readonly CameraKeyframe[]) {
  if (keyframes.length === 0) {
    return { x: 0, y: 0, scale: 1, rotateX: 0, rotateY: 0 };
  }
  const first = keyframes[0];
  const last = keyframes[keyframes.length - 1];
  if (!first || !last) {
    return { x: 0, y: 0, scale: 1, rotateX: 0, rotateY: 0 };
  }
  if (frame <= first.frame) {
    return first;
  }
  if (frame >= last.frame) {
    return last;
  }

  for (let i = 0; i < keyframes.length - 1; i += 1) {
    const a = keyframes[i];
    const b = keyframes[i + 1];
    if (!a || !b) {
      continue;
    }
    if (frame >= a.frame && frame <= b.frame) {
      const easeFn = EASE_MAP[b.ease ?? "inOutCubic"];
      const t = interpolate(frame, [a.frame, b.frame], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: easeFn,
      });
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        scale: a.scale + (b.scale - a.scale) * t,
        rotateX: a.rotateX + (b.rotateX - a.rotateX) * t,
        rotateY: a.rotateY + (b.rotateY - a.rotateY) * t,
      };
    }
  }
  return last;
}

export interface CameraRigProps {
  readonly keyframes: readonly CameraKeyframe[];
  readonly stageLabel?: string;
  readonly children: ReactNode;
}

/**
 * Remocn-inspired 3D perspective camera rig that drives smooth keyframed
 * dolly, pan, zoom, and perspective tilt on live captured UI footage.
 */
export function CameraRig({ keyframes, stageLabel, children }: CameraRigProps) {
  const frame = useCurrentFrame();
  const cam = sampleKeyframes(frame, keyframes);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        backgroundColor: WAYFIND.ink,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        paddingTop: 52,
        paddingBottom: 82,
        boxSizing: "border-box",
        overflow: "hidden",
        position: "relative",
        fontFamily: CHIVO_MONO,
      }}
    >
      {/* Subtle Wayfind architectural datum grid backdrop */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: `linear-gradient(${WAYFIND.inkRule}38 1px, transparent 1px), linear-gradient(90deg, ${WAYFIND.inkRule}38 1px, transparent 1px)`,
          backgroundSize: "96px 96px",
          opacity: 0.45,
        }}
      />

      {/* 3D Perspective Viewport Frame — 1440x900 (16:10) inside dedicated cinema bezels */}
      <div
        style={{
          width: 1440,
          height: 900,
          perspective: "1800px",
          transformStyle: "preserve-3d",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          position: "relative",
        }}
      >
        <div
          style={{
            width: 1440,
            height: 900,
            border: `3px solid ${WAYFIND.inkRule}`,
            boxShadow: "0 48px 120px -24px rgba(0, 0, 0, 0.72)",
            backgroundColor: WAYFIND.paper,
            overflow: "hidden",
            transformOrigin: "center center",
            transform: `translate3d(${cam.x}%, ${cam.y}%, 0) scale(${cam.scale}) rotateX(${cam.rotateX}deg) rotateY(${cam.rotateY}deg)`,
          }}
        >
          {children}
        </div>
      </div>

      {/* Tiny Swiss stage corner mark in dedicated top bezel (zero overlap with app navbar) */}
      {stageLabel ? (
        <div
          style={{
            position: "absolute",
            top: 12,
            right: 40,
            border: `2px solid ${WAYFIND.inkRule}`,
            backgroundColor: WAYFIND.ink,
            color: WAYFIND.inkMuted,
            padding: "4px 12px",
            fontSize: 14,
            fontWeight: 500,
            letterSpacing: "0.02em",
            fontVariantNumeric: "tabular-nums",
            zIndex: 20,
          }}
        >
          {stageLabel}
        </div>
      ) : null}
    </div>
  );
}

export interface FocusCalloutProps {
  readonly enterFrame: number;
  readonly exitFrame: number;
  readonly tag: string;
  readonly label: string;
  readonly accentColor?: string;
}

export function FocusCallout({
  enterFrame,
  exitFrame,
  tag,
  label,
  accentColor = WAYFIND.accent2,
}: FocusCalloutProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (frame < enterFrame || frame > exitFrame + 20) {
    return null;
  }

  const enter = spring({
    frame: frame - enterFrame,
    fps,
    config: { damping: 18, stiffness: 160, mass: 0.85 },
  });

  const exit = interpolate(frame, [exitFrame, exitFrame + 18], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.7, 0, 0.84, 0),
  });

  const opacity = Math.min(1, enter) * (1 - exit);
  const translateY = (1 - enter) * 28 - exit * 18;

  return (
    <div
      style={{
        position: "absolute",
        bottom: 16,
        left: 40,
        display: "flex",
        alignItems: "stretch",
        border: `2px solid ${WAYFIND.inkRule}`,
        backgroundColor: WAYFIND.ink,
        boxShadow: "0 14px 32px rgba(0, 0, 0, 0.48)",
        opacity,
        transform: `translate3d(0, ${translateY.toFixed(1)}px, 0)`,
        fontFamily: CHIVO_MONO,
        zIndex: 20,
      }}
    >
      <div
        style={{
          backgroundColor: accentColor,
          color: WAYFIND.ink,
          padding: "10px 15px",
          fontSize: 15,
          fontWeight: 800,
          display: "flex",
          alignItems: "center",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {tag}
      </div>
      <div
        style={{
          padding: "10px 18px",
          fontSize: 18,
          fontWeight: 800,
          color: WAYFIND.paper,
          display: "flex",
          alignItems: "center",
        }}
      >
        {label}
      </div>
    </div>
  );
}
