import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

describe("Execution Unit 07-02: Web package manifest & relocated Hallmark Wayfind tokens", () => {
  it("declares Next.js, React, Tailwind v4, Phosphor icons, Three.js, GSAP, and Motion with zero lucide-react", () => {
    const pkgPath = resolve(ROOT, "apps/web/package.json");
    expect(existsSync(pkgPath)).toBe(true);
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
      name?: string;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    expect(pkg.name).toBe("web");
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(allDeps.next).toBeTruthy();
    expect(allDeps.react).toBeTruthy();
    expect(allDeps["react-dom"]).toBeTruthy();
    expect(allDeps.tailwindcss).toBeTruthy();
    expect(allDeps["@tailwindcss/postcss"]).toBeTruthy();
    expect(allDeps["@phosphor-icons/react"]).toBeTruthy();
    expect(allDeps.three).toBeTruthy();
    expect(allDeps.gsap).toBeTruthy();
    expect(allDeps["@gsap/react"]).toBeTruthy();
    expect(allDeps.motion).toBeTruthy();
    expect(allDeps["lucide-react"]).toBeUndefined();
  });

  it("relocates Wayfind tokens.css and base.css into apps/web/src/app/ alongside DESIGN.md", () => {
    const tokensPath = resolve(ROOT, "apps/web/src/app/tokens.css");
    const basePath = resolve(ROOT, "apps/web/src/app/base.css");
    const designPath = resolve(ROOT, "DESIGN.md");
    const masterPath = resolve(ROOT, "design-system/tripbar/MASTER.md");

    expect(existsSync(tokensPath)).toBe(true);
    expect(existsSync(basePath)).toBe(true);
    expect(existsSync(designPath)).toBe(true);
    expect(existsSync(masterPath)).toBe(true);

    const tokensCss = readFileSync(tokensPath, "utf8");
    const baseCss = readFileSync(basePath, "utf8");

    expect(tokensCss).toContain("--color-paper:");
    expect(tokensCss).toContain("--color-ink:");
    expect(tokensCss).toContain("--color-accent:");
    expect(tokensCss).toContain("--color-accent-2:");
    expect(tokensCss).toContain("--color-rule:");
    expect(tokensCss).toContain("@theme inline");
    expect(baseCss).toContain("overflow-x: clip");
  });

  it("adversarially rejects mixed lucide-react icon dependency or missing Tailwind @theme inline", () => {
    const tokensCss = readFileSync(resolve(ROOT, "apps/web/src/app/tokens.css"), "utf8");
    expect(tokensCss).not.toContain("#090D16");
    expect(tokensCss).not.toContain("#38BDF8");
    expect(tokensCss).toContain("Chivo Mono");
  });
});
