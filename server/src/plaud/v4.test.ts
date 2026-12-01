import { describe, expect, it } from "vitest";
import { isPlaudV4Migrated, mapV4Detail, mapV4ListItem, objectDone, pickAudioObject, toFileId } from "./v4.js";

describe("plaud v4 helpers", () => {
  it("detects the 4.0 migration error", () => {
    expect(isPlaudV4Migrated(-1800907, "Account migrated to 4.0. Please update and reinitialize.")).toBe(true);
    expect(isPlaudV4Migrated(0, "ok")).toBe(false);
  });

  it("normalizes legacy and v4 ids", () => {
    expect(toFileId("d48edd585ca134b19580ce827752925b")).toBe("of_d48edd585ca134b19580ce827752925b");
    expect(toFileId("of_d48edd585ca134b19580ce827752925b")).toBe("of_d48edd585ca134b19580ce827752925b");
    expect(toFileId("f_abc")).toBe("f_abc");
    expect(toFileId("on_w_d48edd585ca134b19580ce827752925b")).toBe("of_d48edd585ca134b19580ce827752925b");
  });

  it("maps a list item onto the legacy recording shape", () => {
    const rec = mapV4ListItem({
      file_id: "of_abc",
      name: "Standup",
      created_at_show_ms: 1_700_000_000_000,
      duration_ms: 60_000,
      version_ms: 1_700_000_010_000,
    });
    expect(rec.id).toBe("of_abc");
    expect(rec.filename).toBe("Standup");
    expect(rec.start_time).toBe(1_700_000_000_000);
    expect(rec.duration).toBe(60_000);
    expect(rec.end_time).toBe(1_700_000_060_000);
    expect(rec.is_trans).toBe(false);
    expect(rec.is_summary).toBe(false);
  });

  it("treats migrated objects with null task_status as done when a URL exists", () => {
    expect(objectDone({ object_type: "TRANSCRIPT", content_url: "https://s3.example/t", task_status: null })).toBe(true);
    expect(objectDone({ object_type: "TRANSCRIPT", content_url: "https://s3.example/t", task_status: 1 })).toBe(true);
    expect(objectDone({ object_type: "TRANSCRIPT", content_url: "https://s3.example/t", task_status: 0 })).toBe(false);
  });

  it("maps detail objects onto the legacy content_list and flags", () => {
    const detail = mapV4Detail({
      node: { name: "Standup" },
      meta: { file_id: "of_abc", start_time: 10, duration: 20, serial_number: "SN" },
      objects: [
        { object_type: "TRANSCRIPT", content_url: "https://s3.example/t.json.gz", task_status: 1, content_id: "c1" },
        { object_type: "SUMMARY", content_url: "https://s3.example/s.md.gz", task_status: null, content_id: "c2" },
        { object_type: "AUDIO", content_url: "https://s3.example/a.ogg", task_status: 1 },
      ],
    });
    expect(detail.file_id).toBe("of_abc");
    expect(detail.is_trans).toBe(true);
    expect(detail.is_summary).toBe(true);
    expect(detail.content_list.map((c) => c.data_type)).toEqual(["transaction", "auto_sum_note"]);
  });

  it("prefers the original AUDIO object when a download URL exists", () => {
    const audio = pickAudioObject([
      { object_type: "AUDIO_TRANSCODED", content_url: "https://s3.example/a.mp3", task_status: 1 },
      { object_type: "AUDIO", content_url: "https://s3.example/a.ogg", task_status: 1 },
    ]);
    expect(audio?.content_url).toBe("https://s3.example/a.ogg");
  });
});
