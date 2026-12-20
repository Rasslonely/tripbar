import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

interface TsconfigLike {
  compilerOptions?: {
    strict?: boolean;
    noUncheckedIndexedAccess?: boolean;
  };
}

interface BiomeLike {
  linter?: {
    enabled?: boolean;
    rules?: {
      recommended?: boolean;
      correctness?: Record<string, string>;
      suspicious?: Record<string, string>;
    };
  };
}

function validateTsconfigBase(config: TsconfigLike): void {
  if (config.compilerOptions?.strict !== true) {
    throw new Error("tsconfig.base.json must enable compilerOptions.strict = true");
  }
  if (config.compilerOptions?.noUncheckedIndexedAccess !== true) {
    throw new Error(
      "tsconfig.base.json must enable compilerOptions.noUncheckedIndexedAccess = true",
    );
  }
}

function validateBiomeConfig(config: BiomeLike): void {
  if (config.linter?.enabled !== true) {
    throw new Error("biome.json must set linter.enabled = true");
  }
  if (config.linter?.rules?.recommended !== true) {
    throw new Error("biome.json must enable linter.rules.recommended = true");
  }
  if (config.linter?.rules?.suspicious?.noExplicitAny !== "error") {
    throw new Error('biome.json must set linter.rules.suspicious.noExplicitAny = "error"');
  }
  if (config.linter?.rules?.correctness?.noUnusedImports !== "error") {
    throw new Error('biome.json must set linter.rules.correctness.noUnusedImports = "error"');
  }
  if (config.linter?.rules?.correctness?.noUnusedVariables !== "error") {
    throw new Error('biome.json must set linter.rules.correctness.noUnusedVariables = "error"');
  }
}

describe("Execution Unit 01-02: Tooling configs & @tripbar/shared manifest", () => {
  it("validates tsconfig.base.json enforces strict and noUncheckedIndexedAccess", () => {
    const tsconfigPath = resolve(ROOT, "tsconfig.base.json");
    expect(existsSync(tsconfigPath)).toBe(true);
    const parsed = JSON.parse(readFileSync(tsconfigPath, "utf8")) as TsconfigLike;
    expect(() => validateTsconfigBase(parsed)).not.toThrow();
  });

  it("validates biome.json enforces strict lint rules", () => {
    const biomePath = resolve(ROOT, "biome.json");
    expect(existsSync(biomePath)).toBe(true);
    const parsed = JSON.parse(readFileSync(biomePath, "utf8")) as BiomeLike;
    expect(() => validateBiomeConfig(parsed)).not.toThrow();
  });

  it("validates packages/shared/package.json exports @tripbar/shared cleanly", () => {
    const sharedPkgPath = resolve(ROOT, "packages/shared/package.json");
    expect(existsSync(sharedPkgPath)).toBe(true);
    const pkg = JSON.parse(readFileSync(sharedPkgPath, "utf8")) as {
      name?: string;
      type?: string;
      exports?: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    expect(pkg.name).toBe("@tripbar/shared");
    expect(pkg.type).toBe("module");
    expect(pkg.exports?.["."]).toBe("./src/index.ts");
    expect(pkg.exports?.["./config"]).toBe("./src/config.ts");
    expect(pkg.exports?.["./schemas"]).toBe("./src/schemas.ts");
    expect(pkg.exports?.["./normalize"]).toBe("./src/normalize.ts");
    expect(pkg.dependencies?.["@stellar/stellar-sdk"]).toBe("17.4.0");
  });

  it("adversarially rejects disabling strict or noUncheckedIndexedAccess", () => {
    expect(() =>
      validateTsconfigBase({
        compilerOptions: { strict: false, noUncheckedIndexedAccess: true },
      }),
    ).toThrow(/strict = true/);

    expect(() =>
      validateTsconfigBase({
        compilerOptions: { strict: true, noUncheckedIndexedAccess: false },
      }),
    ).toThrow(/noUncheckedIndexedAccess = true/);
  });

  it("adversarially rejects disabling noExplicitAny in biome.json", () => {
    expect(() =>
      validateBiomeConfig({
        linter: {
          enabled: true,
          rules: {
            recommended: true,
            suspicious: { noExplicitAny: "off" },
            correctness: { noUnusedImports: "error", noUnusedVariables: "error" },
          },
        },
      }),
    ).toThrow(/noExplicitAny/);
  });
});
