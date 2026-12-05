// url_fetch tool — SSRF-guarded fetch with HTML→text extraction.
import dns from "node:dns/promises";
import net from "node:net";
import { config } from "../config.js";
import { HttpError, htmlToText, truncate } from "../util.js";

function ipIsPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    const c = Number(ip.split(".")[2]);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || // shared address space
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113) ||
      (a === 169 && b === 254)
    );
  }
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "::" || lower.startsWith("::ffff:")) return true;
  if (/^(fc|fd)/.test(lower)) return true; // fc00::/7 ULA
  if (/^fe[89ab]/.test(lower) || lower.startsWith("ff")) return true; // link-local / multicast
  if (/^(2001:db8:|2001:0:|2002:|3fff:)/.test(lower)) return true; // special-use/documentation
  return false;
}

async function assertPublicHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (ipIsPrivate(host)) throw new HttpError(`Blocked: ${host} is a private/loopback address`, 400, "SSRF_BLOCKED");
    return;
  }
  let addresses;
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch (e) {
    throw new HttpError(`DNS lookup failed for ${host}: ${e.message}`, 502, "DNS_FAILED");
  }
  if (!addresses.length || addresses.some((a) => ipIsPrivate(a.address))) {
    throw new HttpError(`Blocked: ${host} resolves to a private/loopback address`, 400, "SSRF_BLOCKED");
  }
}

const MAX_REDIRECTS = 5;

async function readBodyLimited(res, maxBytes) {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(`Content too large (${declared} bytes > ${maxBytes})`, 413, "TOO_LARGE");
  }
  const reader = res.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new HttpError(`Content too large (> ${maxBytes} bytes)`, 413, "TOO_LARGE");
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, size);
}

export async function fetchUrl(rawUrl) {
  let current = new URL(String(rawUrl));
  for (let hop = 0; ; hop++) {
    if (!/^https?:$/.test(current.protocol)) {
      throw new HttpError("Only http/https URLs are allowed", 400, "BAD_URL");
    }
    await assertPublicHost(current.hostname);

    const res = await fetch(current.toString(), {
      redirect: "manual",
      signal: AbortSignal.timeout(config.fetchTimeoutMs),
      headers: {
        "User-Agent": config.userAgent,
        Accept: "text/html,application/json,text/plain,application/xml,*/*",
      },
    }).catch((e) => {
      throw new HttpError(`Fetch failed: ${e.cause?.code || e.message}`, 502, "FETCH_FAILED");
    });

    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      if (hop + 1 > MAX_REDIRECTS) {
        await res.body?.cancel().catch(() => {});
        throw new HttpError("Too many redirects", 400, "TOO_MANY_REDIRECTS");
      }
      current = new URL(res.headers.get("location"), current);
      await res.body?.cancel().catch(() => {});
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new HttpError(`Upstream HTTP ${res.status} ${res.statusText || ""}`.trim(), 502, "UPSTREAM_STATUS");
    }
    const ctype = String(res.headers.get("content-type") || "").toLowerCase();
    if (ctype.includes("octet-stream") || ctype.includes("zip") || ctype.includes("pdf")) {
      throw new HttpError(`Refusing to fetch binary content (${ctype || "unknown type"})`, 415, "BINARY");
    }

    const buf = await readBodyLimited(res, config.fetchMaxBytes);

    let text = buf.toString("utf8");
    if (ctype.includes("html")) text = htmlToText(text);
    text = text.replace(/\r\n/g, "\n").trim();
    if (!text) throw new HttpError("Fetched content was empty", 502, "EMPTY");
    return truncate(text, config.fetchMaxChars);
  }
}
