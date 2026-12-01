import { existsSync, readFileSync } from "node:fs";
import { writeFileAtomic } from "../fs-atomic.js";
import path from "node:path";
import { flattenTranscript, type TranscriptSegment } from "../plaud/transcript.js";

export const SPEAKERS_FILE = "speakers.json";

export interface SpeakerMapFile {
  version: 1;
  /** Maps a Plaud-original speaker label to the local display name. */
  renames: Record<string, string>;
}

export const MAX_SPEAKER_NAME_LENGTH = 80;

/** Collapse line breaks and runs of whitespace, then cap the length. */
export function sanitizeSpeakerName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_SPEAKER_NAME_LENGTH).trim();
}

export function speakersFilePath(folder: string): string {
  return path.join(folder, SPEAKERS_FILE);
}

export function loadSpeakerMap(folder: string): Record<string, string> {
  const p = speakersFilePath(folder);
  if (!existsSync(p)) return {};
  try {
    const raw = JSON.parse(readFileSync(p, "utf8")) as Partial<SpeakerMapFile> & Record<string, string>;
    if (raw && typeof raw === "object" && raw.renames && typeof raw.renames === "object") {
      return { ...raw.renames };
    }
    // Tolerate a bare { "Speaker 1": "Ada" } map.
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k === "version" || k === "renames") continue;
      if (typeof v === "string" && v.length > 0) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveSpeakerMap(folder: string, renames: Record<string, string>): void {
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(renames)) {
    const from = k.trim();
    const to = v.trim();
    if (!from || !to || from === to) continue;
    cleaned[from] = to;
  }
  const payload: SpeakerMapFile = { version: 1, renames: cleaned };
  writeFileAtomic(speakersFilePath(folder), JSON.stringify(payload, null, 2), 0o600);
}

/** Resolve a displayed or mapped name back to the Plaud original_speaker key. */
export function resolveSpeakerKey(
  existing: Record<string, string>,
  from: string,
  segments?: TranscriptSegment[],
): string {
  const src = from.trim();
  if (!src) return src;
  if (existing[src]) return src;
  for (const [original, current] of Object.entries(existing)) {
    if (current === src) return original;
  }
  if (segments) {
    const hit = segments.find(
      (s) => s.speaker === src || (s.original_speaker || "").trim() === src,
    );
    if (hit) return (hit.original_speaker || hit.speaker || src).trim();
  }
  return src;
}

/** Record a rename, chaining through previous local names back to the Plaud original. */
export function recordSpeakerRename(
  existing: Record<string, string>,
  from: string,
  to: string,
  originalKey?: string,
): Record<string, string> {
  const src = from.trim();
  const dest = to.trim();
  const key = (originalKey || src).trim();
  const next = { ...existing };
  if (!src || !dest) return next;

  let found = false;
  for (const [original, current] of Object.entries(next)) {
    if (original === src || original === key || current === src) {
      if (dest === original) {
        delete next[original];
      } else {
        next[original] = dest;
      }
      found = true;
    }
  }
  if (!found && dest !== key && src !== dest) {
    next[key] = dest;
  }
  return next;
}

export function lookupMappedSpeaker(
  map: Record<string, string>,
  speaker: string,
  originalSpeaker?: string,
): string {
  const current = speaker.trim();
  const original = (originalSpeaker || speaker).trim();
  if (original && map[original]) return map[original];
  if (current && map[current]) return map[current];
  // Unmapped speakers keep their current display name (what Plaud showed,
  // or a prior rename). Never fall back to original_speaker — that would
  // rewrite a Plaud-provided name like "Sebastian" to "Sprecher 1" when
  // some other speaker is renamed.
  return current || original;
}

/** Apply an explicit from→to rename after the map, so a revert still sticks. */
export function applyExplicitRename(
  segments: TranscriptSegment[],
  from: string,
  to: string,
): TranscriptSegment[] {
  const src = from.trim();
  const dest = to.trim();
  if (!src || !dest || src === dest) return segments;
  return segments.map((s) => (s.speaker === src ? { ...s, speaker: dest } : s));
}

