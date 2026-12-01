import type { NextFunction, Request, Response } from "express";
import { logger } from "./logger.js";

// The web UI and API have no login. They are meant for the local machine only,
// so every request must name this server by a loopback (or explicitly
// configured) host. That blocks DNS rebinding: a hostile page that points its
// own domain at 127.0.0.1 still sends `Host: attacker.example`, and we refuse
// it. State-changing requests additionally must come from our own origin (or
// from a non-browser client that sends no Origin at all), which blocks
// cross-site form posts and fetches.

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const LOOPBACK_NAMES = ["127.0.0.1", "localhost", "[::1]"];
// The Vite dev server proxies /api and /media and keeps its own Host header.
const DEV_PORT = 44470;

export interface HostPolicyInput {
  port: number;
  bindHost: string;
  /** Extra `host[:port]` values, e.g. from APPLAUD_ALLOWED_HOSTS for Docker/LAN. */
  extraHosts?: string[];
}

function formatHost(host: string, port: number): string {
  const h = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `${h}:${port}`.toLowerCase();
}

export function allowedHosts(input: HostPolicyInput): Set<string> {
  const out = new Set<string>();
  for (const port of [input.port, DEV_PORT]) {
    for (const name of LOOPBACK_NAMES) out.add(formatHost(name, port));
  }
  const bind = input.bindHost.trim();
  if (bind && bind !== "0.0.0.0" && bind !== "::") out.add(formatHost(bind, input.port));
  for (const raw of input.extraHosts ?? []) {
    const v = raw.trim().toLowerCase();
    if (!v) continue;
    out.add(v.includes(":") && !v.endsWith("]") ? v : formatHost(v, input.port));
  }
  return out;
}

export function parseExtraHosts(env: string | undefined): string[] {
  return (env ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export type RequestVerdict = { ok: true } | { ok: false; status: number; reason: string };

export function checkRequest(
  req: { method: string; host: string | undefined; origin: string | undefined; secFetchSite: string | undefined },
  hosts: Set<string>,
): RequestVerdict {
  const host = (req.host ?? "").trim().toLowerCase();
  if (!host || !hosts.has(host)) {
    return { ok: false, status: 421, reason: "host not allowed" };
  }
  if (SAFE_METHODS.has(req.method.toUpperCase())) return { ok: true };
  if (req.secFetchSite && req.secFetchSite !== "same-origin" && req.secFetchSite !== "none") {
    return { ok: false, status: 403, reason: "cross-site request" };
  }
  if (req.origin !== undefined) {
    let originHost: string;
    try {
      const u = new URL(req.origin);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("bad scheme");
      originHost = u.host.toLowerCase();
    } catch {
      return { ok: false, status: 403, reason: "origin not allowed" };
    }
    if (originHost !== host || !hosts.has(originHost)) {
      return { ok: false, status: 403, reason: "origin not allowed" };
    }
  }
  return { ok: true };
}

export function requestGuard(hosts: Set<string>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const verdict = checkRequest(
      {
        method: req.method,
        host: req.headers.host,
        origin: req.headers.origin,
        secFetchSite: req.get("sec-fetch-site"),
      },
      hosts,
    );
    if (verdict.ok) {
      next();
      return;
    }
    logger.warn({ method: req.method, path: req.path, reason: verdict.reason }, "rejected request");
    res.status(verdict.status).type("text/plain").send(verdict.reason);
  };
}
