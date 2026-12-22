// Standalone integration harness. Run from the repo root with Node 24, Chrome and ffmpeg.
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import ts from "typescript";

const dir = mkdtempSync(join(tmpdir(), "beti-fr25-"));
const file = join(dir, "fixture.mp3");
execFileSync("ffmpeg", ["-loglevel","error","-f","lavfi","-i","sine=frequency=440:duration=12","-b:a","128k",file]);
const audio = readFileSync(file);
const requests = [];
let deployment = 1;
let covers = 0;
let unlocked = true;
const server = createServer((req,res) => {
  const path = req.url.split("?")[0];
  if (path === "/app") {
    res.setHeader("Content-Type","text/html");
    res.end(readFileSync(".next/server/app/index.html"));
  } else if (/^\/_next\/static\/[a-z0-9./_-]+$/i.test(path) && !path.includes("..")) {
    try {
      const asset = readFileSync(".next/"+path.slice(7));
      res.setHeader("Content-Type",path.endsWith(".js") ? "application/javascript" :
        path.endsWith(".css") ? "text/css" : "application/octet-stream");
      res.end(asset);
    } catch { res.writeHead(404); res.end(); }
  } else if (path.startsWith("/api/cover/")) {
    covers++;
    res.setHeader("Content-Type","image/png");
    res.end(readFileSync("src/app/icon.png"));
  } else if (path.startsWith("/api/") && !path.startsWith("/api/stream/")) {
    res.setHeader("Content-Type","application/json");
    res.end(JSON.stringify({unlocked,configured:path==="/api/tracks",tracks:[{
      id:"fixture12345",title:"Beti Fixture",artist:"Testing",mimeType:"audio/mpeg",
      name:"fixture.mp3",modifiedTime:"v1",size:audio.length}]}));
  } else if (path === "/") {
    res.setHeader("Content-Type","text/html");
    res.end('<body data-build="'+deployment+'"><audio></audio><script type="module">'+
      'import * as a from "/offlineCache"; import * as p from "/mediaPolicy"; import * as m from "/mediaStore";'+
      'await navigator.serviceWorker.register("/sw.js"); await navigator.serviceWorker.ready;'+
      'Object.assign(window,{a,p,m,t:{id:"fixture12345",modifiedTime:"v1",size:'+audio.length+'},el:document.querySelector("audio")})</script>');
  } else if (path === "/sw.js") {
    res.setHeader("Content-Type","application/javascript");
    res.end(readFileSync("public/sw.js","utf8") + "\n// deploy " + deployment);
  } else if (/^\/(mediaStore|offlineCache|mediaPolicy|id3|storage)$/.test(path)) {
    res.setHeader("Content-Type","application/javascript");
    res.end(ts.transpileModule(readFileSync("src/lib"+path+".ts","utf8"),{
      compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}
    }).outputText);
  } else if (path.startsWith("/api/stream/")) {
    const range = req.headers.range;
    const start = Number(range?.match(/bytes=(\d+)/)?.[1] || 0);
    const body = audio.subarray(start);
    requests.push([range || "full", body.length]);
    res.writeHead(range ? 206 : 200, {"Content-Type":"audio/mpeg","Content-Length":body.length,
      "Accept-Ranges":"bytes","Cache-Control":"no-store",
      ...(range ? {"Content-Range":"bytes "+start+"-"+(audio.length-1)+"/"+audio.length} : {})});
    res.write(body.subarray(0,65536));
    setTimeout(() => res.end(body.subarray(65536)),path.endsWith("/slow12345678") ? 65000 : 400);
  } else { res.writeHead(404); res.end(); }
});
server.listen(0,"127.0.0.1");
await once(server,"listening");
const origin = "http://127.0.0.1:"+server.address().port;
let child, send, evaluate;
async function open() {
  child = spawn(process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    ["--headless=new","--disable-background-networking","--no-first-run","--mute-audio",
      "--autoplay-policy=no-user-gesture-required","--remote-debugging-port=0","--user-data-dir="+dir,origin],
    {windowsHide:true,stdio:["ignore","ignore","pipe"]});
  const url = await new Promise(resolve => child.stderr.on("data", buf => {
    const found = String(buf).match(/DevTools listening on ws:\/\/([^/]+)/);
    if (found) resolve("http://"+found[1]);
  }));
  const tab = (await (await fetch(url+"/json/list")).json()).find(x => x.type === "page");
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await once(ws,"open");
  let id = 0;
  send = (method,params={}) => new Promise((resolve,reject) => {
    const n = ++id;
    const listen = e => {
      const msg = JSON.parse(e.data);
      if (msg.id !== n) return;
      ws.removeEventListener("message",listen);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    };
    ws.addEventListener("message",listen);
    ws.send(JSON.stringify({method,params,id:n}));
  });
  evaluate = async code => {
    const r = await send("Runtime.evaluate",{expression:"(async()=>{"+code+"})()",awaitPromise:true,returnByValue:true,timeout:10000});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  for(let i=0;i<100;i++) {
    if(await evaluate("return !!window.a && !!navigator.serviceWorker.controller")) return;
    await wait(100);
  }
  throw Error("Worker unavailable");
}
async function close() {
  if (!child || child.exitCode !== null) return;
  const exit = once(child,"exit");
  void send("Browser.close").catch(()=>{});
  await exit;
}
const play = 'el.src=await a.sourceFor(t); await el.play(); await new Promise(ok=>{el.onseeked=ok;el.currentTime=6});el.pause();return [el.src.startsWith("blob:"),el.currentTime]';
try {
  await open();
  await evaluate(`
    for(let i=0;i<2;i++) {
      el.src="/api/stream/baseline12345";
      await el.play();
      await new Promise(ok=>setTimeout(ok,700));
      el.pause();
      el.removeAttribute("src");el.load();
    }
  `);
  console.log("uncached native reference, no-store",requests.splice(0));
  await evaluate('await m.reconcile([t]);el.src=await a.sourceFor(t);await el.play()');
  await wait(1500);
  console.log("cold",requests,await evaluate("return [await m.entries(),p.diagnostics()]"));
  assert.equal(requests.length,1);
  assert.equal(await evaluate('return (await m.entries())[0]?.size'),audio.length);
  assert.deepEqual(await evaluate(play),[true,6]);
  console.log("warm seek",requests);
  await close();
  deployment++;
  await open();
  assert.equal(await evaluate("return document.body.dataset.build"),"2");
  await evaluate('await (await navigator.serviceWorker.ready).update()');
  await wait(900);
  await send("Network.enable");
  await send("Network.emulateNetworkConditions",{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  assert.deepEqual(await evaluate(play),[true,6]);
  console.log("restart, update, offline seek",requests);
  assert.deepEqual(await evaluate('await a.saveTrackOffline(t,new AbortController().signal,()=>{});await m.cleanup(true);return [(await a.listOfflineTrackIds()).length,(await (await caches.open("betimusic-offline-v1")).keys()).length]'),[1,1]);
  assert.equal(requests.length,1);
  console.log("promotion and clear",requests);
  await send("Network.emulateNetworkConditions",{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  assert.deepEqual(await evaluate(`
    const other={...t,id:"another12345"};
    p.configure({...p.preferences(),mode:"Offline Only"});
    const blocked=await a.sourceFor(other);
    p.configure({...p.preferences(),mode:"Data Saver"});
    const skipped=await a.sourceFor(other,"preload");
    p.configure({...p.preferences(),mode:"Balanced"});
    await Promise.all([a.coverFor(t.id),a.coverFor(t.id)]);
    const cached=await a.coverFor(t.id);
    return [blocked,skipped,!!cached]`),["","",true]);
  assert.equal(covers,1);
  assert.equal(requests.length,1);
  await evaluate(`
    const other={...t,id:"another12345"};
    el.src=await a.sourceFor(other);
    const play=el.play();
    await Promise.all([play,...[1,2].map(()=>a.saveTrackOffline(other,new AbortController().signal,()=>{}))]);
    el.pause();`);
  assert.equal(requests.length,2);
  console.log("concurrent play and two saves, artwork",requests,covers);
  assert.deepEqual(await evaluate(`
    const cache=await caches.open("betimusic-offline-v1");
    const old=await cache.match("/offline-audio/"+t.id);
    const legacy={...t,id:"legacy123456"};
    await cache.put("/offline-audio/"+legacy.id,new Response(await old.blob(),{headers:{"Content-Type":"audio/mpeg","Content-Length":String(t.size)}}));
    await m.reconcile([legacy,t]);await m.reconcile([legacy,t]);
    const changed={...t,modifiedTime:"v2"};
    await m.reconcile([changed,legacy]);
    const invalid=await m.storeMedia(changed,new Blob(["bad"],{type:"audio/mpeg"}),"permanent");
    const checks=[(await a.listOfflineTrackIds()).includes(legacy.id),invalid,!!await m.local(changed),!!await m.local(changed,false,true),!!await m.local(changed,true)];
    await m.reconcile([t,legacy]);return checks;`),[true,false,false,true,false]);
  console.log("legacy migration, revision change and failed replacement OK");
  assert.deepEqual(await evaluate(`
    const c = await caches.open("betimusic-offline-v1");
    const blob = await (await c.match("/offline-audio/"+t.id)).blob();
    const old=p.preferences();
    p.limits.push(.4);p.configure({...old,limit:.4});
    const songs=["first","second","third"].map(id=>({...t,id}));
    for (const song of songs.slice(0,2)) await m.storeMedia(song,blob,"temporary");
    await m.local(songs[0]);
    await m.storeMedia(songs[2],blob,"temporary");
    const ids=(await m.entries()).filter(e=>e.kind==="temporary").map(e=>e.trackId).sort();
    m.protectPlayback("first");
    await m.cleanup(true);
    const retained=!!await c.match("/offline-audio/first");
    m.protectPlayback();
    await m.cleanup();
    p.configure(old);
    return [ids,retained,!!await c.match("/offline-audio/first"),!!await c.match("/offline-audio/"+t.id)]`),
    [["first","third"],true,false,true]);
  console.log("reduced limit, LRU, active deferral and permanent protection OK");
  await evaluate(`
    const partial=await fetch(await a.sourceFor({...t,id:"partial12345"}),{headers:{Range:"bytes=65536-"}});
    await partial.blob();
    const abort=await fetch(await a.sourceFor({...t,id:"cancelled12345"}));
    const reader=abort.body.getReader();
    await reader.read();await reader.cancel();
  `);
  await wait(850);
  assert.equal(await evaluate('return (await m.entries()).some(e=>/partial|cancelled/.test(e.trackId))'),false);
  console.log("partial and cancelled body rejected",requests.splice(2));
  const beforePressure = requests.length;
  assert.deepEqual(await evaluate(`
    const large={...t,id:"largefile123",size:51*1024**2};
    const largeSrc=await a.sourceFor(large);
    a.discardSource(largeSrc);
    const limited={...t,id:"limited12345"};
    const estimate = navigator.storage.estimate;
    navigator.storage.estimate=async()=>({quota:1048576,usage:1048575});
    try {
      el.src=await a.sourceFor(limited);
      await el.play();
      await new Promise(ok=>setTimeout(ok,1000));
      el.pause();
      return [largeSrc.includes("capture=1"),el.currentTime>0,!!await m.local(limited)];
    } finally { navigator.storage.estimate=estimate; }
  `),[false,true,false]);
  assert.equal(requests.length,beforePressure+1);
  console.log("oversize capture skipped and simulated low quota allowed playback",requests.splice(beforePressure));
  if (process.env.BETI_SLOW_TEST === "1") {
    const before = requests.length;
    await evaluate(`
      window.slow={...t,id:"slow12345678"};
      window.late=fetch(await a.sourceFor(slow)).then(r=>r.blob());
    `);
    await wait(66500);
    assert.equal(await evaluate(`
      await late;
      const hit=await m.local(slow);
      if (!hit || hit.blob.size!==slow.size) return false;
      el.src=await a.sourceFor(slow);
      await el.play();el.pause();
      return a.playbackSource(el.src)==="Cached";
    `),true);
    assert.equal(requests.length,before+1);
    console.log("65-second response cached, replay from Blob",requests.splice(before));
  }
  const navigate = async () => {
    await send("Page.navigate",{url:origin+"/app"});
    await wait(2300);
  };
  await navigate();
  assert.equal(await evaluate('return document.querySelector("audio").volume'),0.85);
  await evaluate('localStorage.setItem("tide_volume_v1","0")');
  await navigate();
  assert.equal(await evaluate('return document.querySelector("audio").volume'),0);
  console.log("fresh and explicitly muted audio volumes OK");
  console.log("app",await evaluate('return document.body.innerText.slice(0,180)'));
  await evaluate('document.querySelector(".track-row button").click()');
  await wait(700);
  assert.equal(await evaluate('return [...document.querySelectorAll("audio")].some(e=>!e.paused && e.src.startsWith("blob:"))'),true);
  const badges = async () => evaluate(`return [
    document.querySelector(".track-row [data-playback-source]")?.textContent.trim(),
    document.querySelector('[aria-label="Expand Dynamic Island"] [data-playback-source]')?.textContent.trim()
  ]`);
  assert.deepEqual(await badges(),["Offline","Offline"]);
  await evaluate(`document.querySelector('[aria-label="Open settings"]').click()`);
  await wait(300);
  await evaluate('document.getElementById("settings-tab-storage").click()');
  await wait(350);
  assert.equal(await evaluate('return document.body.innerText.includes("Stored media")'),true);
  await send("Network.emulateNetworkConditions",{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await evaluate(`[...document.querySelectorAll("button")].find(b=>b.innerText.includes("Lock BetiMusic")).click()`);
  await wait(400);
  await send("Network.emulateNetworkConditions",{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await navigate();
  assert.equal(await evaluate('return !document.querySelector(".track-row") && document.body.innerText.includes("PIN to unlock")'),true);
  await evaluate('for(const key of "1234") window.dispatchEvent(new KeyboardEvent("keydown",{key}))');
  await wait(1300);
  assert.equal(await evaluate('return !!document.querySelector(".track-row")'),true);
  console.log("offline lock, reconnect with a live session and explicit PIN unlock OK");
  unlocked=false;
  await navigate();
  assert.equal(await evaluate('return !document.querySelector(".track-row") && document.body.innerText.includes("PIN to unlock")'),true);
  assert.equal(requests.length,2);
  await send("Network.emulateNetworkConditions",{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await navigate();
  assert.equal(await evaluate('return !document.querySelector(".track-row") && document.body.innerText.includes("PIN to unlock")'),true);
  console.log("offline shell fails closed at PIN");
  await send("Network.emulateNetworkConditions",{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  console.log("production UI playback, storage panel and locked session OK");
  unlocked=true;
  await send("Page.navigate",{url:origin+"/"});
  await wait(1800);
  await evaluate("await a.removeTrackOffline(t.id)");
  await navigate();
  const baseline=requests.length;
  await evaluate('document.querySelector(".track-row button").click()');
  await wait(1400);
  assert.deepEqual(await badges(),["Streaming","Streaming"]);
  await evaluate('document.querySelector(".track-row button").click()');
  await wait(800);
  assert.deepEqual(await badges(),["Cached","Cached"]);
  assert.equal(requests.length,baseline+1);
  await evaluate(`document.querySelector('[aria-label="Expand Dynamic Island"]').click()`);
  await wait(600);
  assert.equal(await evaluate('return [...document.querySelectorAll("[data-playback-source]")].filter(el=>el.offsetWidth && el.textContent.trim()==="Cached").length>=2'),true);
  console.log("Offline, Streaming and Cached on the playing row and Island, expanded cache badge OK");
} finally {
  await close();
  server.close();
  rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
