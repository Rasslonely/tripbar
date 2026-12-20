import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const VIDEO_ROOT = resolve(import.meta.dirname, "..");
const CAPTURES_DIR = resolve(VIDEO_ROOT, "public/captures");
const TMP_ROOT = resolve(VIDEO_ROOT, "out/_tmp_frames");
const TARGET_URL = process.env.TRIPBAR_DEMO_URL ?? "http://localhost:3005";

const REMOTION_FFMPEG = resolve(
  VIDEO_ROOT,
  "node_modules/.pnpm/@remotion+compositor-win32-x64-msvc@4.0.550/node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe",
);
const FFMPEG_BIN = existsSync(REMOTION_FFMPEG)
  ? REMOTION_FFMPEG
  : existsSync("C:\\Users\\PC\\.raea\\bin\\ffmpeg.exe")
    ? "C:\\Users\\PC\\.raea\\bin\\ffmpeg.exe"
    : "ffmpeg";

const BROWSER_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
];

function findBrowserExecutable() {
  for (const candidate of BROWSER_CANDIDATES) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error("No local Chrome or Edge executable found for CDP capture.");
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

class CdpClipRecorder {
  constructor(cdp, clipName) {
    this.cdp = cdp;
    this.clipName = clipName;
    this.dir = resolve(TMP_ROOT, clipName);
    this.frames = [];
    this.recording = false;
    this.counter = 0;
    this.onFrame = this.handleFrame.bind(this);
  }

  async handleFrame(event) {
    if (!this.recording) {
      return;
    }
    const idx = this.counter;
    this.counter += 1;
    const filename = `frame-${String(idx).padStart(5, "0")}.jpg`;
    const filePath = resolve(this.dir, filename);
    writeFileSync(filePath, Buffer.from(event.data, "base64"));
    this.frames.push({ filename, timestamp: event.metadata.timestamp ?? Date.now() / 1000 });
    await this.cdp.send("Page.screencastFrameAck", { sessionId: event.sessionId });
  }

  async start() {
    rmSync(this.dir, { recursive: true, force: true });
    mkdirSync(this.dir, { recursive: true });
    this.frames = [];
    this.counter = 0;
    this.recording = true;
    this.cdp.on("Page.screencastFrame", this.onFrame);
    await this.cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 94,
      maxWidth: 1600,
      maxHeight: 1000,
      everyNthFrame: 1,
    });
  }

  async stopAndEncode(minTrailingHoldSecs = 0.4) {
    this.recording = false;
    await this.cdp.send("Page.stopScreencast");
    this.cdp.off("Page.screencastFrame", this.onFrame);

    if (this.frames.length < 2) {
      throw new Error(`Clip ${this.clipName} captured only ${String(this.frames.length)} frame(s)`);
    }

    const lines = [];
    for (let i = 0; i < this.frames.length; i += 1) {
      const curr = this.frames[i];
      const next = this.frames[i + 1];
      const duration = next
        ? Math.max(0.016, Math.min(2.5, next.timestamp - curr.timestamp))
        : minTrailingHoldSecs;
      lines.push(`file '${curr.filename}'`);
      lines.push(`duration ${duration.toFixed(4)}`);
    }
    const last = this.frames[this.frames.length - 1];
    lines.push(`file '${last.filename}'`);

    const listPath = resolve(this.dir, "concat.txt");
    writeFileSync(listPath, lines.join("\n"), "utf8");

    mkdirSync(CAPTURES_DIR, { recursive: true });
    const outPath = resolve(CAPTURES_DIR, `${this.clipName}.mp4`);
    const res = spawnSync(
      FFMPEG_BIN,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        listPath,
        "-vf",
        "scale=1600:1000:flags=lanczos",
        "-r",
        "60",
        "-vsync",
        "cfr",
        "-c:v",
        "libx264",
        "-crf",
        "13",
        "-preset",
        "medium",
        "-pix_fmt",
        "yuv420p",
        "-an",
        outPath,
      ],
      { cwd: this.dir, stdio: "inherit" },
    );

    if (res.status !== 0) {
      throw new Error(`ffmpeg encode failed for ${this.clipName} (exit ${String(res.status)})`);
    }

    const totalSec =
      this.frames[this.frames.length - 1].timestamp -
      this.frames[0].timestamp +
      minTrailingHoldSecs;
    console.log(
      `Captured ${this.clipName}.mp4 (${String(this.frames.length)} raw paint frames, ~${totalSec.toFixed(2)}s -> 60fps CFR)`,
    );
    return outPath;
  }
}

