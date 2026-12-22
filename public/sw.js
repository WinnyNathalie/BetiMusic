// Only a page which initiated playback gets a copy. No media is served by
// the worker, even when offline. Native Range and authentication stay intact.
const SHELL_CACHE = "betimusic-shell-v3";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil((async () => {
  await self.clients.claim();
  for (const name of await caches.keys()) {
    if (name.startsWith("betimusic-shell-") && name !== SHELL_CACHE)
      await caches.delete(name);
  }
})()));

async function observe(request, url, clientId) {
  const client = clientId && await self.clients.get(clientId);
  const token = url.searchParams.get("beti");
  const stop = () => client && client.postMessage({ type: "beti-media", token, bytes: 0 });
  let response;
  try { response = await fetch(request); }
  catch (err) { stop(); throw err; }
  if (!response.ok || !response.body || !client) { stop(); return response; }
  const headers = response.headers;
  const length = Number(headers.get("content-length")) || Number(url.searchParams.get("size"));
  const range = headers.get("content-range");
  const full = response.status === 200 ? !range :
    response.status === 206 && range === "bytes 0-" + (length - 1) + "/" + length;
  const capture = full && Number.isSafeInteger(length) && length > 0 && length <= 50 * 1024 ** 2 &&
    url.searchParams.has("capture") && !headers.has("content-encoding");
  let lastProgress = -Infinity;
  function notifyProgress() {
    const now = performance.now();
    if (!capture || now - lastProgress < 15000) return;
    lastProgress = now;
    try { client.postMessage({type: "beti-media-progress", token}); } catch {}
  }
  notifyProgress();
  const reader = response.body.getReader();
  let bytes = 0;
  // Bound chunk bookkeeping as well as payload, even on very slow streams.
  let buffer;
  if (capture) {
    try { buffer = new Uint8Array(length); } catch { /* stream without capture */ }
  }
  let finished = false;
  function finish(done) {
    if (finished) return;
    finished = true;
    let blob = null;
    if (done && buffer && bytes === length) {
      try { blob = new Blob([buffer], {type: headers.get("content-type") || ""}); }
      catch { /* playback has priority */ }
    }
    buffer = undefined;
    try { client.postMessage({ type: "beti-media", token, bytes, blob, full }); } catch {}
  }
  // Read only as the media consumer pulls. A tee or response.clone().blob()
  // could keep downloading after a skip or seek.
  const body = new ReadableStream({
    async pull(controller) {
      try {
        const {done, value} = await reader.read();
        if (done) { controller.close(); finish(true); return; }
        bytes += value.byteLength;
        notifyProgress();
        if (buffer && bytes <= length) buffer.set(value, bytes - value.byteLength);
        controller.enqueue(value);
      } catch (err) { finish(false); controller.error(err); }
    },
    cancel(reason) { finish(false); return reader.cancel(reason); }
  });
  return new Response(body, {status: response.status, headers});
}

async function shell(request) {
  const cache = await caches.open(SHELL_CACHE).catch(() => null);
  if (cache && new URL(request.url).pathname.startsWith("/_next/static/")) {
    const hit = await cache.match(request).catch(() => null);
    if (hit) return hit;
  }
  try {
    const response = await fetch(request, request.mode === "navigate" ? {cache:"no-cache"} : {});
    if (cache && response.ok && !response.redirected) {
      await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return (await cache?.match(request)) ||
      (request.mode === "navigate" && await cache?.match("/")) ||
      new Response("Offline", {status:503});
  }
}
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/stream/") && url.searchParams.has("beti")) {
    event.respondWith(observe(request, url, event.clientId));
    return;
  }
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/offline-audio/") ||
      url.pathname.startsWith("/local-cover/") || request.headers.has("RSC")) return;
  event.respondWith(shell(request));
});
