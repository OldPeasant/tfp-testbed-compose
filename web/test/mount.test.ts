import { afterEach, describe, expect, it, vi } from "vitest";

describe("web entry point mount", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("writes the title into #app when the page has it", async () => {
    // No DOM in node: a minimal stand-in for document and the #app element.
    const root = { textContent: "" };
    const querySelector = vi.fn(() => root);
    vi.stubGlobal("document", { querySelector });
    vi.resetModules();
    await import("../src/main.js");
    expect(querySelector).toHaveBeenCalledWith("#app");
    expect(root.textContent).toBe("Short links");
  });
});