async function installCursorOverlay(page) {
  await page.addInitScript(() => {
    const mount = () => {
      if (document.getElementById("tripbar-demo-cursor")) {
        return;
      }
      const style = document.createElement("style");
      style.textContent = `
        #tripbar-demo-cursor {
          position: fixed;
          top: 0;
          left: 0;
          width: 24px;
          height: 24px;
          pointer-events: none;
          z-index: 2147483647;
          transform: translate3d(720px, 450px, 0);
          will-change: transform;
        }
        #tripbar-demo-cursor svg {
          width: 24px;
          height: 24px;
          display: block;
          filter: drop-shadow(0 2px 4px rgba(15, 23, 42, 0.35));
        }
        .tripbar-demo-ripple {
          position: fixed;
          width: 38px;
          height: 38px;
          border: 2.5px solid oklch(51% 0.22 264);
          background: oklch(51% 0.22 264 / 0.16);
          pointer-events: none;
          z-index: 2147483646;
          transform: translate(-50%, -50%) scale(0.3);
          opacity: 1;
          animation: tripbarRipple 420ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        @keyframes tripbarRipple {
          to {
            transform: translate(-50%, -50%) scale(1.6);
            opacity: 0;
          }
        }
      `;
      document.head.appendChild(style);
      const cur = document.createElement("div");
      cur.id = "tripbar-demo-cursor";
      cur.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none"><path d="M4 2L20 12L12.5 13.8L9 21L4 2Z" fill="#0F172A" stroke="#FFFFFF" stroke-width="1.8" stroke-linejoin="round"/></svg>';
      document.body.appendChild(cur);
    };

    window.__demoSetCursor = (x, y) => {
      mount();
      const cur = document.getElementById("tripbar-demo-cursor");
      if (cur) {
        cur.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      }
    };

    window.__demoRipple = (x, y) => {
      mount();
      const r = document.createElement("div");
      r.className = "tripbar-demo-ripple";
      r.style.left = `${x.toFixed(1)}px`;
      r.style.top = `${y.toFixed(1)}px`;
      document.body.appendChild(r);
      setTimeout(() => r.remove(), 460);
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mount);
    } else {
      mount();
    }
  });
}

let lastCursor = { x: 720, y: 420 };

async function moveCursorTo(page, targetX, targetY, durationMs = 520) {
  const startX = lastCursor.x;
  const startY = lastCursor.y;
  const steps = Math.max(8, Math.round(durationMs / 24));
  for (let i = 1; i <= steps; i += 1) {
    const t = easeInOutCubic(i / steps);
    const x = startX + (targetX - startX) * t;
    const y = startY + (targetY - startY) * t;
    await page.mouse.move(x, y);
    await page.evaluate(
      ([cx, cy]) => {
        if (typeof window.__demoSetCursor === "function") {
          window.__demoSetCursor(cx, cy);
        }
      },
      [x, y],
    );
    await sleep(24);
  }
  lastCursor = { x: targetX, y: targetY };
}

async function moveAndClickLocator(page, locator, durationMs = 520) {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error("Could not find bounding box for target locator");
  }
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await moveCursorTo(page, cx, cy, durationMs);
  await page.evaluate(
    ([x, y]) => {
      if (typeof window.__demoRipple === "function") {
        window.__demoRipple(x, y);
      }
    },
    [cx, cy],
  );
  await locator.click();
}

async function smoothSetSlider(page, locator, fromVal, toVal, durationMs = 950) {
  const box = await locator.boundingBox();
  if (box) {
    await moveCursorTo(page, box.x + box.width * 0.5, box.y + box.height / 2, 360);
  }
  const steps = 20;
  for (let i = 1; i <= steps; i += 1) {
    const t = easeInOutCubic(i / steps);
    const v = Math.round(fromVal + (toVal - fromVal) * t);
    await locator.fill(String(v));
    if (box) {
      const x = box.x + box.width * ((v - 1) / 99);
      await page.evaluate(
        ([cx, cy]) => {
          if (typeof window.__demoSetCursor === "function") {
            window.__demoSetCursor(cx, cy);
          }
        },
        [x, box.y + box.height / 2],
      );
    }
    await sleep(durationMs / steps);
  }
}

