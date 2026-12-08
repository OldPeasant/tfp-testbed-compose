import { describe, expect, it, vi } from "vitest";

describe("web entry point", () => {
  it("exports the app title", async () => {
    // main.ts touches `document` at import time; give it a minimal stand-in (no DOM in node).
    vi.stubGlobal("document", { querySelector: () => null });
    const { title } = await import("../src/main.js");
    expect(title()).toBe("Short links");
    vi.unstubAllGlobals();
  });
});
