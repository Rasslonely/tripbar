import { loadFont } from "@remotion/google-fonts/ChivoMono";

export const { fontFamily: CHIVO_MONO } = loadFont("normal", {
  weights: ["400", "500", "800"],
  subsets: ["latin"],
});

export const WAYFIND = {
  paper: "oklch(95.5% 0.006 250)",
  paper2: "oklch(91% 0.009 250)",
  paper3: "oklch(99.5% 0.005 250)",
  ink: "oklch(16% 0.014 262)",
  ink2: "oklch(29% 0.014 262)",
  muted: "oklch(47% 0.016 260)",
  inkMuted: "oklch(78% 0.01 255)",
  rule: "oklch(80% 0.011 250)",
  inkRule: "oklch(34% 0.014 262)",
  accent: "oklch(51% 0.22 264)",
  accent2: "oklch(81% 0.16 82)",
  accentInk: "oklch(99.5% 0.003 250)",
  error: "oklch(52% 0.19 27)",
  success: "oklch(50% 0.12 150)",
} as const;

export const VIDEO_FPS = 60;
export const VIDEO_W = 1920;
export const VIDEO_H = 1080;
export const TOTAL_FRAMES = 2880; // 48.0 seconds @ 60fps
