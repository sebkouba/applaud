export interface TranscriptCopyBlock {
  timestamp: string;
  speaker: string;
  text: string;
}

export interface TranscriptCopyOptions {
  speakers: boolean;
  timestamps: boolean;
}

export const TRANSCRIPT_COPY_STORAGE_KEY = "applaud.transcriptCopy";

export const DEFAULT_TRANSCRIPT_COPY_OPTIONS: TranscriptCopyOptions = {
  speakers: true,
  timestamps: true,
};

export function parseTranscriptCopyOptions(raw: unknown): TranscriptCopyOptions {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_TRANSCRIPT_COPY_OPTIONS };
  const rec = raw as Record<string, unknown>;
  return {
    speakers: rec.speakers !== false,
    timestamps: rec.timestamps !== false,
  };
}

/**
 * Format transcript segments as markdown.
 *
 * - both off: a continuous block of the spoken text
 * - timestamps only: `[00:01] text`
 * - speakers only: `**Speaker:** text`
 * - both on: `[00:01] **Speaker:** text`
 */
export function formatTranscriptMarkdown(
  blocks: TranscriptCopyBlock[],
  opts: TranscriptCopyOptions,
): string {
  if (blocks.length === 0) return "";
  if (!opts.speakers && !opts.timestamps) {
    return blocks
      .map((b) => b.text.trim())
      .filter((t) => t.length > 0)
      .join("\n\n");
  }
  return blocks
    .map((b) => {
      const text = b.text.trim();
      const parts: string[] = [];
      if (opts.timestamps && b.timestamp) parts.push(`[${b.timestamp}]`);
      if (opts.speakers && b.speaker) parts.push(`**${b.speaker}:**`);
      const prefix = parts.join(" ");
      return prefix ? `${prefix} ${text}` : text;
    })
    .join("\n\n");
}
