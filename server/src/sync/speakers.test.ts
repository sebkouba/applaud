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
});
