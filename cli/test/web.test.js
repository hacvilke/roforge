import test from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns/promises";
import { fetchUrl, webSearch } from "../src/tools/web.js";
import { gameByUniverse } from "../src/tools/roblox.js";

test("url_fetch blocks loopback and private ranges", async () => {
  await assert.rejects(() => fetchUrl("http://127.0.0.1:8790/"), /private\/loopback/);
  await assert.rejects(() => fetchUrl("http://10.1.2.3/"), /private\/loopback/);
  await assert.rejects(() => fetchUrl("http://192.168.0.1/"), /private\/loopback/);
  for (const url of ["http://100.64.0.1/", "http://192.0.2.1/", "http://198.18.0.1/", "http://224.0.0.1/", "http://[fe90::1]/", "http://[ff02::1]/", "http://[2001:db8::1]/", "http://[::ffff:7f00:1]/"]) {
    await assert.rejects(() => fetchUrl(url), /private\/loopback/);
  }
});

test("url_fetch cancels oversized response streams instead of buffering them all", async (t) => {
  t.mock.method(dns, "lookup", async () => [{ address: "93.184.216.34", family: 4 }]);
  let cancelled = false;
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(40)); },
    cancel() { cancelled = true; },
  }), { headers: { "content-type": "text/plain" } }));

  await assert.rejects(() => fetchUrl("https://public.example/large", { maxBytes: 64 }), /Content too large/);
  assert.equal(cancelled, true);
});

test("url_fetch rejects bad schemes", async () => {
  await assert.rejects(() => fetchUrl("ftp://x.com/"), /http\/https/);
  await assert.rejects(() => fetchUrl("not a url"), /Invalid|DNS|Blocked|http/);
});

test("web_search wikipedia fallback shape", { timeout: 20000 }, async (t) => {
  const cfg = { searchProvider: "wikipedia" };
  try {
    const out = await webSearch(cfg, "Roblox Studio");
    assert.ok(typeof out === "string" && out.length > 0);
    assert.ok(out.includes("wikipedia") || out.includes("No results found."));
  } catch (e) {
    if (/fetch|network|ENOTFOUND|EAI_AGAIN|ECONN|UND_ERR|timeout/i.test(String(e.cause?.code || e.message))) t.skip("no network in sandbox");
    else throw e;
  }
});

test("roblox game lookup validates args", async () => {
  await assert.rejects(() => gameByUniverse("abc"), /positive integer/);
});
