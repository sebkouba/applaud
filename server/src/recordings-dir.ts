import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

// Applaud serves everything inside the recordings dir over HTTP (/media), so
// the dir must not be one that holds secrets. Allowed: a non-hidden folder
// below the home directory (e.g. ~/applaud/recordings), or below an extra root
// from APPLAUD_RECORDINGS_ROOTS (colon-separated, for external drives). The
// Docker image keeps its recordings in /data/recordings.

export type RecordingsDirVerdict = { ok: true; absolutePath: string } | { ok: false; absolutePath: string; error: string };

/** Resolve symlinks for the longest existing prefix so a link can't smuggle the dir elsewhere. */
function realish(p: string): string {
  let cur = p;
  const rest: string[] = [];
  while (!existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) return p;
    rest.unshift(path.basename(cur));
    cur = parent;
  }
  try {
    return path.join(realpathSync(cur), ...rest);
  } catch {
    return p;
  }
}

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function recordingsRoots(env: NodeJS.ProcessEnv = process.env, home = homedir()): string[] {
  const roots = [home];
  for (const r of (env.APPLAUD_RECORDINGS_ROOTS ?? "").split(":")) {
    if (r.trim()) roots.push(path.resolve(r.trim()));
  }
  if (env.APPLAUD_CONFIG_DIR) roots.push("/data/recordings");
  return roots;
}

export function checkRecordingsDir(input: string, roots: string[] = recordingsRoots()): RecordingsDirVerdict {
  const absolutePath = path.resolve(input);
  const real = realish(absolutePath);
  for (const root of roots) {
    const realRoot = realish(root);
    if (real === realRoot && root !== roots[0]) return { ok: true, absolutePath };
    if (!isInside(real, realRoot)) continue;
    const segments = path.relative(realRoot, real).split(path.sep);
    if (segments.some((s) => s.startsWith("."))) {
      return { ok: false, absolutePath, error: "recordings dir cannot be inside a hidden folder (e.g. ~/.config or ~/.ssh)" };
    }
    return { ok: true, absolutePath };
  }
  return {
    ok: false,
    absolutePath,
    error: "recordings dir must be a folder inside your home directory (or a root listed in APPLAUD_RECORDINGS_ROOTS)",
  };
}
