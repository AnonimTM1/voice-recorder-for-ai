import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Shell, useTick } from "../components/Shell";
import { Icon } from "../components/Icon";
import { Button, EmptyState, Kbd, LevelMeter, Segmented, Switch } from "../components/ui";
import { comma, db as fdb, fmtN, fmtT, levelColor } from "../lib/fmt";
import { useUI } from "../store";
import { useLevel, useMic, useSettings } from "../audio/mic";
import { engine, type Captured } from "../audio/engine";
import { encodeWav } from "../audio/wav";
import { api, ApiError } from "../lib/api";
import { onEvent } from "../lib/live";
import { useSession } from "../lib/session";

type Phase = "ready" | "recording" | "review";
interface Sentence { id: number | null; text: string; original: string; edited: boolean; page: number }
interface Summary {
  source: { id: number; filename: string; pages: number; extracted: number } | null;
  kept: number; removed: { length: number; numbers: number; non_latin: number; recorded: number };
  recorded: number; skipped: number; remaining: number; position: number;
}
interface Analysis {
  duration: number; orig_duration: number; trim_lead: number; trim_tail: number; speech_found: boolean;
  peak_db: number; rms_db: number; noise_db: number | null; clip_events: number; lead_silence: number; tail_silence: number;
  quality: "ok" | "warn" | "bad"; reasons: { sev: string; text: string; code: string }[]; peaks: number[];
}

const N = 120;
const WINDOW_S = 6.2;
const tone = {
  good: ["var(--good-bg)", "var(--good-bd)", "var(--good-soft)"],
  warn: ["var(--warn-bg)", "var(--warn-bd)", "var(--warn)"],
  bad: ["var(--bad-bg)", "var(--bad-bd)", "var(--rec-soft)"],
};

