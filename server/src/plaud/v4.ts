// Local adapter for Plaud 4.0 (`/file-app/v4`).
// Upstream Applaud v0.5.11 still calls legacy `/file/*` routes, which return
// status -1800907 ("Account migrated to 4.0") for accounts Plaud moved on
// 2026-11-02. These helpers talk to the 4.0 API and map responses onto the
// shapes the rest of Applaud already expects.
import type { PlaudListResponse, PlaudRawRecording } from "@applaud/shared";
import { plaudJson } from "./client.js";
import type { FileDetailData, ContentListItem } from "./detail.js";

export const PLAUD_V4_MIGRATED_STATUS = -1800907;

export function isPlaudV4Migrated(status: number | undefined, msg?: string): boolean {
  if (status === PLAUD_V4_MIGRATED_STATUS) return true;
  return typeof msg === "string" && /migrated to 4\.0/i.test(msg);
}

const LEGACY_HEX = /^[0-9a-fA-F]{32}$/;

/** Normalize a stored id to a Plaud 4.0 file id (`of_…` or `f_…`). */
export function toFileId(recordingId: string): string {
  const rid = recordingId.trim();
  for (const prefix of ["on_f_", "on_w_"] as const) {
    if (rid.startsWith(prefix)) return `of_${rid.slice(prefix.length)}`;
  }
  if (LEGACY_HEX.test(rid)) return `of_${rid}`;
  return rid;
}

export interface PlaudV4ListItem {
  file_id?: string;
  name?: string;
  created_at_show_ms?: number;
  duration_ms?: number;
  version_ms?: number;
  updated_at_show_ms?: number;
  node_id?: string;
  [k: string]: unknown;
}

export interface PlaudV4FileObject {
  object_type?: string;
  object_id?: string;
  content_id?: string;
  content_url?: string;
  mime_type?: string;
  object_size?: number;
  task_status?: number | null;
  language?: string;
}

export interface PlaudV4DetailData {
  node?: {
    name?: string;
    node_id?: string;
    trash_info?: unknown;
    version_ms?: number;
  };
  meta?: {
    file_id?: string;
    start_time?: number;
    duration?: number;
    serial_number?: string;
    size_bytes?: number;
    timezone_iana?: string;
    file_name?: string;
  };
  objects?: PlaudV4FileObject[];
  [k: string]: unknown;
}

export function objectDone(obj: PlaudV4FileObject | undefined): boolean {
  if (!obj) return false;
  if (!obj.content_url && !obj.content_id) return false;
  return obj.task_status === 1 || obj.task_status == null;
}

export function mapV4ListItem(item: PlaudV4ListItem, isTrash = false): PlaudRawRecording {
  const start = item.created_at_show_ms ?? 0;
  const duration = item.duration_ms ?? 0;
  const version = item.version_ms ?? item.updated_at_show_ms ?? start;
  const id = String(item.file_id ?? "");
  const filename = String(item.name ?? "recording");
  return {
    id,
    filename,
    fullname: filename,
    filesize: 0,
    file_md5: "",
    start_time: start,
    end_time: start + duration,
    duration,
    version,
    version_ms: version,
    edit_time: Math.max(item.updated_at_show_ms ?? 0, version),
    is_trash: isTrash,
    // The 4.0 list does not carry these flags; detail fills them in later.
    is_trans: false,
    is_summary: false,
    serial_number: "",
  };
}

const CONTENT_TYPE_MAP: Record<string, ContentListItem["data_type"]> = {
  TRANSCRIPT: "transaction",
  SUMMARY: "auto_sum_note",
};

export function mapV4Detail(raw: PlaudV4DetailData): FileDetailData & {
  is_trans: boolean;
  is_summary: boolean;
  summary_pending: boolean;
} {
  const meta = raw.meta ?? {};
  const node = raw.node ?? {};
  const objects = raw.objects ?? [];
  const content_list: ContentListItem[] = [];
  for (const o of objects) {
    const dataType = o.object_type ? CONTENT_TYPE_MAP[o.object_type] : undefined;
    if (!dataType) continue;
    content_list.push({
      data_id: String(o.content_id ?? o.object_id ?? ""),
      data_type: dataType,
      task_status: o.task_status == null ? 0 : o.task_status,
      err_code: "",
      err_msg: "",
      data_title: o.object_type ?? "",
      data_tab_name: o.object_type ?? "",
      data_link: o.content_url ?? "",
    });
  }
  const transcript = objects.find((o) => o.object_type === "TRANSCRIPT");
  const summary = objects.find((o) => o.object_type === "SUMMARY");
  return {
    file_id: String(meta.file_id ?? ""),
    file_name: String(node.name ?? meta.file_name ?? ""),
    file_version: node.version_ms ?? 0,
    duration: meta.duration ?? 0,
    is_trash: Boolean(node.trash_info),
    start_time: meta.start_time ?? 0,
    scene: 0,
    serial_number: String(meta.serial_number ?? ""),
    session_id: 0,
    filetag_id_list: [],
    content_list,
    is_trans: objectDone(transcript),
    is_summary: objectDone(summary),
    summary_pending: Boolean(summary) && !objectDone(summary),
  };
}

export function pickAudioObject(objects: PlaudV4FileObject[] | undefined): PlaudV4FileObject | undefined {
  const list = objects ?? [];
  const prefer = ["AUDIO", "AUDIO_TRANSCODED"];
  for (const type of prefer) {
    const hit = list.find((o) => o.object_type === type && (o.content_url || o.content_id));
    if (hit) return hit;
  }
  return list.find((o) => typeof o.object_type === "string" && o.object_type.startsWith("AUDIO"));
}

