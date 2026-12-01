import { mkdtempSync, mkdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkRecordingsDir, recordingsRoots } from "./recordings-dir.js";

const home = mkdtempSync(path.join(tmpdir(), "applaud-home-"));
mkdirSync(path.join(home, ".ssh"));
const roots = [home];

describe("checkRecordingsDir", () => {
  it("accepts a normal folder under home, existing or not", () => {
    expect(checkRecordingsDir(path.join(home, "code/applaud/recordings"), roots).ok).toBe(true);
    expect(checkRecordingsDir(path.join(home, "Recordings"), roots).ok).toBe(true);
  });
  it("rejects home itself, hidden folders, and paths outside home", () => {
    expect(checkRecordingsDir(home, roots).ok).toBe(false);
    expect(checkRecordingsDir(path.join(home, ".ssh"), roots).ok).toBe(false);
    expect(checkRecordingsDir(path.join(home, ".config/applaud"), roots).ok).toBe(false);
    expect(checkRecordingsDir("/etc", roots).ok).toBe(false);
    expect(checkRecordingsDir(path.join(home, "a/../../x"), roots).ok).toBe(false);
  });
  it("follows symlinks to their real target", () => {
    symlinkSync(path.join(home, ".ssh"), path.join(home, "innocent"));
    expect(checkRecordingsDir(path.join(home, "innocent"), roots).ok).toBe(false);
  });
  it("allows extra roots, and the root itself only for extra roots", () => {
    const extra = mkdtempSync(path.join(tmpdir(), "applaud-ext-"));
    const r = recordingsRoots({ APPLAUD_RECORDINGS_ROOTS: extra }, home);
    expect(checkRecordingsDir(extra, r).ok).toBe(true);
    expect(checkRecordingsDir(path.join(extra, "rec"), r).ok).toBe(true);
    expect(recordingsRoots({ APPLAUD_CONFIG_DIR: "/data/config" }, home)).toContain("/data/recordings");
  });
});
