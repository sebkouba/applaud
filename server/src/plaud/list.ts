import type { PlaudListResponse } from "@applaud/shared";
import { plaudJson } from "./client.js";
import { isPlaudV4Migrated, listRecordingsV4 } from "./v4.js";

export interface ListOptions {
  skip?: number;
  limit?: number;
  sortBy?: "start_time" | "edit_time";
  isDesc?: boolean;
  isTrash?: 0 | 1 | 2;
}

let useV4: boolean | null = null;

export async function listRecordings(
  opts: ListOptions = {},
): Promise<PlaudListResponse> {
  if (useV4) {
    return listRecordingsV4({
      skip: opts.skip,
      limit: opts.limit,
      isTrash: opts.isTrash,
    });
  }

  const skip = opts.skip ?? 0;
  const limit = opts.limit ?? 50;
  const sortBy = opts.sortBy ?? "start_time";
  const isDesc = opts.isDesc ?? true;
  const isTrash = opts.isTrash ?? 2;
  const q = new URLSearchParams({
    skip: String(skip),
    limit: String(limit),
    is_trash: String(isTrash),
    sort_by: sortBy,
    is_desc: String(isDesc),
  });
  const page = await plaudJson<PlaudListResponse>(`/file/simple/web?${q.toString()}`);
  if (isPlaudV4Migrated(page.status, page.msg)) {
    useV4 = true;
    return listRecordingsV4({ skip: opts.skip, limit: opts.limit, isTrash: opts.isTrash });
  }
  useV4 = false;
  return page;
}

export async function listAll(pageSize = 50): Promise<PlaudListResponse["data_file_list"]> {
  const out: PlaudListResponse["data_file_list"] = [];
  let skip = 0;
  // Hard cap to avoid infinite loops if the API misbehaves.
  for (let i = 0; i < 200; i++) {
    const page = await listRecordings({ skip, limit: pageSize });
    if (page.status !== 0) {
      throw new Error(`Plaud list returned status=${page.status} msg=${page.msg}`);
    }
    if (!page.data_file_list || page.data_file_list.length === 0) break;
    out.push(...page.data_file_list);
    if (page.data_file_list.length < pageSize) break;
    skip += pageSize;
  }
  return out;
}
