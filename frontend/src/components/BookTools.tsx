import { useEffect, useRef, useState } from "react";
import { api, ApiError, type LongDetail } from "../lib/api";
import { useLong } from "../lib/longStore";
import { comma } from "../lib/fmt";
import { useUI } from "../store";
import { Button } from "./ui";

const mmss = (s: number) => {
  const m = Math.floor(s / 60);
  return String(m).padStart(2, "0") + ":" + (s - m * 60).toFixed(1).padStart(4, "0").replace(".", ",");
};

/* ---------------------------------------------------------------- Kitap import (mp3 + tekst) */
export function ImportBookForm() {
  const toast = useUI((s) => s.toast);
  const close = useUI((s) => s.closeModal);
  const [audio, setAudio] = useState<File | null>(null);
  const [textFile, setTextFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const ok = !!audio && (!!textFile || text.trim().length >= 20);

  const run = async () => {
    if (!audio) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("audio", audio);
      if (textFile) fd.append("text_file", textFile);
      fd.append("text", text);
      fd.append("title", title || audio.name.replace(/\.[^.]+$/, ""));
      const r = await fetch("/api/long/import", { method: "POST", body: fd });
      if (!r.ok) throw new ApiError(r.status, (await r.json()).detail ?? r.statusText);
      const j = await r.json() as { id: number; name: string; duration: number };
      await useLong.getState().fetch();
      useLong.getState().select(j.id);
      toast(`${j.name}: ${comma(j.duration / 60, 1)} min ses import edildi — indi başyny/soňuny kesip «Deňleşdirmä iber» basyň`, "good");
      close();
    } catch (e) { toast((e as Error).message, "bad"); }
    setBusy(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <span className="sub lh">Taýýar sesli kitaby (mp3, wav, flac, ogg, m4a…) we şol sesiň teksti bilen goşuň. Ses mono 16 bit WAV-a öwrülip <b>long/</b> papkasyna goýulýar; asyl faýl <b>sources/audio/</b> içinde galýar.</span>
      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>Ses faýly
        <input type="file" accept="audio/*,.mp3,.m4a,.aac,.flac,.ogg,.opus,.wav" onChange={(e) => { const f = e.target.files?.[0] ?? null; setAudio(f); if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, "")); }} />
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>Tekst faýly (.txt ýa-da .pdf)
        <input type="file" accept=".txt,.pdf,text/plain,application/pdf" onChange={(e) => setTextFile(e.target.files?.[0] ?? null)} />
      </label>
      {!textFile ? (
        <textarea className="input" aria-label="Tekst" rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder="ýa-da tekst şu ýere ýelmeň…" style={{ height: "auto", padding: 10, resize: "vertical", lineHeight: 1.5 }} />
      ) : null}
      <input className="input" aria-label="Bap ady" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bap ady" />
      <span className="sub lh">Tekst sesde aýdylýan zat bilen birme-bir gabat gelmeli. Kitabyň aýdylmadyk başlygy/sahypa belgileri bolsa, import edeniňizden soň «tekst» redaktorynda (E) aýyryň. Sesiň giriş/çykyş bölegini bolsa indiki ädimde «Sesi kes» bilen aýyrarsyňyz.</span>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
        <Button variant="outline" onClick={close} disabled={busy}>Ýatyr</Button>
        <Button variant="primary" disabled={!ok || busy} onClick={run}>{busy ? "Işlenýär…" : "Import et"}</Button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Sesi kes (baş / soň) */
function Edge({ id, a, b, value, onPick, kind }: { id: number; a: number; b: number; value: number; onPick: (t: number) => void; kind: "head" | "tail" }) {
  const [peaks, setPeaks] = useState<number[]>([]);
  useEffect(() => {
    let off = false;
    void api.get<{ peaks: number[] }>(`/api/long/${id}/peaks?start=${a}&end=${b}&n=240`).then((r) => { if (!off) setPeaks(r.peaks); }).catch(() => {});
    return () => { off = true; };
  }, [id, a, b]);
  const x = Math.max(0, Math.min(1, (value - a) / Math.max(0.001, b - a)));
  const pick = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onPick(Math.round((a + ((e.clientX - r.left) / r.width) * (b - a)) * 10) / 10);
  };
  return (
    <div onClick={pick} role="slider" aria-label={kind === "head" ? "Başlangyç nokady" : "Soňky nokat"} aria-valuenow={value} style={{ position: "relative", height: 84, display: "flex", alignItems: "center", gap: 1, cursor: "crosshair", background: "var(--surface-2)", borderRadius: "var(--r-md)", border: "1px solid var(--border-3)", overflow: "hidden", padding: "0 2px" }}>
      {peaks.map((p, i) => <span key={i} style={{ flex: 1, minWidth: 1, height: `${Math.max(3, p * 100)}%`, background: "var(--muted-2)", borderRadius: 1 }} />)}
      <div style={{ position: "absolute", top: 0, bottom: 0, left: kind === "head" ? 0 : `${x * 100}%`, width: kind === "head" ? `${x * 100}%` : `${(1 - x) * 100}%`, background: "rgba(255,94,77,0.28)", pointerEvents: "none" }} />
      <div style={{ position: "absolute", top: 0, bottom: 0, left: `${x * 100}%`, width: 2, background: "var(--rec)", pointerEvents: "none" }} />
    </div>
  );
}