export function applySpeakerMapToSegments(
  segments: TranscriptSegment[],
  map: Record<string, string>,
): TranscriptSegment[] {
  return segments.map((s) => {
    const mapped = lookupMappedSpeaker(map, s.speaker, s.original_speaker);
    return mapped === s.speaker ? s : { ...s, speaker: mapped };
  });
}

export function extractSegments(data: unknown): TranscriptSegment[] | null {
  if (Array.isArray(data)) return data as TranscriptSegment[];
  if (data && typeof data === "object") {
    const rec = data as Record<string, unknown>;
    if (Array.isArray(rec.data_result)) return rec.data_result as TranscriptSegment[];
    if (Array.isArray(rec.segments)) return rec.segments as TranscriptSegment[];
  }
  return null;
}

export function replaceSegments(data: unknown, segments: TranscriptSegment[]): unknown {
  if (Array.isArray(data)) return segments;
  if (data && typeof data === "object") {
    const rec = data as Record<string, unknown>;
    if (Array.isArray(rec.data_result)) return { ...rec, data_result: segments };
    if (Array.isArray(rec.segments)) return { ...rec, segments };
    return { ...rec, data_result: segments };
  }
  return segments;
}

/** Apply a stored speaker map to transcript.json / transcript.txt and return the flattened text. */
export function applySpeakerMapToFolder(folder: string): string | null {
  const jsonPath = path.join(folder, "transcript.json");
  const txtPath = path.join(folder, "transcript.txt");
  const map = loadSpeakerMap(folder);
  if (!existsSync(jsonPath)) {
    if (!existsSync(txtPath)) return null;
    try {
      return readFileSync(txtPath, "utf8");
    } catch {
      return null;
    }
  }
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(jsonPath, "utf8"));
  } catch {
    return null;
  }
  const segments = extractSegments(data);
  if (!segments) return null;
  const mapped = applySpeakerMapToSegments(segments, map);
  const next = replaceSegments(data, mapped);
  writeFileAtomic(jsonPath, JSON.stringify(next, null, 2));
  const txt = flattenTranscript(mapped);
  writeFileAtomic(txtPath, txt);
  mergeMapIntoMetadata(folder, map);
  return txt;
}

export function mergeMapIntoMetadata(folder: string, map: Record<string, string>): void {
  const metaPath = path.join(folder, "metadata.json");
  if (!existsSync(metaPath)) {
    writeFileAtomic(metaPath, JSON.stringify({ applaud_speaker_map: map }, null, 2));
    return;
  }
  try {
    const raw = JSON.parse(readFileSync(metaPath, "utf8")) as Record<string, unknown>;
    raw.applaud_speaker_map = map;
    writeFileAtomic(metaPath, JSON.stringify(raw, null, 2));
  } catch {
    /* leave metadata alone if it isn't JSON */
  }
}

export function renameSpeakerInFolder(folder: string, from: string, to: string): { map: Record<string, string>; transcriptText: string | null } {
  const jsonPath = path.join(folder, "transcript.json");
  const txtPath = path.join(folder, "transcript.txt");
  let data: unknown = null;
  let segments: TranscriptSegment[] | null = null;
  if (existsSync(jsonPath)) {
    try {
      data = JSON.parse(readFileSync(jsonPath, "utf8"));
      segments = extractSegments(data);
    } catch {
      segments = null;
    }
  }

  const existing = loadSpeakerMap(folder);
  const key = resolveSpeakerKey(existing, from, segments ?? undefined);
  const map = recordSpeakerRename(existing, from, to, key);
  saveSpeakerMap(folder, map);

  if (!segments || !data) {
    const transcriptText = applySpeakerMapToFolder(folder);
    return { map, transcriptText };
  }

  const mapped = applyExplicitRename(applySpeakerMapToSegments(segments, map), from, to);
  const next = replaceSegments(data, mapped);
  writeFileAtomic(jsonPath, JSON.stringify(next, null, 2));
  const transcriptText = flattenTranscript(mapped);
  writeFileAtomic(txtPath, transcriptText);
  mergeMapIntoMetadata(folder, map);
  return { map, transcriptText };
}
