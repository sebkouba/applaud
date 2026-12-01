import { describe, expect, it } from "vitest";
import { allowedHosts, checkRequest, parseExtraHosts } from "./security.js";

const hosts = allowedHosts({ port: 44471, bindHost: "127.0.0.1" });
const req = (over: Partial<Parameters<typeof checkRequest>[0]>) => ({
  method: "GET",
  host: "127.0.0.1:44471",
  origin: undefined,
  secFetchSite: undefined,
  ...over,
});

describe("allowedHosts", () => {
  it("includes loopback names on the app and dev ports", () => {
    expect(hosts.has("127.0.0.1:44471")).toBe(true);
    expect(hosts.has("localhost:44471")).toBe(true);
    expect(hosts.has("[::1]:44471")).toBe(true);
    expect(hosts.has("localhost:44470")).toBe(true);
  });
  it("adds a configured non-wildcard bind host and extra hosts", () => {
    const h = allowedHosts({ port: 8080, bindHost: "192.168.1.5", extraHosts: parseExtraHosts("nas.lan, box:9000") });
    expect(h.has("192.168.1.5:8080")).toBe(true);
    expect(h.has("nas.lan:8080")).toBe(true);
    expect(h.has("box:9000")).toBe(true);
    expect(allowedHosts({ port: 8080, bindHost: "0.0.0.0" }).has("0.0.0.0:8080")).toBe(false);
  });
});

describe("checkRequest", () => {
  it("rejects a rebinding Host header even for GET", () => {
    expect(checkRequest(req({ host: "attacker.example:44471" }), hosts)).toMatchObject({ ok: false, status: 421 });
    expect(checkRequest(req({ host: undefined }), hosts)).toMatchObject({ ok: false });
  });
  it("allows same-origin and Origin-less POSTs", () => {
    expect(checkRequest(req({ method: "POST", origin: "http://127.0.0.1:44471", secFetchSite: "same-origin" }), hosts)).toEqual({ ok: true });
    expect(checkRequest(req({ method: "POST" }), hosts)).toEqual({ ok: true });
  });
  it("rejects cross-site POSTs by Origin or Sec-Fetch-Site", () => {
    expect(checkRequest(req({ method: "POST", origin: "http://evil.example" }), hosts)).toMatchObject({ ok: false, status: 403 });
    expect(checkRequest(req({ method: "POST", origin: "null" }), hosts)).toMatchObject({ ok: false, status: 403 });
    expect(checkRequest(req({ method: "POST", secFetchSite: "cross-site" }), hosts)).toMatchObject({ ok: false, status: 403 });
    expect(checkRequest(req({ method: "DELETE", origin: "http://localhost:44471" }), hosts)).toMatchObject({ ok: false });
  });
});
