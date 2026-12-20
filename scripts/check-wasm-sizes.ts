import { existsSync, realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const MAX_WASM_BYTES = 65_536;

export const REQUIRED_WASMS = [
  "tripbar_oracle.wasm",
  "tripbar_chaos_feed.wasm",
  "tripbar_blend_probe.wasm",
] as const;

export interface WasmSizeEntry {
  readonly file: string;
  readonly path: string;
  readonly bytes: number | null;
  readonly passed: boolean;
  readonly reason: string;
}

export interface WasmSizeReport {
  readonly wasmDir: string;
  readonly maxBytes: number;
  readonly passed: boolean;
  readonly entries: readonly WasmSizeEntry[];
}

export function checkWasmSizes(wasmDir: string, maxBytes: number = MAX_WASM_BYTES): WasmSizeReport {
  const entries: WasmSizeEntry[] = REQUIRED_WASMS.map((file) => {
    const fullPath = resolve(wasmDir, file);
    if (!existsSync(fullPath)) {
      return {
        file,
        path: fullPath,
        bytes: null,
        passed: false,
        reason: "MISSING",
      };
    }
    const bytes = statSync(fullPath).size;
    if (bytes <= 0) {
      return {
        file,
        path: fullPath,
        bytes,
        passed: false,
        reason: "EMPTY",
      };
    }
    if (bytes >= maxBytes) {
      return {
        file,
        path: fullPath,
        bytes,
        passed: false,
        reason: `EXCEEDS_LIMIT (${String(bytes)} >= ${String(maxBytes)})`,
      };
    }
    return {
      file,
      path: fullPath,
      bytes,
      passed: true,
      reason: "OK",
    };
  });

  return {
    wasmDir,
    maxBytes,
    passed: entries.every((entry) => entry.passed),
    entries,
  };
}

function parseDirArg(argv: readonly string[]): string {
  const idx = argv.indexOf("--dir");
  if (idx !== -1) {
    const dirArg = argv[idx + 1];
    if (dirArg && dirArg.trim().length > 0) {
      return resolve(process.cwd(), dirArg);
    }
  }
  return resolve(process.cwd(), "target/wasm32v1-none/release");
}

function main(): number {
  const wasmDir = parseDirArg(process.argv.slice(2));
  const report = checkWasmSizes(wasmDir);

  console.log(`=== WASM SIZE GATE (limit < ${String(report.maxBytes)} bytes / 64 KB) ===`);
  for (const entry of report.entries) {
    const sizeText =
      entry.bytes === null
        ? "missing"
        : `${String(entry.bytes)} bytes (${(entry.bytes / 1024).toFixed(2)} KB)`;
    console.log(
      `  [${entry.passed ? "PASS" : "FAIL"}] ${entry.file}: ${sizeText} - ${entry.reason}`,
    );
  }

  return report.passed ? 0 : 1;
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;

if (isEntrypoint) {
  process.exitCode = main();
}