async function main() {
  const executablePath = findBrowserExecutable();
  console.log(`Launching ${executablePath} against ${TARGET_URL}`);

  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      "--disable-dev-shm-usage",
    ],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const page = await context.newPage();
    await installCursorOverlay(page);
    const cdp = await context.newCDPSession(page);

    await page.goto(TARGET_URL, { waitUntil: "networkidle", timeout: 45_000 });
    await page.waitForSelector("h1", { timeout: 15_000 });
    await sleep(1000);

    // === CLIP 1: Risk Monitor (hero $59, Spread bps toggle, EURC Inspect, USTRY drilldown) ===
    const clip1 = new CdpClipRecorder(cdp, "clip-01-monitor");
    await clip1.start();
    await moveCursorTo(page, 310, 220, 600);
    await sleep(1400);

    await moveAndClickLocator(page, page.getByRole("button", { name: /^Spread bps$/i }), 560);
    await sleep(1400);

    await moveAndClickLocator(page, page.getByRole("button", { name: /^SDEX 2% depth$/i }), 500);
    await sleep(1100);

    await moveAndClickLocator(page, page.getByRole("button", { name: /Inspect EURC/i }), 560);
    await sleep(1500);

    await page.keyboard.press("Escape");
    await sleep(600);

    await moveCursorTo(page, 940, 210, 520);
    await sleep(800);
    await clip1.stopAndEncode(0.5);

    // === CLIP 2: Policy Lab (100x -> 1x ARMED -> 100x TRIPPED -> ClampToLastSafeTWAP -> Copy) ===
    await page.getByRole("button", { name: /USTRY/i }).first().click();
    await sleep(750);

    const clip2 = new CdpClipRecorder(cdp, "clip-02-policy");
    await clip2.start();
    await sleep(900);

    const shockSlider = page.getByLabel(/Simulated spot shock/i);
    await smoothSetSlider(page, shockSlider, 100, 1, 900);
    await sleep(1300);

    await smoothSetSlider(page, shockSlider, 1, 100, 900);
    await sleep(1500);

    await moveAndClickLocator(
      page,
      page.getByRole("button", { name: /ClampToLastSafeTWAP/i }),
      520,
    );
    await sleep(1500);

    await moveAndClickLocator(page, page.getByRole("button", { name: /HaltReturnNone/i }), 420);
    await sleep(900);

    await moveAndClickLocator(page, page.getByRole("button", { name: /Copy snippet/i }), 460);
    await sleep(1100);
    await clip2.stopAndEncode(0.6);

    // === CLIP 3: Attack Proof 3D Switchgear Anatomy (orbit + tabs + Preview trip + Pause) ===
    await page.getByRole("tab", { name: /3\. Attack Proof/i }).click();
    await page.waitForSelector("canvas", { timeout: 15_000 });
    await sleep(1800);

    const clip3 = new CdpClipRecorder(cdp, "clip-03-attack-3d");
    await clip3.start();
    await sleep(1100);

    // Orbit drag on 3D canvas
    const canvasBox = await page.locator("canvas").first().boundingBox();
    if (canvasBox) {
      const startX = canvasBox.x + canvasBox.width * 0.42;
      const startY = canvasBox.y + canvasBox.height * 0.55;
      await moveCursorTo(page, startX, startY, 450);
      await page.mouse.down();
      for (let i = 1; i <= 16; i += 1) {
        const t = easeInOutCubic(i / 16);
        const x = startX + t * 88;
        const y = startY - t * 28;
        await page.mouse.move(x, y);
        await page.evaluate(
          ([cx, cy]) => {
            if (typeof window.__demoSetCursor === "function") {
              window.__demoSetCursor(cx, cy);
            }
          },
          [x, y],
        );
        await sleep(32);
      }
      await page.mouse.up();
      lastCursor = { x: startX + 88, y: startY - 28 };
      await sleep(500);
    }

    await moveAndClickLocator(page, page.getByRole("button", { name: /1\. Feeds/i }), 440);
    await sleep(850);
    await moveAndClickLocator(page, page.getByRole("button", { name: /3\. Breaker/i }), 440);
    await sleep(850);

    await moveAndClickLocator(page, page.getByRole("button", { name: /Preview trip/i }), 460);
    await sleep(2200);

    await moveAndClickLocator(page, page.getByRole("button", { name: /Pause/i }), 420);
    await sleep(800);

    await moveAndClickLocator(page, page.getByRole("button", { name: /Resume/i }), 380);
    await sleep(900);
    await clip3.stopAndEncode(0.6);

    // === CLIP 4: Replay Sandbox & Expandable Proof Ledger ===
    const clip4 = new CdpClipRecorder(cdp, "clip-04-proof-ledger");
    await clip4.start();
    await page.evaluate(() => window.scrollTo({ top: 320, behavior: "smooth" }));
    await sleep(900);

    const expandBtn = page.getByRole("button", { name: /Show all \d+ txs/i });
    if ((await expandBtn.count()) > 0) {
      await moveAndClickLocator(page, expandBtn, 480);
      await sleep(900);
    }
    await page.evaluate(() => window.scrollTo({ top: 640, behavior: "smooth" }));
    await sleep(1600);
    await clip4.stopAndEncode(0.8);

    console.log("All 4 live Tripbar clips captured cleanly.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
