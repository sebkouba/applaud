import { Router } from "express";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { repairSummaryMarkdownFile } from "../plaud/transcript.js";
import {
  listRecordingRows,
  listSoftDeletedRows,
  listSyncIgnoreRows,
  getRecordingById,
  softDeleteRecording,
  restoreRecording,
  purgeSoftDeletedRecordingNow,
  markTranscriptDownloaded,
  hideRecordings,
  unhideRecordings,
  permanentlyDeleteLocalRecording,
} from "../sync/state.js";
import { loadConfig } from "../config.js";
import { z } from "zod";
import { moveRecordingToPlaudTrash } from "../plaud/trash.js";
import { renameSpeakerInFolder, sanitizeSpeakerName } from "../sync/speakers.js";
import type { RecordingDetail } from "@applaud/shared";
import { sanitizePlaudSummaryMarkdown } from "@applaud/shared";

export const recordingsRouter = Router();

recordingsRouter.get("/trash", (req, res) => {
  const limit = Number(req.query.limit ?? 100);
  const offset = Number(req.query.offset ?? 0);
  const result = listSoftDeletedRows({ limit, offset });
  res.json(result);
});

recordingsRouter.get("/sync-blocklist", (_req, res) => {
  res.json({ items: listSyncIgnoreRows() });
});

recordingsRouter.get("/", (req, res) => {
  const limit = Number(req.query.limit ?? 100);
  const offset = Number(req.query.offset ?? 0);
  const search = typeof req.query.search === "string" ? req.query.search : undefined;
  const hiddenRaw = typeof req.query.hidden === "string" ? req.query.hidden : "exclude";
  const hidden = hiddenRaw === "only" || hiddenRaw === "include" || hiddenRaw === "exclude" ? hiddenRaw : "exclude";
  const result = listRecordingRows({ limit, offset, hidden, ...(search ? { search } : {}) });
  res.json(result);
});

const BulkIdsSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
});

recordingsRouter.post("/bulk/hide", (req, res) => {
  const parsed = BulkIdsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "ids[] is required" });
    return;
  }
  const { updated } = hideRecordings(parsed.data.ids);
  res.json({ ok: true, updated });
});

recordingsRouter.post("/bulk/unhide", (req, res) => {
  const parsed = BulkIdsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "ids[] is required" });
    return;
  }
  const { updated } = unhideRecordings(parsed.data.ids);
  res.json({ ok: true, updated });
});

recordingsRouter.post("/bulk/delete", async (req, res) => {
  const parsed = BulkIdsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "ids[] is required" });
    return;
  }
  const cascade = loadConfig().deleteCascadesToPlaud === true;
  const results: { id: string; ok: boolean; error?: string; plaud?: { ok: boolean; method?: string; message?: string } }[] = [];
  for (const id of parsed.data.ids) {
    const row = getRecordingById(id);
    if (!row) {
      results.push({ id, ok: false, error: "not found" });
      continue;
    }
    if (cascade) {
      const plaud = await moveRecordingToPlaudTrash(id);
      if (!plaud.ok) {
        results.push({
          id,
          ok: false,
          error: `Plaud trash failed; local files were not deleted. ${plaud.message ?? ""}`.trim(),
          plaud: { ok: false, method: plaud.method, message: plaud.message },
        });
        continue;
      }
      const local = permanentlyDeleteLocalRecording(id);
      if (local === "disk_error") {
        results.push({
          id,
          ok: false,
          error: "Moved to Plaud trash, but the local folder could not be removed",
          plaud: { ok: true, method: plaud.method, message: plaud.message },
        });
        continue;
      }
      results.push({
        id,
        ok: local === "ok",
        ...(local !== "ok" ? { error: local } : {}),
        plaud: { ok: true, method: plaud.method, message: plaud.message },
      });
      continue;
    }
    const local = permanentlyDeleteLocalRecording(id);
    if (local === "not_found") {
      results.push({ id, ok: false, error: "not found" });
    } else if (local === "disk_error") {
      results.push({ id, ok: false, error: "could not remove recording folder from disk" });
    } else {
      results.push({ id, ok: true });
    }
  }
  res.json({ ok: results.every((r) => r.ok), results });
});

