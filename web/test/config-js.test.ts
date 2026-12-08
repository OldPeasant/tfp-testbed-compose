// The web container's start script that writes /config.js from API_BASE_URL.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";

const script = join(import.meta.dirname, "..", "docker", "40-config-js.sh");
const dirs: string[] = [];

function run(apiBaseUrl: string | undefined): { file: string; status: number | null } {
  const dir = mkdtempSync(join(tmpdir(), "config-js-"));
  dirs.push(dir);
  const file = join(dir, "config.js");
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, CONFIG_JS: file };
  if (apiBaseUrl !== undefined) env.API_BASE_URL = apiBaseUrl;
  const result = spawnSync("sh", [script], { env, encoding: "utf8" });
  return { file, status: result.status };
}

/** Evaluates the written file like the browser would and returns what it put on `window`. */
function evaluate(file: string): unknown {
  const window: Record<string, unknown> = {};
  runInNewContext(readFileSync(file, "utf8"), { window });
  return window.__APP_CONFIG__;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("40-config-js.sh", () => {
  it("is valid sh", () => {
    expect(() => execFileSync("sh", ["-n", script])).not.toThrow();
  });

  it("writes API_BASE_URL into window.__APP_CONFIG__", () => {
    const { file, status } = run("http://localhost:8181");
    expect(status).toBe(0);
    expect(evaluate(file)).toEqual({ API_BASE_URL: "http://localhost:8181" });
  });

  it("escapes quotes, backslashes and markup", () => {
    const tricky = 'http://x.test/"a\\b</script><script>alert(1)';
    const { file, status } = run(tricky);
    expect(status).toBe(0);
    expect(readFileSync(file, "utf8")).not.toContain("</script>");
    expect(evaluate(file)).toEqual({ API_BASE_URL: tricky });
  });

  it("writes an empty value when unset, so the app says it is not configured", () => {
    const { file, status } = run(undefined);
    expect(status).toBe(0);
    expect(evaluate(file)).toEqual({ API_BASE_URL: "" });
  });

  it("refuses a value with a line break", () => {
    expect(run("http://a\nhttp://b").status).toBe(1);
  });
});