interface V4ListData {
  items?: PlaudV4ListItem[];
  next_cursor?: string | null;
}

interface V4Envelope<T> {
  status: number;
  msg?: string;
  data?: T;
}

const PAGE_SIZE = 200;
const MAX_PAGES = 200;

async function walkV4Items(path: string, params: Record<string, string>, want?: number): Promise<PlaudV4ListItem[]> {
  const items: PlaudV4ListItem[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const pageSize = want == null ? PAGE_SIZE : Math.max(1, Math.min(PAGE_SIZE, want - items.length));
    const q = new URLSearchParams({ ...params, page_size: String(pageSize) });
    if (cursor) q.set("cursor", cursor);
    const body = await plaudJson<V4Envelope<V4ListData>>(`${path}?${q.toString()}`);
    if (body.status !== 0) {
      throw new Error(`Plaud ${path} returned status=${body.status} msg=${body.msg ?? ""}`);
    }
    const page = body.data?.items ?? [];
    items.push(...page);
    const next = body.data?.next_cursor ?? undefined;
    if (!next || page.length === 0) return items;
    if (want != null && items.length >= want) return items;
    cursor = next;
  }
  return items;
}

let liveCache: { at: number; items: PlaudRawRecording[] } | null = null;
const CACHE_MS = 15_000;

export function clearV4ListCache(): void {
  liveCache = null;
}

export async function listRecordingsV4(opts: {
  skip?: number;
  limit?: number;
  isTrash?: 0 | 1 | 2;
}): Promise<PlaudListResponse> {
  const skip = opts.skip ?? 0;
  const limit = opts.limit ?? 50;
  const isTrash = opts.isTrash ?? 0;
  const want = skip + limit;

  const collect = async (): Promise<PlaudRawRecording[]> => {
    if (isTrash === 1) {
      const trash = await listTrashV4();
      return trash;
    }
    if (isTrash === 2) {
      const [live, trash] = await Promise.all([listLiveV4(), listTrashV4()]);
      const seen = new Set(live.map((r) => r.id));
      return live.concat(trash.filter((r) => !seen.has(r.id)));
    }
    return listLiveV4();
  };

  const all = await collect();
  const window = all.slice(skip, skip + limit);
  return {
    status: 0,
    msg: "success",
    data_file_total: all.length,
    data_file_list: window.slice(0, want),
  };
}

async function listLiveV4(): Promise<PlaudRawRecording[]> {
  if (liveCache && Date.now() - liveCache.at < CACHE_MS) return liveCache.items;
  const items = await walkV4Items("/file-app/v4/recordings/all", {
    sort_by: "created",
    sort_order: "desc",
  });
  const mapped = items.filter((i) => i.file_id).map((i) => mapV4ListItem(i, false));
  liveCache = { at: Date.now(), items: mapped };
  return mapped;
}

async function listTrashV4(): Promise<PlaudRawRecording[]> {
  const items = await walkV4Items("/file-app/v4/folders/content", { scope: "trash" });
  const out: PlaudRawRecording[] = [];
  for (const item of items) {
    const rec = item as PlaudV4ListItem & { type?: number; file_id?: string; node_id?: string };
    if (rec.file_id) {
      out.push(mapV4ListItem(rec, true));
    } else if (typeof rec.node_id === "string" && rec.node_id.startsWith("on_w_")) {
      out.push(mapV4ListItem({ ...rec, file_id: toFileId(rec.node_id) }, true));
    }
  }
  return out;
}

export async function getFileDetailV4(id: string): Promise<
  FileDetailData & { is_trans: boolean; is_summary: boolean; summary_pending: boolean; objects: PlaudV4FileObject[] }
> {
  const fileId = toFileId(id);
  const body = await plaudJson<V4Envelope<PlaudV4DetailData>>(
    `/file-app/v4/files/detail/${encodeURIComponent(fileId)}`,
  );
  if (body.status !== 0 || !body.data) {
    throw new Error(`Plaud file detail returned status=${body.status} msg=${body.msg ?? ""}`);
  }
  let data = body.data;
  data = await withResolvedContentUrls(data);
  const mapped = mapV4Detail(data);
  return { ...mapped, objects: data.objects ?? [] };
}

export async function resolveContentUrls(contentIds: string[]): Promise<Record<string, string>> {
  const ids = contentIds.filter(Boolean);
  if (ids.length === 0) return {};
  const body = await plaudJson<V4Envelope<{ url_map?: Record<string, string> }>>(
    "/file-app/v4/files/content/url",
    { method: "POST", body: JSON.stringify({ content_ids: ids }) },
  );
  return body.status === 0 ? (body.data?.url_map ?? {}) : {};
}

async function withResolvedContentUrls(detail: PlaudV4DetailData): Promise<PlaudV4DetailData> {
  const objects = detail.objects ?? [];
  const missing = objects
    .filter((o) => (o.object_type === "TRANSCRIPT" || o.object_type === "SUMMARY" || o.object_type === "AUDIO" || o.object_type === "AUDIO_TRANSCODED") && !o.content_url && o.content_id)
    .map((o) => o.content_id!) ;
  if (missing.length === 0) return detail;
  const urls = await resolveContentUrls(missing);
  return {
    ...detail,
    objects: objects.map((o) =>
      !o.content_url && o.content_id && urls[o.content_id] ? { ...o, content_url: urls[o.content_id] } : o,
    ),
  };
}
