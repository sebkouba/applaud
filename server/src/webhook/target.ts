import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Webhooks go to a URL the user typed, so the server must not be usable to
// poke at services on this machine or the LAN (SSRF). We resolve the host and
// refuse loopback, private, link-local, and other non-public addresses.
// Set APPLAUD_WEBHOOK_ALLOW_PRIVATE=1 to deliberately target a local service
// such as an n8n instance on the same network.

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

function inV4(ip: string, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split("/") as [string, string];
  const bits = Number(bitsRaw);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}

const BLOCKED_V4 = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "224.0.0.0/4",
  "240.0.0.0/4",
];

export function isBlockedAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return BLOCKED_V4.some((c) => inV4(ip, c));
  if (v === 6) {
    const a = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
    if (mapped?.[1]) return isBlockedAddress(mapped[1]);
    if (a === "::" || a === "::1") return true;
    if (/^f[cd]/.test(a)) return true; // unique local fc00::/7
    if (/^fe[89ab]/.test(a)) return true; // link-local fe80::/10
    if (/^ff/.test(a)) return true; // multicast
    return false;
  }
  return true;
}

export type TargetVerdict = { ok: true } | { ok: false; error: string };

export async function checkWebhookTarget(
  url: string,
  opts: { allowPrivate?: boolean; resolve?: (host: string) => Promise<string[]> } = {},
): Promise<TargetVerdict> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, error: "invalid webhook URL" };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { ok: false, error: "webhook URL must be http or https" };
  }
  const allowPrivate = opts.allowPrivate ?? process.env.APPLAUD_WEBHOOK_ALLOW_PRIVATE === "1";
  if (allowPrivate) return { ok: true };
  const host = u.hostname.replace(/^\[|\]$/g, "");
  let addrs: string[];
  if (isIP(host)) {
    addrs = [host];
  } else {
    try {
      addrs = opts.resolve
        ? await opts.resolve(host)
        : (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
    } catch {
      return { ok: false, error: `cannot resolve webhook host ${host}` };
    }
  }
  if (addrs.length === 0 || addrs.some(isBlockedAddress)) {
    return {
      ok: false,
      error: "webhook host resolves to a local or private address (set APPLAUD_WEBHOOK_ALLOW_PRIVATE=1 to allow)",
    };
  }
  return { ok: true };
}
