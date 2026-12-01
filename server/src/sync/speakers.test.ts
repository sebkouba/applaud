import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { TranscriptSegment } from "../plaud/transcript.js";
import {
  applySpeakerMapToFolder,
  applySpeakerMapToSegments,
  recordSpeakerRename,
  renameSpeakerInFolder,
} from "./speakers.js";

const temps: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "applaud-speakers-"));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

function seg(speaker: string, original: string, content = "hello"): TranscriptSegment {
  return {
    start_time: 0,
    end_time: 1000,
    content,
    speaker,
    original_speaker: original,
  };
}

describe("recordSpeakerRename", () => {
  it("maps an original Plaud label to a new name", () => {
    expect(recordSpeakerRename({}, "Speaker 1", "Ada")).toEqual({ "Speaker 1": "Ada" });
  });

  it("chains a second rename back to the original label", () => {
    const once = recordSpeakerRename({}, "Speaker 1", "Ada");
    expect(recordSpeakerRename(once, "Ada", "Ada Lovelace")).toEqual({ "Speaker 1": "Ada Lovelace" });
  });

  it("drops the entry when renamed back to the original", () => {
    const once = recordSpeakerRename({}, "Speaker 1", "Ada");
    expect(recordSpeakerRename(once, "Ada", "Speaker 1")).toEqual({});
  });
});

describe("applySpeakerMapToSegments", () => {
  it("renames by original_speaker so a Plaud resync can be remapped", () => {
    const mapped = applySpeakerMapToSegments(
      [seg("Speaker 1", "Speaker 1"), seg("Speaker 2", "Speaker 2")],
      { "Speaker 1": "Ada" },
    );
    expect(mapped.map((s) => s.speaker)).toEqual(["Ada", "Speaker 2"]);
    expect(mapped[0]?.original_speaker).toBe("Speaker 1");
  });
});

