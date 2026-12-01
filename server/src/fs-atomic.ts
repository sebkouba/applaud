import { randomBytes } from "node:crypto";
import { renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";

/**
 * Write a file so readers see either the old or the new content, never a
 * half-written one: write a sibling temp file, then rename it over the target.
 * Keeps the target's current permissions unless `mode` is given.
 */
export function writeFileAtomic(target: string, data: string, mode?: number): void {
  let finalMode = mode;
  if (finalMode === undefined) {
    try {
      finalMode = statSync(target).mode & 0o777;
    } catch {
      finalMode = 0o644;
    }
  }
  const tmp = `${target}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  try {
    writeFileSync(tmp, data, { mode: finalMode });
    renameSync(tmp, target);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      /* already gone */
    }
    throw err;
  }
}
