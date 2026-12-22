"use client";

import { useEffect, useState } from "react";
import { cleanup, entries } from "@/lib/mediaStore";
import { configure, diagnostics, limits, MiB, modes, preferences, quota, resetStats, type Preferences } from "@/lib/mediaPolicy";

function bytes(n: number) {
  if (n < 1024) return n + " B";
  if (n < MiB) return (n / 1024).toFixed(1) + " KiB";
  return (n / MiB).toFixed(1) + " MiB";
}
async function snapshot() {
  const [rows, space, persistent] = await Promise.all([entries(), quota(), navigator.storage?.persisted?.()]);
  const sum = (kind?: string) => rows.reduce((n, e) => !kind || e.kind === kind ? n + e.size : n, 0);
  return { rows, space, persistent, sum, stats: diagnostics() };
}

const descriptions = {
  Normal: "Prepare the next song when gapless playback is enabled.",
  Balanced: "Preload only local songs. Stream on demand.",
  "Data Saver": "No speculative preload or automatic favorite downloads.",
  "Offline Only": "Block new cloud audio and downloads. The saved songs filter only changes the list.",
};
export function StorageCacheSettings() {
  const [p, setP] = useState(preferences);
  const [data, setData] = useState<Awaited<ReturnType<typeof snapshot>>>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () => snapshot().then(v => { if (active) setData(v); })
      .catch(() => { if (active) setNote("Storage unavailable. Streaming remains available."); });
    void refresh();
    const id = setInterval(refresh, 5000);
    return () => { active = false; clearInterval(id); };
  }, []);
  async function run(action: () => Promise<string>) {
    setBusy(true);
    try { setNote(await action()); setData(await snapshot()); }
    catch { setNote("Storage operation failed. Check browser permissions and space."); }
    finally { setBusy(false); }
  }
  function change(patch: Partial<Preferences>) {
    const next = { ...p, ...patch };
    void run(async () => {
      configure(next);
      setP(next);
      if (patch.limit) await cleanup();
      return "Saved. Active playback continues.";
    });
  }
  const label = "flex items-center justify-between gap-2 flex-wrap";
  const control = "rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-3 py-2 text-inherit";
  const s = data?.stats;
  const hits = s ? s.permanent + s.temporary : 0;
  const total = hits + (s?.misses || 0);
  return <div role="tabpanel" id="settings-panel-storage" aria-labelledby="settings-tab-storage" className="space-y-4 text-sm">
    <h3 className="text-base font-bold">Storage &amp; Cache</h3>
    <fieldset disabled={busy} className="space-y-3">
      <label className={label}>Automatic audio cache
        <input type="checkbox" checked={p.automatic} onChange={e => change({automatic:e.target.checked})} />
      </label>
      <label className={label}>Temporary limit
        <select className={control} value={p.limit} onChange={e => change({limit:Number(e.target.value)})}>
          {limits.map(n => <option key={n} value={n}>{n < 1024 ? n + " MiB" : n / 1024 + " GiB"}</option>)}
        </select>
      </label>
      <label className={label}>Bandwidth mode
        <select className={control} value={p.mode} onChange={e => change({mode:e.target.value as Preferences["mode"]})}>
          {modes.map(m => <option key={m}>{m}</option>)}
        </select>
      </label>
      <p className="text-xs opacity-80">{descriptions[p.mode]}</p>
    </fieldset>
    {!data && !note && <p>Checking device storage…</p>}
    {data && s && <div className="rounded-2xl border border-[var(--hairline)] p-4 space-y-2">
      <strong className={label}>Stored media <span>{bytes(data.sum())}</span></strong>
      {!data.rows.length && <p>No media stored yet.</p>}
      <progress className="w-full" aria-label="Temporary cache usage" value={data.sum("temporary")} max={p.limit * MiB} />
      {(["temporary","permanent","cover"] as const).map(k => <div key={k} className={label}>
        <span>{{temporary:"Temporary audio",permanent:"Saved offline",cover:"Artwork (50 MiB limit)"}[k]} · {data.rows.filter(e => e.kind === k).length}</span>
        {bytes(data.sum(k))}
      </div>)}
      {data.space.free !== null && <p className="text-xs">Estimated origin space left · {bytes(data.space.free)}
        {data.space.free < data.space.reserve + 50 * MiB && " · Low space. Automatic writes may pause."}</p>}
      <hr className="opacity-20" />
      <strong className={label}>Playback hit rate <span>{total ? Math.round(100 * hits / total) + "%" : "—"}</span></strong>
      <p className="text-xs">{s.temporary} temporary · {s.permanent} saved · {s.misses} misses</p>
      <div className={label}>Observed audio payload <span>{bytes(s.audio)}</span></div>
      <div className={label}>Observed artwork payload <span>{bytes(s.cover)}</span></div>
      <div className={label}>Estimated transfer avoided <span>{bytes(s.avoided)}</span></div>
      <p className="text-xs opacity-80">Partial client measurements. Vercel billing may differ.</p>
      <p className="text-xs">{s.writes} writes · {s.failures} failed · {s.evictions} evicted</p>
      {s.cleanup > 0 && <p className="text-xs">Last cleanup · {new Date(s.cleanup).toLocaleString()}</p>}
    </div>}
    <p role="status">{note}</p>
    <fieldset disabled={busy} className="flex flex-wrap gap-2 text-xs">
      <button className={control} type="button" onClick={() => {
        if (confirm("Clear temporary audio and artwork? Saved songs stay. Active audio is removed after playback.")) {
          void run(async () => bytes(await cleanup(true)) + " reclaimed now.");
        }
      }}>Clear Temporary Cache</button>
      <button className={control} type="button" onClick={() => {
        if (confirm("Reset cache counters only?")) void run(async () => { resetStats(); return "Statistics reset."; });
      }}>Reset Cache Statistics</button>
      {data?.persistent === false && !asked && <button className={control} type="button" onClick={() => {
        setAsked(true);
        void run(async () => await navigator.storage.persist() ? "Persistent storage granted." : "Browser declined persistence.");
      }}>Request persistent storage</button>}
    </fieldset>
  </div>;
}