describe("applySpeakerMapToFolder", () => {
  it("rewrites transcript.json and transcript.txt, and survives a Plaud-shaped overwrite", () => {
    const dir = tempDir();
    const plaud = {
      status: 0,
      data_result: [seg("Speaker 1", "Speaker 1", "Hello there.")],
    };
    writeFileSync(path.join(dir, "transcript.json"), JSON.stringify(plaud, null, 2));
    writeFileSync(path.join(dir, "transcript.txt"), "[00:00] Speaker 1: Hello there.");

    const first = renameSpeakerInFolder(dir, "Speaker 1", "Ada");
    expect(first.map).toEqual({ "Speaker 1": "Ada" });
    expect(first.transcriptText).toContain("Ada:");
    expect(first.transcriptText).not.toContain("Speaker 1:");

    const saved = JSON.parse(readFileSync(path.join(dir, "transcript.json"), "utf8")) as typeof plaud;
    expect(saved.data_result[0]?.speaker).toBe("Ada");
    expect(saved.data_result[0]?.original_speaker).toBe("Speaker 1");

    // Simulate a poller resync writing Plaud's original labels back.
    writeFileSync(path.join(dir, "transcript.json"), JSON.stringify(plaud, null, 2));
    writeFileSync(path.join(dir, "transcript.txt"), "[00:00] Speaker 1: Hello there.");
    const restored = applySpeakerMapToFolder(dir);
    expect(restored).toContain("Ada:");
    const again = JSON.parse(readFileSync(path.join(dir, "transcript.json"), "utf8")) as typeof plaud;
    expect(again.data_result[0]?.speaker).toBe("Ada");
  });

  it("restores the original label when the speaker is renamed back", () => {
    const dir = tempDir();
    const plaud = {
      status: 0,
      data_result: [seg("Speaker 1", "Speaker 1", "Hello there.")],
    };
    writeFileSync(path.join(dir, "transcript.json"), JSON.stringify(plaud, null, 2));
    writeFileSync(path.join(dir, "transcript.txt"), "[00:00] Speaker 1: Hello there.");

    renameSpeakerInFolder(dir, "Speaker 1", "Ada");
    const reverted = renameSpeakerInFolder(dir, "Ada", "Speaker 1");
    expect(reverted.map).toEqual({});
    expect(reverted.transcriptText).toContain("Speaker 1:");
    expect(reverted.transcriptText).not.toContain("Ada:");
    const saved = JSON.parse(readFileSync(path.join(dir, "transcript.json"), "utf8")) as typeof plaud;
    expect(saved.data_result[0]?.speaker).toBe("Speaker 1");
    expect(saved.data_result[0]?.original_speaker).toBe("Speaker 1");
  });

  it("does not rewrite a Plaud-provided display name when another speaker is renamed", () => {
    const dir = tempDir();
    const plaud = {
      status: 0,
      data_result: [
        seg("Sebastian", "Sprecher 1", "One."),
        seg("Sprecher 2", "Sprecher 2", "Two."),
        seg("Sprecher 3", "Sprecher 3", "Three."),
      ],
    };
    writeFileSync(path.join(dir, "transcript.json"), JSON.stringify(plaud, null, 2));
    writeFileSync(
      path.join(dir, "transcript.txt"),
      "[00:00] Sebastian: One.\n\n[00:00] Sprecher 2: Two.\n\n[00:00] Sprecher 3: Three.",
    );

    const renamed = renameSpeakerInFolder(dir, "Sprecher 2", "Patrick");
    expect(renamed.map).toEqual({ "Sprecher 2": "Patrick" });
    const after = JSON.parse(readFileSync(path.join(dir, "transcript.json"), "utf8")) as typeof plaud;
    expect(after.data_result.map((s) => s.speaker)).toEqual(["Sebastian", "Patrick", "Sprecher 3"]);
    expect(after.data_result.map((s) => s.original_speaker)).toEqual(["Sprecher 1", "Sprecher 2", "Sprecher 3"]);
    expect(renamed.transcriptText).toContain("Sebastian:");
    expect(renamed.transcriptText).toContain("Patrick:");
    expect(renamed.transcriptText).not.toContain("Sprecher 1:");
    expect(renamed.transcriptText).not.toContain("Sprecher 2:");

    // A Plaud resync that still includes the embedding name must keep it.
    writeFileSync(path.join(dir, "transcript.json"), JSON.stringify(plaud, null, 2));
    writeFileSync(
      path.join(dir, "transcript.txt"),
      "[00:00] Sebastian: One.\n\n[00:00] Sprecher 2: Two.\n\n[00:00] Sprecher 3: Three.",
    );
    const resynced = applySpeakerMapToFolder(dir);
    const again = JSON.parse(readFileSync(path.join(dir, "transcript.json"), "utf8")) as typeof plaud;
    expect(again.data_result.map((s) => s.speaker)).toEqual(["Sebastian", "Patrick", "Sprecher 3"]);
    expect(resynced).toContain("Sebastian:");
    expect(resynced).toContain("Patrick:");
    expect(resynced).not.toContain("Sprecher 1:");

    const reverted = renameSpeakerInFolder(dir, "Patrick", "Sprecher 2");
    expect(reverted.map).toEqual({});
    const back = JSON.parse(readFileSync(path.join(dir, "transcript.json"), "utf8")) as typeof plaud;
    expect(back.data_result.map((s) => s.speaker)).toEqual(["Sebastian", "Sprecher 2", "Sprecher 3"]);
    expect(reverted.transcriptText).toContain("Sebastian:");
    expect(reverted.transcriptText).toContain("Sprecher 2:");
    expect(reverted.transcriptText).not.toContain("Patrick:");
    expect(reverted.transcriptText).not.toContain("Sprecher 1:");
  });
});

describe("speaker name hygiene and file writes", () => {
  it("collapses newlines and caps names at 80 characters", async () => {
    const { sanitizeSpeakerName } = await import("./speakers.js");
    expect(sanitizeSpeakerName("  Pat\nrick \r\n ")).toBe("Pat rick");
    expect(sanitizeSpeakerName("x".repeat(200))).toHaveLength(80);
  });

  it("writes speakers.json with 0600 and leaves no temp files", async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const p = await import("node:path");
    const { saveSpeakerMap, speakersFilePath } = await import("./speakers.js");
    const dir = fs.mkdtempSync(p.join(os.tmpdir(), "applaud-spk-"));
    saveSpeakerMap(dir, { "Speaker 1": "Ada" });
    expect(fs.statSync(speakersFilePath(dir)).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(dir)).toEqual(["speakers.json"]);
  });
});
