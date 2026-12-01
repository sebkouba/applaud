import { describe, expect, it, vi } from "vitest";
import { moveRecordingToPlaudTrash, type PlaudJsonFn } from "./trash.js";

function mockRequest(handler: PlaudJsonFn): PlaudJsonFn {
  return vi.fn(handler);
}

describe("moveRecordingToPlaudTrash", () => {
  it("uses POST /file/trash/ when the legacy endpoint succeeds", async () => {
    const request = mockRequest(async (path) => {
      if (path === "/file/trash/") return { status: 0, msg: "ok" };
      throw new Error(`unexpected ${path}`);
    });
    const result = await moveRecordingToPlaudTrash("f_abc", request);
    expect(result.ok).toBe(true);
    expect(result.method).toBe("POST /file/trash/");
    expect(request).toHaveBeenCalledTimes(1);
    const [path, init] = (request as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(path).toBe("/file/trash/");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual(["f_abc"]);
  });

  it("falls back to PATCH /file/{id} with is_trash true", async () => {
    const request = mockRequest(async (path) => {
      if (path === "/file/trash/") return { status: -1, msg: "nope" };
      if (path === "/file/f_abc") return { status: 0, msg: "ok", data: { is_trash: true } };
      throw new Error(`unexpected ${path}`);
    });
    const result = await moveRecordingToPlaudTrash("f_abc", request);
    expect(result.ok).toBe(true);
    expect(result.method).toBe("PATCH /file/{id} is_trash");
    const patchCall = (request as ReturnType<typeof vi.fn>).mock.calls.find((c) => c[0] === "/file/f_abc")!;
    expect(JSON.parse(String(patchCall[1]?.body))).toEqual({ is_trash: true });
  });

  it("after a 4.0 migration error, tries the v4 trash endpoints", async () => {
    const seen: string[] = [];
    const request = mockRequest(async (path) => {
      seen.push(path);
      if (path.startsWith("/file/")) return { status: -1800907, msg: "Account migrated to 4.0" };
      if (path === "/file-app/v4/files/trash") return { status: 0, msg: "ok" };
      throw new Error(`unexpected ${path}`);
    });
    const result = await moveRecordingToPlaudTrash("f_abc", request);
    expect(result.ok).toBe(true);
    expect(result.method).toBe("POST /file-app/v4/files/trash");
    expect(seen.some((p) => p.startsWith("/file-app/v4/"))).toBe(true);
    const body = JSON.parse(String((request as ReturnType<typeof vi.fn>).mock.calls.find((c) => c[0] === "/file-app/v4/files/trash")![1]?.body));
    expect(body.file_ids).toEqual(["f_abc"]);
  });

  it("returns ok:false when every attempt fails, without throwing", async () => {
    const request = mockRequest(async () => ({ status: -1, msg: "denied" }));
    const result = await moveRecordingToPlaudTrash("f_abc", request);
    expect(result.ok).toBe(false);
    expect(result.attempts.length).toBeGreaterThan(1);
    expect(result.attempts.every((a) => !a.ok)).toBe(true);
  });

  it("rejects a blank id without calling Plaud", async () => {
    const request = mockRequest(async () => ({ status: 0 }));
    const result = await moveRecordingToPlaudTrash("  ", request);
    expect(result.ok).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });
});
