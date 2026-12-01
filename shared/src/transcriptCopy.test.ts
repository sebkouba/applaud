import { describe, expect, it } from "vitest";
import {
  DEFAULT_TRANSCRIPT_COPY_OPTIONS,
  formatTranscriptMarkdown,
  parseTranscriptCopyOptions,
} from "./transcriptCopy.js";

const blocks = [
  { timestamp: "00:01", speaker: "Ada", text: "Hello there." },
  { timestamp: "00:05", speaker: "Seb", text: "Hi — shall we start?" },
];

describe("formatTranscriptMarkdown", () => {
  it("copies a continuous block when both toggles are off", () => {
    expect(formatTranscriptMarkdown(blocks, { speakers: false, timestamps: false })).toBe(
      "Hello there.\n\nHi — shall we start?",
    );
  });

  it("includes speaker labels only", () => {
    expect(formatTranscriptMarkdown(blocks, { speakers: true, timestamps: false })).toBe(
      "**Ada:** Hello there.\n\n**Seb:** Hi — shall we start?",
    );
  });

  it("includes timestamps only", () => {
    expect(formatTranscriptMarkdown(blocks, { speakers: false, timestamps: true })).toBe(
      "[00:01] Hello there.\n\n[00:05] Hi — shall we start?",
    );
  });

  it("includes speakers and timestamps", () => {
    expect(formatTranscriptMarkdown(blocks, { speakers: true, timestamps: true })).toBe(
      "[00:01] **Ada:** Hello there.\n\n[00:05] **Seb:** Hi — shall we start?",
    );
  });

  it("returns an empty string for no blocks", () => {
    expect(formatTranscriptMarkdown([], DEFAULT_TRANSCRIPT_COPY_OPTIONS)).toBe("");
  });
});

describe("parseTranscriptCopyOptions", () => {
  it("defaults both toggles on", () => {
    expect(parseTranscriptCopyOptions(null)).toEqual({ speakers: true, timestamps: true });
  });

  it("respects explicit false values", () => {
    expect(parseTranscriptCopyOptions({ speakers: false, timestamps: false })).toEqual({
      speakers: false,
      timestamps: false,
    });
  });
});