recordingsRouter.post("/:id/restore", (req, res) => {
  const id = req.params.id;
  if (!id) {
    res.status(400).json({ error: "missing id" });
    return;
  }
  const row = getRecordingById(id);
  if (!row) {
    res.status(404).json({ error: "not found" });
    return;
  }
  if (!row.userDeletedAt) {
    res.status(400).json({ error: "not in trash" });
    return;
  }
  restoreRecording(id);
  res.json({ ok: true });
});

recordingsRouter.post("/:id/purge", (req, res) => {
  const id = req.params.id;
  if (!id) {
    res.status(400).json({ error: "missing id" });
    return;
  }
  const result = purgeSoftDeletedRecordingNow(id);
  if (result === "not_found") {
    res.status(404).json({ error: "not found" });
    return;
  }
  if (result === "not_in_trash") {
    res.status(400).json({ error: "not in trash" });
    return;
  }
  if (result === "disk_error") {
    res.status(500).json({ error: "could not remove recording folder from disk" });
    return;
  }
  res.json({ ok: true });
});

const RenameSpeakerSchema = z.object({
  from: z.string().min(1).max(200),
  to: z.string().min(1).max(1000),
});

recordingsRouter.post("/:id/speakers", (req, res) => {
  const id = req.params.id;
  if (!id) {
    res.status(400).json({ error: "missing id" });
    return;
  }
  const parsed = RenameSpeakerSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "from and to are required" });
    return;
  }
  const row = getRecordingById(id);
  if (!row) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const cfg = loadConfig();
  if (!cfg.recordingsDir || !row.folder) {
    res.status(400).json({ error: "recording folder missing" });
    return;
  }
  const folder = path.join(cfg.recordingsDir, row.folder);
  if (!existsSync(folder)) {
    res.status(404).json({ error: "recording folder missing" });
    return;
  }
  const from = parsed.data.from.trim();
  const to = sanitizeSpeakerName(parsed.data.to);
  if (!to) {
    res.status(400).json({ error: "new name cannot be empty" });
    return;
  }
  const { map, transcriptText } = renameSpeakerInFolder(folder, from, to);
  if (transcriptText != null) markTranscriptDownloaded(id, transcriptText);
  res.json({ ok: true, transcriptText, speakers: map });
});

recordingsRouter.get("/:id", (req, res) => {
  const id = req.params.id;
  if (!id) {
    res.status(400).json({ error: "missing id" });
    return;
  }
  const row = getRecordingById(id);
  if (!row) {
    res.status(404).json({ error: "not found" });
    return;
  }
  const cfg = loadConfig();
  const base = cfg.recordingsDir ?? "";

  let transcriptText: string | null = null;
  let summaryMarkdown: string | null = null;
  let metadata: Record<string, unknown> | null = null;

  try {
    if (row.transcriptPath) {
      const txtPath = path.join(path.dirname(row.transcriptPath), "transcript.txt");
      if (existsSync(txtPath)) transcriptText = readFileSync(txtPath, "utf8");
    }
  } catch {
    /* ignore */
  }
  try {
    if (row.summaryPath && existsSync(row.summaryPath)) {
      repairSummaryMarkdownFile(row.summaryPath);
      const raw = readFileSync(row.summaryPath, "utf8");
      summaryMarkdown = sanitizePlaudSummaryMarkdown(raw, {
        startTimeMs: row.startTime,
        endTimeMs: row.endTime,
      });
    }
  } catch {
    /* ignore */
  }
  try {
    if (row.metadataPath && existsSync(row.metadataPath)) {
      metadata = JSON.parse(readFileSync(row.metadataPath, "utf8")) as Record<string, unknown>;
    }
  } catch {
    /* ignore */
  }

  const detail: RecordingDetail = {
    ...row,
    transcriptText,
    summaryMarkdown,
    metadata,
  };
  res.json({ recording: detail, mediaBase: `/media/${encodeURI(row.folder)}`, recordingsDir: base });
});

recordingsRouter.delete("/:id", (req, res) => {
  const id = req.params.id;
  if (!id) {
    res.status(400).json({ error: "missing id" });
    return;
  }
  const row = getRecordingById(id);
  if (!row) {
    res.status(404).json({ error: "not found" });
    return;
  }
  if (row.userDeletedAt) {
    res.status(400).json({ error: "already in trash" });
    return;
  }
  softDeleteRecording(id);
  res.json({ ok: true });
});
