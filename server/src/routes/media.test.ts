import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { isServablePath, resolveSafe } from "./media.js";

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

describe("resolveSafe", () => {
  it("treats the already-decoded path literally (no second decode)", () => {
    const base = mkdtempSync(path.join(tmpdir(), "applaud-media-"));
    mkdirSync(path.join(base, "2026-11-30_50%_done__abc"));
    writeFileSync(path.join(base, "2026-11-30_50%_done__abc", "summary.md"), "x");
    expect(resolveSafe(base, "2026-11-30_50%_done__abc/summary.md")).toMatch(/summary\.md$/);
    expect(resolveSafe(base, "bad%zz/summary.md")).toBeTruthy();
    expect(resolveSafe(base, "x%2f..%2f..%2fetc/summary.md")).toBe(path.join(base, "x%2f..%2f..%2fetc", "summary.md"));
    expect(resolveSafe(base, "../etc/summary.md")).toBeNull();
  });
});
