import { describe, expect, it } from "vitest";
import { isServablePath } from "./media.js";

describe("isServablePath", () => {
  it("serves only known files directly inside a recording folder", () => {
    expect(isServablePath("2026-11-30_Call__abc/audio.ogg")).toBe(true);
    expect(isServablePath("2026-11-30_Call__abc/summary.md")).toBe(true);
    expect(isServablePath("2026-11-30_Call__abc/speakers.json")).toBe(false);
    expect(isServablePath(".ssh/id_ed25519")).toBe(false);
    expect(isServablePath("a/b/audio.ogg")).toBe(false);
    expect(isServablePath("../x/audio.ogg")).toBe(false);
    expect(isServablePath("audio.ogg")).toBe(false);
  });
});
