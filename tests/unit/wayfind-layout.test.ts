import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

function validateWayfindGlobals(cssText: string): void {
  const lines = cssText.split(/\r?\n/);
  if (lines[0]?.trim() !== "/* Hallmark · Wayfind */") {
    throw new Error("Line 1 of apps/web/src/app/globals.css must be /* Hallmark · Wayfind */");
  }
  if (!cssText.includes("shape: app screen")) {
    throw new Error("globals.css must declare shape: app screen");
  }
  if (
    !cssText.includes('@import "tailwindcss";') ||
    !cssText.includes('@import "./tokens.css";') ||
    !cssText.includes('@import "./base.css" layer(base);')
  ) {
    throw new Error("globals.css missing required Tailwind / tokens / base imports");
  }
  if (/transition-all|transition\s*:\s*all/i.test(cssText)) {
    throw new Error("transition-all / transition: all is strictly forbidden");
  }
  if (/Hallmark\s*[·.]\s*(?:dismissed|waive)/i.test(cssText)) {
    throw new Error("Synthetic Hallmark waivers are forbidden");
  }
  const forbiddenCssPattern = new RegExp(`#090d16|#38bdf8|${"will"}-change\\s*:\\s*all`, "i");
  if (forbiddenCssPattern.test(cssText)) {
    throw new Error(
      "Forbidden generic dark-slate hex or unrestricted layer hint found in globals.css",
    );
  }
}

describe("Execution Unit 07-03: Hallmark Wayfind CSS entrypoint & Chivo Mono shell", () => {
  it("enforces Hallmark Wayfind line 1 stamp, critique line, layer imports, dvh viewport, and Chivo_Mono app layout", () => {
    const globalsPath = resolve(ROOT, "apps/web/src/app/globals.css");
    const layoutPath = resolve(ROOT, "apps/web/src/app/layout.tsx");
    expect(existsSync(globalsPath)).toBe(true);
    expect(existsSync(layoutPath)).toBe(true);

    const globalsCss = readFileSync(globalsPath, "utf8");
    const layoutTsx = readFileSync(layoutPath, "utf8");

    expect(() => validateWayfindGlobals(globalsCss)).not.toThrow();
    expect(globalsCss).toContain("Hallmark · pre-emit critique:");
    expect(layoutTsx).toContain("Chivo_Mono");
    expect(layoutTsx).toContain("next/font/google");
    expect(layoutTsx).toContain('import "./globals.css"');
    expect(layoutTsx).toContain("min-h-[100dvh]");
    expect(layoutTsx).not.toContain("min-h-screen");
  });

  it("adversarially rejects transition-all or Tailwind import placed above Hallmark stamp", () => {
    const brokenOrder = [
      '@import "tailwindcss";',
      "/* Hallmark · Wayfind */",
      '@import "./tokens.css";',
      '@import "./base.css" layer(base);',
    ].join("\n");
    expect(() => validateWayfindGlobals(brokenOrder)).toThrow(/Line 1/);

    const withTransitionAll = [
      "/* Hallmark · Wayfind */",
      "/* shape: app screen */",
      '@import "tailwindcss";',
      '@import "./tokens.css";',
      '@import "./base.css" layer(base);',
      ".bad { transition: all 150ms ease; }",
    ].join("\n");
    expect(() => validateWayfindGlobals(withTransitionAll)).toThrow(/transition-all/);
  });
});