export function TrimForm({ d }: { d: LongDetail }) {
  const toast = useUI((s) => s.toast);
  const close = useUI((s) => s.closeModal);
  const total = d.duration;
  const [win, setWin] = useState(Math.min(120, Math.max(30, Math.ceil(total))));
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(Math.round(total * 10) / 10);
  const [busy, setBusy] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const stopAt = useRef(0);
  const kept = Math.max(0, end - start);
  const changed = start > 0.05 || end < total - 0.05;
  const valid = kept >= 1 && end <= total + 0.05 && start >= 0;

  useEffect(() => () => { audio.current?.pause(); }, []);
  const play = (from: number, to: number) => {
    const el = audio.current; if (!el) return;
    stopAt.current = Math.min(total, to);
    el.currentTime = Math.max(0, from);
    void el.play();
  };
  const onTime = () => { const el = audio.current; if (el && stopAt.current && el.currentTime >= stopAt.current) { el.pause(); stopAt.current = 0; } };

  const run = async () => {
    setBusy(true);
    try {
      await api.post(`/api/long/${d.id}/trim`, { start, end: end >= total - 0.05 ? 0 : end });
      toast(`${d.name}: ses kesildi (${comma(kept, 1)} sek galdy). Asyl nusga long/.orig/ içinde.`, "good");
      await useLong.getState().fetch(); await useLong.getState().fetchDetail();
      close();
    } catch (e) { toast((e as Error).message, "bad"); }
    setBusy(false);
  };

  const num = (label: string, v: number, set: (n: number) => void) => (
    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>{label}
      <input className="input mono" type="number" step={0.1} min={0} max={total} value={v} style={{ width: 110 }} onChange={(e) => set(Math.max(0, Math.min(total, Number(e.target.value) || 0)))} />
      <span className="mono sub">{mmss(v)}</span>
    </label>
  );
  const headA = 0, headB = Math.min(total, win);
  const tailA = Math.max(0, total - win), tailB = total;

  return (
    <div className="wide-modal" style={{ display: "flex", flexDirection: "column", gap: 14, width: "min(720px, 86vw)" }}>
      <audio ref={audio} src={`/audio/long/${d.id}`} preload="metadata" onTimeUpdate={onTime} />
      <span className="sub lh">Sesli kitabyň <b>başyndaky</b> (tanyşdyryş, mazmun, mysal: «bu kitaby … okaýar») we <b>soňundaky</b> (reklama, minnetdarlyk) ýat ses böleklerini aýryň. Dalga formasynda basyp nokady goýuň ýa-da sanlary ýazyň; diňläp barlaň. Gyzyl bölek aýrylýar. Asyl faýl <b>long/.orig/</b> içine nusgalanýar.</span>
      <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
        <span>Dalga penjiresi:</span>
        {[30, 120, 600].map((w) => (
          <button key={w} type="button" className={"btn btn-sm " + (win === w ? "btn-primary" : "btn-outline")} onClick={() => setWin(w)}>{w >= 60 ? `${w / 60} min` : `${w} sek`}</button>
        ))}
        <span className="sub" style={{ marginLeft: "auto" }}>Jemi uzynlyk: <b className="mono">{mmss(total)}</b></span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <b style={{ fontSize: 13 }}>Baş · {mmss(headA)} – {mmss(headB)}</b>
        <Edge id={d.id} a={headA} b={headB} value={Math.min(start, headB)} onPick={(t) => setStart(Math.min(t, Math.max(0, end - 1)))} kind="head" />
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {num("Başlangyç (sek)", start, (n) => setStart(Math.min(n, Math.max(0, end - 1))))}
          <Button variant="outline" size="sm" onClick={() => play(Math.max(0, start - 8), start)}>▶ Aýrylýan (soňky 8 sek)</Button>
          <Button variant="outline" size="sm" onClick={() => play(start, start + 10)}>▶ Galýan (ilkinji 10 sek)</Button>
          <Button variant="ghost" size="sm" onClick={() => audio.current?.pause()}>■ Dur</Button>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <b style={{ fontSize: 13 }}>Soň · {mmss(tailA)} – {mmss(tailB)}</b>
        <Edge id={d.id} a={tailA} b={tailB} value={Math.max(end, tailA)} onPick={(t) => setEnd(Math.max(t, start + 1))} kind="tail" />
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {num("Soňy (sek)", end, (n) => setEnd(Math.max(n, start + 1)))}
          <Button variant="outline" size="sm" onClick={() => play(Math.max(0, end - 10), end)}>▶ Galýan (soňky 10 sek)</Button>
          <Button variant="outline" size="sm" onClick={() => play(end, end + 8)}>▶ Aýrylýan (ilkinji 8 sek)</Button>
          <Button variant="ghost" size="sm" onClick={() => setEnd(Math.round(total * 10) / 10)}>Ahyryna çenli</Button>
        </div>
      </div>

      <span className="sub lh" style={{ color: changed ? "var(--text-3)" : undefined }}>
        {changed ? <>Galýar: <b className="mono">{mmss(start)} – {mmss(end)}</b> ({comma(kept, 1)} sek). Aýrylýar: baş <b>{comma(start, 1)}</b> sek, soň <b>{comma(Math.max(0, total - end), 1)}</b> sek.</> : "Entek üýtgeşme ýok."}
        {" "}Kesilenden soň bap «deňleşdirmä garaşýar» ýagdaýyna gaýdýar.
      </span>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
        <Button variant="outline" onClick={close} disabled={busy}>Ýatyr</Button>
        <Button variant="primary" disabled={!changed || !valid || busy} onClick={run}>{busy ? "Kesilýär…" : "Kes we ýatda sakla"}</Button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Tekst we at redaktory */
export function EditBookForm({ d }: { d: LongDetail }) {
  const toast = useUI((s) => s.toast);
  const close = useUI((s) => s.closeModal);
  const [title, setTitle] = useState(d.title);
  const [text, setText] = useState(d.text);
  const save = async () => {
    try {
      await api.patch(`/api/long/${d.id}`, { title, text });
      toast("Kitap teksti ýatda saklandy (hizalama täzeden gerek bolup biler)", "good");
      await useLong.getState().fetch();
      close();
    } catch (e) { toast((e as Error).message, "bad"); }
  };
  return (
    <div className="wide-modal" style={{ display: "flex", flexDirection: "column", gap: 12, width: "min(720px, 86vw)" }}>
      <input className="input" aria-label="Kitap ady" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea className="input" aria-label="Kitap teksti" rows={18} value={text} onChange={(e) => setText(e.target.value)} style={{ height: "auto", padding: 12, lineHeight: 1.6, resize: "vertical", width: "100%", fontSize: 14 }} />
      <span className="sub lh">Tekst sesde aýdylýan zat bilen birme-bir gabat gelmeli: sesde aýdylmaýan başlyk, sahypa belgisi, çykyş ýazgylaryny aýryň. Paragraflar boş setir bilen aýrylýar. Tekst üýtgese, öňki hizalama ýatyrylýar.</span>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
        <Button variant="outline" onClick={close}>Ýatyr</Button>
        <Button variant="primary" onClick={save}>Ýatda sakla</Button>
      </div>
    </div>
  );
}
