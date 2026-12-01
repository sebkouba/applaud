import { plaudJson, type FetchInit } from "./client.js";
import { isPlaudV4Migrated, toFileId } from "./v4.js";

export interface PlaudEnvelope {
  status: number;
  msg?: string;
}

export interface PlaudTrashAttempt {
  method: string;
  ok: boolean;
  status?: number;
  message?: string;
  migrated?: boolean;
}

export interface PlaudTrashResult {
  ok: boolean;
  method?: string;
  message?: string;
  attempts: PlaudTrashAttempt[];
}

export type PlaudJsonFn = (path: string, init?: FetchInit) => Promise<unknown>;

/**
 * Move a recording to Plaud's trash (recoverable there). Never permanently
 * deletes in Plaud.
 *
 * Legacy endpoints are documented by several unofficial clients, and
 * `PATCH /file/{id}` `{ is_trash: true }` was live-verified by plaud-mcp
 * (April 2026). Plaud 4.0 may reject `/file/*` with status -1800907; v4
 * fallbacks below have not been live-verified and must not be tested against
 * real recordings.
 */
export async function moveRecordingToPlaudTrash(
  recordingId: string,
  request: PlaudJsonFn = plaudJson,
): Promise<PlaudTrashResult> {
  const id = recordingId.trim();
  if (!id) {
    return { ok: false, message: "missing id", attempts: [] };
  }
  const fileId = toFileId(id);
  const attempts: PlaudTrashAttempt[] = [];

  const plans: { method: string; path: string; init: FetchInit }[] = [
    { method: "POST /file/trash/", path: "/file/trash/", init: { method: "POST", body: JSON.stringify([id]) } },
    {
      method: "PATCH /file/{id} is_trash",
      path: `/file/${encodeURIComponent(id)}`,
      init: { method: "PATCH", body: JSON.stringify({ is_trash: true }) },
    },
    {
      method: "POST /file-app/v4/files/trash",
      path: "/file-app/v4/files/trash",
      init: { method: "POST", body: JSON.stringify({ file_ids: [fileId] }) },
    },
    {
      method: "PATCH /file-app/v4/files/{id} is_trash",
      path: `/file-app/v4/files/${encodeURIComponent(fileId)}`,
      init: { method: "PATCH", body: JSON.stringify({ is_trash: true }) },
    },
  ];

  // If the first id form is a v4 id, also try the raw id on the v4 trash POST.
  if (fileId !== id) {
    plans.splice(3, 0, {
      method: "POST /file-app/v4/files/trash (raw id)",
      path: "/file-app/v4/files/trash",
      init: { method: "POST", body: JSON.stringify({ file_ids: [id] }) },
    });
  }

  for (const plan of plans) {
    const attempt = await tryOnce(request, plan.path, plan.init, plan.method);
    attempts.push(attempt);
    if (attempt.ok) {
      return { ok: true, method: attempt.method, message: attempt.message, attempts };
    }
  }

  const last = attempts[attempts.length - 1];
  return {
    ok: false,
    message: last?.message ?? "Plaud trash request failed",
    attempts,
  };
}

async function tryOnce(
  request: PlaudJsonFn,
  path: string,
  init: FetchInit,
  method: string,
): Promise<PlaudTrashAttempt> {
  try {
    const body = (await request(path, init)) as PlaudEnvelope;
    if (body && typeof body === "object" && "status" in body) {
      if (body.status === 0) {
        return { method, ok: true, status: 0, message: body.msg ?? "success" };
      }
      const migrated = isPlaudV4Migrated(body.status, body.msg);
      return {
        method,
        ok: false,
        status: body.status,
        message: body.msg ?? `Plaud status ${body.status}`,
        migrated,
      };
    }
    // Some clients treat an empty / no-status success body as OK.
    return { method, ok: true, message: "success" };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { method, ok: false, message };
  }
}