export function SozlemYazgysy() {
  const toast = useUI((s) => s.toast);
  const go = useUI((s) => s.go);
  const retakeId = useUI((s) => s.variant.tekrar);
  const s = useSettings((x) => x.s);
  const patch = useSettings((x) => x.patch);
  const micStatus = useMic((m) => m.status);
  const lostInfo = useMic((m) => m.lostInfo);
  const reopenMic = useMic((m) => m.reopen);
  const lvl = useLevel();
  const session = useSession();
  const micOk = !["lost", "none", "denied", "error"].includes(micStatus);
  const live = micStatus === "live";

  const [summary, setSummary] = useState<Summary | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [queue, setQueue] = useState<Sentence[]>([]);
  const [phase, setPhase] = useState<Phase>("ready");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [el, setEl] = useState(0);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [retake, setRetake] = useState<{ id: number; file: string } | null>(null);
  const cap = useRef<Captured | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const live_peaks = useRef<number[]>([]);
  const rec = phase === "recording";
  const review = phase === "review";
  const ready = phase === "ready";

  const mode = (s?.sentence_mode as "random" | "seq") ?? "random";
  const cur = queue[0];
  const next = queue[1];
  const t = useTick(100, rec || ready);

  // ------------------------------------------------------------ maglumat
  const fetchSummary = useCallback(async () => {
    try { setSummary(await api.get<Summary>("/api/sources/summary")); } catch { /* taslama ýok */ }
  }, []);
  const refill = useCallback(async (keep: Sentence[] = []) => {
    const ex = keep.map((x) => x.id).filter((x) => x != null).join(",");
    try {
      const r = await api.get<{ items: Sentence[] }>(`/api/sentences/pick?n=${2 - keep.length}&mode=${mode}&exclude=${ex}`);
      setQueue([...keep, ...r.items]);
    } catch { /* */ }
    setLoaded(true);
  }, [mode]);

  useEffect(() => { void fetchSummary(); }, [fetchSummary]);
  useEffect(() => onEvent("sentences.changed", () => void fetchSummary()), [fetchSummary]);
  // retake: Veri Seti-den «Täzeden ýaz»
  useEffect(() => {
    if (!retakeId) { setRetake(null); return; }
    api.get<{ id: number; file: string; text: string | null }>(`/api/clips/${retakeId}`).then((c) => {
      setRetake({ id: c.id, file: c.file });
      setQueue([{ id: null, text: c.text ?? "", original: c.text ?? "", edited: false, page: 0 }]);
      setLoaded(true);
    }).catch(() => toast("Klip tapylmady", "bad"));
  }, [retakeId, toast]);
  // süzgüç / tertip üýtgände nobaty täzele
  const fkey = s ? `${s.filter_min_words}|${s.filter_max_words}|${s.filter_no_numbers}|${s.filter_dedup}|${s.sentence_mode}` : "";
  useEffect(() => {
    if (!s || retakeId) return;
    const id = setTimeout(() => { void fetchSummary(); void refill([]); }, 600);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fkey, summary?.source?.id, retakeId]);

  // ------------------------------------------------------------ PDF
  const uploadFile = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await fetch("/api/sources", { method: "POST", body: fd });
      if (!r.ok) throw new ApiError(r.status, (await r.json()).detail ?? r.statusText);
      const sm: Summary = await r.json();
      setSummary(sm);
      toast(`${file.name}: ${fmtN(sm.source!.extracted)} sözlem çykaryldy`, "good");
      await refill([]);
    } catch (e) { toast((e as Error).message, "bad"); }
    setUploading(false);
  };
  useEffect(() => {
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
    const drop = (e: DragEvent) => { const f = e.dataTransfer?.files?.[0]; if (f) { e.preventDefault(); void uploadFile(f); } };
    window.addEventListener("dragover", over); window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("drop", drop); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------------------------ ýazgy
  const stopRef = useRef<() => void>(() => {});
  const startRec = () => {
    if (!live || !cur || busy) return;
    audioRef.current?.pause();
    live_peaks.current = [];
    setEl(0); setAnalysis(null); setEditing(false);
    engine.resetClip();
    engine.startCapture();
    setPhase("recording");
  };

  // ýazga alýarka: blok-blok peaks, awtomatik duruzmak
  useEffect(() => {
    if (!rec || !s) return;
    const sr = engine.sampleRate || 44100;
    const blockS = 1024 / sr;
    let blocks = 0, speech = false, silent = 0;
    const off = engine.onBlock((rms, peak) => {
      live_peaks.current.push(peak);
      blocks++;
      setEl(blocks * blockS);
      if (!s.auto_stop) return;
      if (rms > s.silence_threshold_db) { speech = true; silent = 0; }
      else if (speech) {
        silent += blockS;
        if (silent >= s.silence_hold_s) stopRef.current();
      }
    });
    return off;
  }, [rec, s?.auto_stop, s?.silence_threshold_db, s?.silence_hold_s]); // eslint-disable-line react-hooks/exhaustive-deps

  const stopRec = useCallback(async () => {
    if (!engine.isCapturing) return;
    const c = engine.stopCapture();
    cap.current = c;
    setPhase("review");
    if (!c.channels[0].length) { setAnalysis(null); return; }
    setBusy(true);
    try {
      const wav = encodeWav(c.channels, c.sampleRate, s?.bit_depth ?? "16");
      const r = await fetch("/api/record/analyze", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: wav });
      if (!r.ok) throw new Error((await r.json()).detail);
      setAnalysis(await r.json());
    } catch (e) { toast("Barlag başa barmady: " + (e as Error).message, "bad"); }
    setBusy(false);
  }, [s?.bit_depth, toast]);
  stopRef.current = () => void stopRec();

  // mikrofon ýazgy wagtynda kesilse
  useEffect(() => {
    if (rec && !micOk) { setPhase("ready"); setEl(0); }
  }, [micOk, rec]);

  const play = () => {
    const c = cap.current;
    if (!c || !analysis) return;
    if (audioRef.current && !audioRef.current.paused) { audioRef.current.pause(); return; }
    const a0 = Math.round(analysis.trim_lead * c.sampleRate), b0 = c.channels[0].length - Math.round(analysis.trim_tail * c.sampleRate);
    const wav = encodeWav(c.channels.map((ch) => ch.subarray(a0, b0)), c.sampleRate, "16");
    const au = new Audio(URL.createObjectURL(new Blob([wav], { type: "audio/wav" })));
    audioRef.current = au;
    void au.play();
  };

  const advance = async (consumed: boolean) => {
    const rest = queue.slice(1);
    setPhase("ready"); setAnalysis(null); cap.current = null; setEl(0); live_peaks.current = [];
    if (retake) { go("toplum"); return; }
    setQueue(rest);
    await refill(rest);
    void consumed;
  };

  const accept = async () => {
    if (!review || !analysis || !cap.current || !cur || busy) return;
    if (!analysis.speech_found) return toast("Ýazgyda ses tapylmady", "warn");
    setBusy(true);
    try {
      const wav = encodeWav(cap.current.channels, cap.current.sampleRate, s?.bit_depth ?? "16");
      const q = new URLSearchParams();
      if (cur.id != null) q.set("sentence_id", String(cur.id));
      if (retake) { q.set("replace_clip_id", String(retake.id)); q.set("text", cur.text); }
      const r = await fetch("/api/record/accept?" + q, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: wav });
      if (!r.ok) throw new Error((await r.json()).detail);
      const out = await r.json();
      const bad = analysis.quality !== "ok";
      session.add(bad ? "wrn" : "acc", out.clip.duration, { id: "#" + String(out.clip.id), d: comma(out.clip.duration, 1) + " sek", s: bad ? "warn" : "good", txt: bad ? analysis.reasons[0]?.text ?? "Duýduryş bilen" : "Kabul edildi" });
      toast(`${out.clip.file} saklandy · ${comma(out.clip.duration, 1)} sek`, bad ? "warn" : "good");
      setSummary(out.summary);
      await advance(true);
    } catch (e) { toast((e as Error).message, "bad"); }
    setBusy(false);
  };
  const retry = () => { if (review && !busy) startRec(); };
  const skip = async () => {
    if (busy || rec || !cur) return;
    if (cur.id != null) {
      try { setSummary(await api.post<Summary>(`/api/sentences/${cur.id}/skip`)); } catch (e) { return toast((e as Error).message, "bad"); }
      session.add("skp");
    }
    await advance(false);
  };
  const startEdit = () => { if (ready && !editing && cur) { setEditing(true); setDraft(cur.text); } };
  const saveEdit = async () => {
    if (!cur) return;
    if (cur.id != null) {
      const resp = await fetch(`/api/sentences/${cur.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: draft }) });
      if (!resp.ok) return toast("Tekst saklanmady", "bad");
      const d: Sentence = await resp.json();
      setQueue((q) => [d, ...q.slice(1)]);
    } else setQueue((q) => [{ ...q[0], text: draft.trim(), edited: true }, ...q.slice(1)]);
    setEditing(false);
    toast("Sözlemiň teksti üýtgedildi", "good");
  };

  // gysga ýollar
  const toggleRec = () => { if (rec) void stopRec(); else if (ready) startRec(); };
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.ctrlKey && e.key.toLowerCase() === "o") { e.preventDefault(); fileRef.current?.click(); return; }
      if (tag === "INPUT" || tag === "TEXTAREA" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "Space") { e.preventDefault(); toggleRec(); }
      else if (e.key === "Enter") { e.preventDefault(); void accept(); }
      else if (e.key.toLowerCase() === "r") retry();
      else if (e.key === "ArrowRight") void skip();
      else if (e.key.toLowerCase() === "p") play();
      else if (e.key.toLowerCase() === "e") { e.preventDefault(); startEdit(); }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  });
  useEffect(() => () => { audioRef.current?.pause(); if (engine.isCapturing) engine.stopCapture(); }, []);

  // ------------------------------------------------------------ görnüş
  const words = cur ? cur.text.trim().split(/\s+/).filter(Boolean).length : 0;
  const bars = useMemo(() => {
    const out = Array.from({ length: N }, () => ({ h: 2, c: "var(--border-2)" }));
    if (rec) {
      const pk = live_peaks.current;
      const sr = engine.sampleRate || 44100;
      const blockS = 1024 / sr;
      const W = Math.max(WINDOW_S, el + 0.5);
      for (let i = 0; i < N; i++) {
        const a = Math.floor((i * W) / N / blockS), b = Math.max(a + 1, Math.floor(((i + 1) * W) / N / blockS));
        if (a >= pk.length) break;
        let m = 0;
        for (let k = a; k < Math.min(b, pk.length); k++) m = Math.max(m, pk[k]);
        out[i] = { h: Math.max(3, Math.round(4 + Math.sqrt(m) * 108)), c: i * W / N > el - 0.15 ? "var(--rec-soft)" : "var(--rec)" };
      }
    } else if (review && analysis) {
      for (let i = 0; i < N; i++) {
        const p = analysis.peaks[i] ?? 0;
        out[i] = { h: Math.max(3, Math.round(4 + Math.sqrt(p) * 108)), c: p >= 0.944 ? "var(--rec)" : i < 8 || i > N - 10 ? "var(--muted-4)" : "var(--text-2)" };
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec, review, analysis, el]);

  // dereje
  const rmsNow = live ? lvl.rmsDb : -60;
  const dbv = review && analysis ? analysis.rms_db : Math.max(-60, Math.min(-0.2, rmsNow));
  const peakV = review && analysis ? analysis.peak_db : live ? lvl.peakDb : null;
  const clip = review && analysis ? analysis.clip_events > 0 : live && lvl.peakDb >= -0.5;
  const clipOn = clip && (review || Math.floor(t / 2) % 2 === 0);
  const lc = levelColor(dbv, ready);
  let hint = "Otag ümsüm · fon sesi gowy", hintC = "var(--muted)";
  if (!micOk) { hint = "Signal ýok: mikrofon birikdirilmedik"; hintC = "var(--rec-soft)"; }
  else if (rec) {
    if (clip) { hint = "Klipping! Mikrofondan azajyk daşlaşyň ýa-da gazanjy azaldyň"; hintC = "var(--rec-soft)"; }
    else if (dbv < -24) { hint = "Dereje pes: mikrofona ýakynlaşyň ýa-da gazanjy artdyryň"; hintC = "var(--warn)"; }
    else { hint = "Dereje maksat zolagynda (−18 … −6 dB)"; hintC = "var(--good-soft)"; }
  } else if (review && analysis) {
    if (analysis.clip_events) { hint = `Iň ýokary ${fdb(analysis.peak_db)} dBFS (klipping)${analysis.rms_db < -24 ? " · ortaça dereje gaty pes" : ""}`; hintC = "var(--rec-soft)"; }
    else { hint = `Iň ýokary ${fdb(analysis.peak_db)} dB · ${analysis.rms_db < -24 ? "dereje pes" : "maksat zolagynda"}`; hintC = analysis.rms_db < -24 ? "var(--warn)" : "var(--good-soft)"; }
  } else if (live && rmsNow > -45) { hint = "Fon sesi ýokary: otagy ümsümleşdiriň"; hintC = "var(--warn)"; }

  // kalite çipleri (tasarymdaky 4 çip)
  const chips: { k: "good" | "warn" | "bad"; t: string }[] = [];
  if (analysis) {
    const has = (c: string) => analysis.reasons.find((r) => r.code === c);
    const sev = (r?: { sev: string }) => (r?.sev === "bad" ? "bad" : "warn") as "bad" | "warn";
    const dr = analysis.reasons.find((r) => ["too_short", "short", "long"].includes(r.code));
    chips.push(dr ? { k: sev(dr), t: dr.text } : { k: "good", t: `Uzynlyk kadaly · ${comma(analysis.duration, 1)} sek` });
    const cl = has("clipping");
    chips.push(cl ? { k: "bad", t: cl.text } : { k: "good", t: "Klipping ýok" });
    const lv = analysis.reasons.find((r) => r.code.startsWith("level"));
    chips.push(lv ? { k: sev(lv), t: lv.text } : { k: "good", t: `Dereje kadaly · ${fdb(analysis.rms_db, 0)} dB` });
    const nz = has("noise_high");
    chips.push(nz ? { k: "warn", t: nz.text } : { k: "good", t: `Fon sesi kadaly · ${analysis.noise_db == null ? "—" : fdb(analysis.noise_db, 0)} dB` });
    for (const code of ["lead_short", "tail_short"]) { const r = has(code); if (r) chips.push({ k: "warn", t: r.text }); }
    if (!analysis.speech_found) chips.push({ k: "bad", t: "Ses tapylmady" });
  }
  const bad = analysis?.quality === "bad" || (analysis != null && !analysis.speech_found);
  const nWarn = analysis?.reasons.filter((r) => r.sev === "warn").length ?? 0;
  const verdict = !analysis ? "" : bad
    ? "Netije: täzeden ýazmak maslahat berilýär. Klipping we pes ses TTS modeliniň hilini peseldýär."
    : nWarn ? `Netije: kabul edip bolýar · ${nWarn} duýduryş, ümsümlik eksportda awtomatik doldurylar.` : "Netije: kabul edip bolýar.";

  const total = summary?.kept ?? 0;
  const hasPdf = !!summary?.source || !!retake;
  const dim = (v: number) => (rec ? v : 1);
  const shortcuts: [string, string][] = [["Space", "Başla / sakla"], ["Enter", "Kabul et"], ["R", "Täzeden ýaz"], ["→", "Indiki / geç"], ["P", "Diňle"], ["E", "Teksti üýtget"]];
  const pos = (summary?.recorded ?? 0) + (summary?.skipped ?? 0) + 1;
  const rm = summary?.removed;
  const sessSince = new Date(session.start).toTimeString().slice(0, 5);
  const sessMin = Math.floor(session.seconds / 60) + ":" + String(Math.floor(session.seconds % 60)).padStart(2, "0");
  const accBg = bad ? "outline" : "good";
  const kbdAcc = bad ? undefined : { background: "rgba(0,0,0,0.12)", borderColor: "rgba(0,0,0,0.25)", color: "#08180f" };
  const kbdRt = bad ? { background: "rgba(0,0,0,0.06)", borderColor: "rgba(0,0,0,0.2)", color: "var(--bg)" } : undefined;

  return (
    <Shell title="Sözlem ýazgysy" dimNav={rec ? 0.28 : 1} dimTop={rec ? 0.45 : 1}>
      <input ref={fileRef} type="file" accept=".pdf,.txt,application/pdf,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadFile(f); e.target.value = ""; }} />
      {!micOk ? (
        <div role="alert" style={{ margin: "16px 40px 0", padding: "14px 18px", borderRadius: "var(--r-xl)", background: "rgba(255,94,77,0.1)", border: "1px solid var(--bad-bd)", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px 16px" }}>
          <span style={{ width: 36, height: 36, borderRadius: 9, background: "var(--rec-halo)", display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Icon name="micOff" size={18} stroke={2} color="var(--rec-soft)" /></span>
          <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: "var(--rec-soft)" }}>Mikrofon birikmesi kesildi</span>
            <span style={{ fontSize: 13, lineHeight: 1.5, color: "var(--text-3)" }}>
              {lostInfo?.label ? `${lostInfo.label} tapylmady. ` : "Mikrofon tapylmady. "}Ýazgy duruzyldy: soňky kabul edilen klip saklandy{lostInfo?.saved ? `, ýarym galan ýazgy trash/${lostInfo.saved} diýip halas edildi.` : "."}
            </span>
          </div>
          <Button variant="primary" style={{ height: 40, padding: "0 16px", borderRadius: "var(--r-md)" }} onClick={() => { void reopenMic(); toast("Mikrofon gözlenýär…"); }}>Täzeden barla</Button>
          <Button variant="outline" style={{ height: 40, padding: "0 14px", borderRadius: "var(--r-md)", borderColor: "var(--border-5)", fontWeight: 500 }} onClick={() => go("mikrofon")}>Mikrofon sazlamalary</Button>
        </div>
      ) : null}

      <div style={{ flex: 1, display: "flex", flexWrap: "wrap", minWidth: 0 }}>
        {hasPdf && loaded && !cur && !retake ? (
          <main style={{ flex: "999 1 560px", minWidth: 0, boxSizing: "border-box", padding: "32px 40px", display: "flex", flexDirection: "column" }}>
            <EmptyState icon={<Icon name="check" size={30} color="var(--good-soft)" stroke={2.2} />} title="Ähli sözlemler gutardy" text={`Süzgüçden geçen ${fmtN(total)} sözlemiň hemmesi ýazyldy ýa-da geçildi. Süzgüçleri üýtgediň ýa-da başga PDF ýükläň.`}>
              <Button variant="primary" style={{ height: 46, padding: "0 20px", fontSize: 15 }} onClick={() => fileRef.current?.click()}>Başga PDF ýükle</Button>
            </EmptyState>
          </main>
        ) : hasPdf ? (
          <main style={{ flex: "999 1 560px", minWidth: 0, boxSizing: "border-box", padding: "24px 40px 28px", display: "flex", flexDirection: "column", gap: 22 }}>
            {retake ? (
              <div style={{ padding: "10px 14px", borderRadius: "var(--r-lg)", background: "var(--warn-bg)", border: "1px solid var(--warn-bd)", fontSize: 13, color: "var(--warn)", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <Icon name="retry" size={15} stroke={2} />{retake.file} täzeden ýazylýar · kabul edilende öňki klip trash/clips/ papkasyna göçer
                <span style={{ flex: 1 }} /><Button variant="ghost" size="sm" onClick={() => go("toplum")}>Ýatyr</Button>
              </div>
            ) : null}
            <div className="fade" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, opacity: dim(0.35) }}>
              <Segmented label="Sözlem tertibi" value={mode} onChange={(v) => patch({ sentence_mode: v })} options={[{ value: "random", label: "Tötänleýin", icon: <Icon name="shuffle" size={14} stroke={2} /> }, { value: "seq", label: "Yzygiderli", icon: <Icon name="list" size={14} stroke={2} /> }]} />
              {!retake ? <span className="mono" style={{ fontSize: 13, color: "var(--text-4)" }}>Sözlem <span style={{ color: "var(--text)", fontWeight: 600 }}>{fmtN(Math.min(pos, Math.max(total, 1)))}</span> / {fmtN(total)}</span> : null}
              {summary?.source ? <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted)" }}><Icon name="file" size={14} stroke={2} />{summary.source.filename}{cur && cur.page ? ` · s. ${cur.page}` : ""}</span> : null}
            </div>

            <section aria-label="Okaljak sözlem" style={{ display: "flex", flexDirection: "column", gap: 18, paddingTop: 8 }}>
              <div className="fade" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, minHeight: 30, opacity: dim(0.35) }}>
                <span style={{ fontSize: 13, color: "var(--muted)" }}>{words} söz · garaşylýan wagt ≈ {comma(words * 0.42, 1)} sek</span>
                {ready && !editing && cur ? (
                  <button type="button" onClick={startEdit} style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 30, padding: "0 8px 0 10px", borderRadius: 7, border: "1px solid var(--border-2)", background: "transparent", color: "var(--text-3)", fontSize: 12, fontWeight: 500 }}>
                    <Icon name="edit" size={13} stroke={2} />Teksti üýtget<Kbd small>E</Kbd>
                  </button>
                ) : null}
                {cur?.edited ? <span style={{ height: 22, padding: "0 8px", borderRadius: 999, background: "var(--surface-4)", color: "var(--text-3)", fontSize: 11, fontWeight: 600, display: "inline-flex", alignItems: "center" }}>Tekst üýtgedildi</span> : null}
              </div>

              {!editing ? (
                <p style={{ margin: 0, maxWidth: 920, fontSize: 42, lineHeight: 1.36, fontWeight: 500, letterSpacing: "-0.015em", color: "var(--text-hi)", textWrap: "pretty" }}>{cur?.text ?? "…"}</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 920 }}>
                  <textarea aria-label="Sözlem teksti" rows={3} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} style={{ boxSizing: "border-box", width: "100%", padding: "14px 18px", borderRadius: "var(--r-xl)", border: "1px solid var(--muted-3)", background: "var(--surface-2)", color: "var(--text-hi)", fontSize: 34, lineHeight: 1.36, fontWeight: 500, resize: "vertical", outline: "none" }} />
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                    <Button variant="primary" style={{ height: 40, padding: "0 14px", borderRadius: "var(--r-md)" }} onClick={() => void saveEdit()}>Ýatda sakla</Button>
                    <Button variant="outline" style={{ height: 40, padding: "0 14px", borderRadius: "var(--r-md)", fontWeight: 500 }} onClick={() => setEditing(false)}>Ýatyr</Button>
                    <span className="sub">Üýtgetme diňe şu ýazgynyň tekstine degişli, asyl PDF üýtgemeýär.</span>
                  </div>
                </div>
              )}

              {!retake ? (
                <div className="fade" style={{ display: "flex", gap: 14, alignItems: "baseline", maxWidth: 920, paddingTop: 14, borderTop: "1px solid var(--border-soft)", opacity: dim(0.4) }}>
                  <span style={{ flex: "none", fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--muted-2)" }}>Indiki</span>
                  <p style={{ margin: 0, fontSize: 18, lineHeight: 1.5, color: "var(--muted-2)" }}>{next?.text ?? "—"}</p>
                </div>
              ) : null}
            </section>

            <section aria-label="Ses tolkuny we dereje" className="fade" style={{ padding: "18px 20px 16px", borderRadius: "var(--r-panel)", background: "var(--surface-2)", border: `1px solid ${rec ? "rgba(255,94,77,0.4)" : "var(--border)"}`, display: "flex", flexDirection: "column", gap: 14, transition: "border-color .3s" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <span className={`badge ${rec || !micOk ? "rec" : "idle"}`} style={{ gap: 8, background: rec ? "var(--rec-bg)" : !micOk ? "rgba(255,94,77,0.1)" : "#1c1e22" }}>
                  <span className="dot" style={{ background: rec || !micOk ? "var(--rec)" : review ? "var(--text)" : "var(--muted-2)", opacity: rec ? (Math.floor(t / 5) % 2 === 0 ? 1 : 0.25) : 1 }} />
                  {!micOk ? "MIKROFON ÝOK" : rec ? "ÝAZYLÝAR" : review ? "BARLAG" : "TAÝÝAR"}
                </span>
                <span className="mono" style={{ fontSize: 24, fontWeight: 500, color: rec ? "var(--rec-soft)" : review ? "var(--text)" : "var(--muted-2)" }}>{rec ? fmtT(el) : review && analysis ? fmtT(analysis.duration) : "00:00,0"}</span>
              </div>
              <div style={{ position: "relative", height: 116, display: "flex", alignItems: "center", gap: 2 }}>
                {bars.map((b, i) => <div key={i} style={{ flex: "1 1 0", minWidth: 2, height: b.h, borderRadius: 2, background: b.c }} />)}
                {ready && live && cur ? (
                  <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px", borderRadius: 8, background: "var(--surface-2)", fontSize: 13, color: "var(--text-4)" }}>Taýýar. Başlamak üçin<Kbd>Space</Kbd> basyň</span>
                  </div>
                ) : null}
                {review && busy && !analysis ? <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, color: "var(--text-4)" }}>Barlanýar…</span> : null}
              </div>
              {review && analysis ? (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 16px", fontSize: 12, color: "var(--muted)" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--muted-4)" }} />Awtomatik kesiljek ümsümlik: başy {comma(analysis.trim_lead, 2)} sek · soňy {comma(analysis.trim_tail, 2)} sek</span>
                  {analysis.clip_events ? <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--rec)" }} />Klipping nokatlary</span> : null}
                </div>
              ) : null}
              <div style={{ display: "flex", alignItems: "flex-start", gap: 14, paddingTop: 4 }}>
                <span style={{ flex: "none", width: 64, paddingTop: 1, fontSize: 12, color: "var(--muted)" }}>{rec ? "Giriş" : review ? "Ortaça" : "Fon sesi"}</span>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  <LevelMeter db={dbv} peakDb={peakV} showScale idle={ready} />
                  <span style={{ fontSize: 12, color: hintC }}>{hint}</span>
                </div>
                <span className="mono" style={{ flex: "none", width: 68, textAlign: "right", fontSize: 13, fontWeight: 500, color: lc === "var(--muted-2)" ? "var(--text-4)" : lc }}>{micOk ? fdb(dbv) : "—"} dB</span>
                <span aria-label="Klipping görkezijisi" className="mono" style={{ flex: "none", height: 22, padding: "0 8px", borderRadius: 5, display: "inline-flex", alignItems: "center", fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", background: clipOn ? "var(--rec)" : "var(--surface-3)", color: clipOn ? "#1a0705" : "var(--muted-2)", border: `1px solid ${clipOn ? "var(--rec)" : "var(--border-2)"}` }}>CLIP</span>
              </div>
            </section>

            {ready ? (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "20px 28px", paddingTop: 4 }}>
                <button type="button" aria-label="Ýazga başla" disabled={!live || !cur} onClick={startRec} style={{ width: 88, height: 88, flex: "none", borderRadius: "50%", border: `3px solid ${live && cur ? "var(--rec)" : "var(--border-5)"}`, background: "transparent", padding: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ width: 62, height: 62, borderRadius: "50%", background: live && cur ? "var(--rec)" : "var(--border-2)" }} />
                </button>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 200 }}>
                  <span style={{ fontSize: 17, fontWeight: 600 }}>{micOk ? "Ýazga başla" : "Mikrofon birikdirilmedik"}</span>
                  {live ? <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted)" }}>ýa-da<Kbd>Space</Kbd> basyň</span> : <span style={{ fontSize: 13, color: "var(--muted)" }}>Mikrofon birikdirilenden soň ýazgy açylar</span>}
                </div>
              </div>
            ) : null}

            {rec ? (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "20px 28px", paddingTop: 4 }}>
                <button type="button" aria-label="Ýazgyny sakla" onClick={() => void stopRec()} style={{ width: 88, height: 88, flex: "none", borderRadius: "50%", border: "none", background: "var(--rec)", boxShadow: `0 0 0 ${Math.round(6 + 6 * Math.abs(Math.sin(t * 0.25)))}px var(--rec-halo)`, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", transition: "box-shadow .1s linear" }}>
                  <span style={{ width: 28, height: 28, borderRadius: 6, background: "#fff" }} />
                </button>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 200 }}>
                  <span style={{ fontSize: 17, fontWeight: 600 }}>Sakla we barla</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted)" }}><Kbd>Space</Kbd> · {s?.auto_stop ? `ümsümlikden soň (${comma(s.silence_hold_s, 1)} sek) özi saklanar` : "ýazgy awtomatik barlaga geçer"}</span>
                </div>
              </div>
            ) : null}

            {review ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  <span style={{ marginRight: 4, fontSize: 13, color: "var(--text-4)" }}>Awtomatik barlag</span>
                  {chips.map((q) => (
                    <span key={q.t} style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 28, padding: "0 11px", borderRadius: 999, background: tone[q.k][0], border: `1px solid ${tone[q.k][1]}`, color: tone[q.k][2], fontSize: 12, fontWeight: 500 }}>
                      <Icon name={q.k === "good" ? "check" : q.k === "warn" ? "warn" : "x"} size={13} stroke={q.k === "warn" ? 2.2 : 2.4} />{q.t}
                    </span>
                  ))}
                  {!analysis ? <span style={{ fontSize: 12, color: "var(--muted)" }}>Barlanýar…</span> : null}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                  <Button variant={accBg} size="lg" kbd="Enter" kbdStyle={kbdAcc} disabled={busy || !analysis} onClick={() => void accept()}><Icon name="check" size={16} stroke={2.4} />Kabul et</Button>
                  <Button variant={bad ? "primary" : "outline"} size="lg" kbd="R" kbdStyle={kbdRt} disabled={busy} onClick={retry}><Icon name="retry" size={16} stroke={2.2} />Täzeden ýaz</Button>
                  <Button variant="outline" size="lg" kbd="P" style={{ fontWeight: 500, padding: "0 14px 0 16px" }} disabled={!analysis} onClick={play}><Icon name="play" size={14} />Diňle</Button>
                  <span style={{ flex: "1 1 0" }} />
                  <Button variant="ghost" size="lg" kbd="→" style={{ padding: "0 14px" }} disabled={busy} onClick={() => void skip()}>Geç</Button>
                </div>
                {verdict ? <span style={{ fontSize: 13, color: bad ? "var(--rec-soft)" : "var(--text-4)" }}>{verdict}</span> : null}
              </div>
            ) : null}

            <div className="fade" style={{ marginTop: "auto", display: "flex", flexWrap: "wrap", gap: "10px 22px", paddingTop: 16, borderTop: "1px solid var(--border-soft)", fontSize: 12, color: "var(--muted)", opacity: dim(0.55) }}>
              {shortcuts.map(([kk, l]) => <span key={kk} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Kbd>{kk}</Kbd>{l}</span>)}
            </div>
          </main>
        ) : (
          <main style={{ flex: "999 1 560px", minWidth: 0, boxSizing: "border-box", padding: "32px 40px", display: "flex", flexDirection: "column" }}>
            <EmptyState icon={<Icon name="upload" size={30} color="var(--text)" />} title={uploading ? "PDF işlenýär…" : "PDF faýlyny şu ýere süýräp taşlaň"} text="Ses Ýazgy kitapdan sözlemleri awtomatik çykarar, gaty gysga ýa-da uzyn sözlemleri süzer we olary bir-birden okamaga taýýarlar."
              hint={<span style={{ fontSize: 12, color: "var(--muted-2)" }}>Diňe tekst gatlakly PDF (ýa-da .txt) · iň köp 200 MB</span>}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 14 }}>
                <Button variant="primary" disabled={uploading} style={{ height: 46, padding: "0 20px", fontSize: 15, borderRadius: "var(--r-lg)" }} onClick={() => fileRef.current?.click()}>Faýl saýla</Button>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--muted)" }}>ýa-da<Kbd>Ctrl</Kbd><Kbd>O</Kbd></span>
              </div>
            </EmptyState>
          </main>
        )}

        <aside aria-label="Çeşme, süzgüçler we seans" className="fade" style={{ flex: "1 1 320px", boxSizing: "border-box", padding: "24px 24px 28px", borderLeft: "1px solid var(--border-nav)", background: "var(--rail)", display: "flex", flexDirection: "column", gap: 16, opacity: rec ? 0.28 : 1 }}>
          <section className="card" style={{ padding: 16, borderRadius: "var(--r-card)", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Çeşme</h2>
              {summary?.source ? <Button variant="outline" size="sm" style={{ height: 28, fontSize: 12, color: "var(--text-3)", borderColor: "var(--border-2)" }} onClick={() => fileRef.current?.click()}>Çalyş</Button> : null}
            </div>
            {summary?.source ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                  <span style={{ width: 40, height: 40, flex: "none", borderRadius: 9, background: "var(--surface-4)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name="file" size={18} color="var(--text-3)" /></span>
                  <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{summary.source.filename}</span>
                    <span className="sub">{summary.source.pages} sahypa · {fmtN(summary.source.extracted)} sözlem çykaryldy</span>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, height: 44, borderRadius: "var(--r-lg)", border: "1px dashed var(--border-4)", fontSize: 12, color: "var(--text-4)" }}><Icon name="upload" size={14} stroke={2} />Başga PDF-i şu ýere süýräň</div>
              </>
            ) : <span style={{ fontSize: 13, lineHeight: 1.5, color: "var(--muted)" }}>Entek PDF ýüklenmedi. Ýüklenenden soň sözlem sany we süzgüçler şu ýerde görüner.</span>}
          </section>

          <section className="card" style={{ padding: 16, borderRadius: "var(--r-card)", display: "flex", flexDirection: "column", gap: 14, opacity: summary?.source ? 1 : 0.45, pointerEvents: summary?.source ? "auto" : "none" }}>
            <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Süzgüçler</h2>
            {s ? (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
                  {[
                    { l: "Iň az söz", v: s.filter_min_words, dec: () => patch({ filter_min_words: Math.max(1, s.filter_min_words - 1) }), inc: () => patch({ filter_min_words: Math.min(s.filter_max_words - 1, s.filter_min_words + 1) }) },
                    { l: "Iň köp söz", v: s.filter_max_words, dec: () => patch({ filter_max_words: Math.max(s.filter_min_words + 1, s.filter_max_words - 1) }), inc: () => patch({ filter_max_words: Math.min(60, s.filter_max_words + 1) }) },
                  ].map((x) => (
                    <div key={x.l} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <span className="sub">{x.l}</span>
                      <div className="stepper">
                        <button type="button" aria-label={`${x.l} sanyny azalt`} onClick={x.dec}>−</button><span>{x.v}</span><button type="button" aria-label={`${x.l} sanyny köpelt`} onClick={x.inc}>+</button>
                      </div>
                    </div>
                  ))}
                </div>
                {[{ l: "Sanly sözlemleri aýyr", sub: "1999, 3-nji, 25% ýaly", on: s.filter_no_numbers, set: (v: boolean) => patch({ filter_no_numbers: v }) }, { l: "Gaýtalanýanlary aýyr", sub: "Öň ýazylan sözlemler", on: s.filter_dedup, set: (v: boolean) => patch({ filter_dedup: v }) }].map((r) => (
                  <div key={r.l} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 13 }}>{r.l}</span><span className="sub">{r.sub}</span></div>
                    <Switch on={r.on} onChange={r.set} label={r.l} />
                  </div>
                ))}
              </>
            ) : null}
            <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 13, color: "var(--text-4)" }}>Süzgüçden soň</span>
                <span className="mono" style={{ fontSize: 14, fontWeight: 600 }}>{fmtN(total)} sözlem</span>
              </div>
              <div style={{ height: 6, borderRadius: 3, background: "var(--border)", overflow: "hidden" }}><div style={{ width: `${summary?.source ? (total / Math.max(1, summary.source.extracted)) * 100 : 0}%`, height: "100%", background: "var(--text-3)" }} /></div>
              <span className="sub">{summary?.source ? `${comma((total / Math.max(1, summary.source.extracted)) * 100, 1)}% saklandy · ${fmtN(summary.source.extracted)} sözlemden` : "—"}</span>
              {rm && summary?.source ? (
                <span className="sub">Elenen: {fmtN(rm.length)} gysga/uzyn · {fmtN(rm.numbers)} sanly · {fmtN(rm.non_latin)} latyn däl{rm.recorded ? ` · ${fmtN(rm.recorded)} ýazylan` : ""}</span>
              ) : null}
            </div>
          </section>

          <section className="card" style={{ padding: 16, borderRadius: "var(--r-card)", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Bu seans</h2><span className="sub">{sessSince}-dan bäri</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 28, fontWeight: 650, letterSpacing: "-0.02em" }}>{session.acc + session.wrn}</span><span className="sub">sözlem ýazyldy</span></div>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 28, fontWeight: 650, letterSpacing: "-0.02em" }}>{sessMin}</span><span className="sub">min arassa ses</span></div>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 12, color: "var(--text-4)" }}>
              {[["var(--good)", "Kabul", session.acc], ["var(--warn)", "Duýduryş", session.wrn], ["var(--muted-2)", "Geçilen", session.skp]].map(([c, l, n]) => (
                <span key={String(l)} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span className="dot" style={{ width: 7, height: 7, background: String(c) }} />{l} {n}</span>
              ))}
            </div>
            {session.recent.length ? (
              <div style={{ display: "flex", flexDirection: "column", paddingTop: 4, borderTop: "1px solid var(--border)" }}>
                {session.recent.map((r) => (
                  <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, height: 36, fontSize: 12 }}>
                    <span className="dot" style={{ width: 7, height: 7, background: r.s === "good" ? "var(--good)" : "var(--warn)" }} />
                    <span className="mono" style={{ color: "var(--muted)" }}>{r.id}</span>
                    <span style={{ flex: 1, minWidth: 0, color: "var(--text-3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.txt}</span>
                    <span className="mono" style={{ color: "var(--text-4)" }}>{r.d}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        </aside>
      </div>
    </Shell>
  );
}
