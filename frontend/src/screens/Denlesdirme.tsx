import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Shell, useTick } from "../components/Shell";
import { Icon } from "../components/Icon";
import { Button, EmptyState } from "../components/ui";
import { api, type AlignPayload, type AlignSegment } from "../lib/api";
import { onEvent } from "../lib/live";
import { useLong } from "../lib/longStore";
import { comma, fmtT } from "../lib/fmt";
import { useUI } from "../store";

const STEPS = [
  "Ses ýüklendi we normalizasiýa edildi",
  "Tekst sözlemlere bölündi",
  "Mejbury deňleşdirme (forced alignment)",
  "Ynam bahalaryny hasaplamak",
  "Segmentleri kesmek we barlamak",
];
const STEP_SUB = ["", "", "", "ASR bilen deňeşdirme", "1–15 sek çäklerinde"];
const BARS_PER_S = 6;
const chip = (bg: string, bd: string, fg: string): React.CSSProperties => ({ height: 24, padding: "0 9px", borderRadius: 999, background: bg, border: `1px solid ${bd}`, color: fg, fontSize: 12, fontWeight: 500, display: "inline-flex", alignItems: "center" });
const t2 = (s: number) => { const m = Math.floor(s / 60); return String(m).padStart(2, "0") + ":" + (s - m * 60).toFixed(2).padStart(5, "0").replace(".", ","); };

interface Job { state: string; progress: number; step: number; detail: string; elapsed?: number; error?: string }

export function Denlesdirme() {
  const go = useUI((s) => s.go);
  const toast = useUI((s) => s.toast);
  const openModal = useUI((s) => s.openModal);
  const closeModal = useUI((s) => s.closeModal);
  const variantId = useUI((s) => s.variant.id);
  const chapters = useLong((s) => s.chapters);
  const [rid, setRid] = useState<number | null>(variantId ? Number(variantId) : null);
  const [data, setData] = useState<AlignPayload | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [details, setDetails] = useState<Record<number, string>>({});
  const [selId, setSelId] = useState<number | null>(null);
  const [win0, setWin0] = useState(0);
  const [peaks, setPeaks] = useState<{ a: number; b: number; p: number[] } | null>(null);
  const [ov, setOv] = useState<number[]>([]);
  const [text, setText] = useState("");
  const [drag, setDrag] = useState<{ k: number; b: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const stopAt = useRef<number>(0);

  // ---- bap saýlamak
  useEffect(() => { void useLong.getState().fetch(); }, []);
  useEffect(() => { if (variantId) setRid(Number(variantId)); }, [variantId]);
  useEffect(() => {
    if (rid != null || !chapters.length) return;
    const pick = chapters.find((c) => c.align.state === "running" || c.align.state === "queued") ?? [...chapters].reverse().find((c) => c.align.state === "done" || c.status === "aligned") ?? [...chapters].reverse().find((c) => c.status === "recorded");
    if (pick) setRid(pick.id);
  }, [chapters, rid]);

  const load = useCallback(async () => {
    if (rid == null) return;
    try {
      const d = await api.get<AlignPayload>(`/api/align/${rid}`);
      setData(d);
      setSelId((cur) => (cur != null && d.segments.some((g) => g.id === cur) ? cur : d.segments.find((g) => g.flagged && !g.accepted)?.id ?? d.segments[0]?.id ?? null));
    } catch { setData(null); }
  }, [rid]);
  useEffect(() => { setData(null); setJob(null); setDetails({}); setPeaks(null); void load(); }, [rid, load]);
  useEffect(() => onEvent("align.progress", (d: { id: number } & Job) => {
    if (d.id !== rid) return;
    setJob(d);
    if (d.detail) setDetails((x) => ({ ...x, [d.step]: d.detail }));
    if (d.state === "done" || d.state === "error" || d.state === "cancelled") void load();
  }), [rid, load]);
  useEffect(() => onEvent("long.changed", () => { void load(); }), [load]);

  const rec = data?.recording;
  const st = job?.state ?? rec?.align.state ?? "idle";
  const busy = st === "queued" || st === "running";
  const pct = busy ? Math.min(99.4, job?.progress ?? rec?.align.progress ?? 0) : 100;
  const curStep = job?.step ?? rec?.align.step ?? 0;
  const segs = data?.segments ?? [];
  const sel = segs.find((g) => g.id === selId) ?? null;
  const selIdx = sel ? segs.indexOf(sel) : -1;
  const dur = rec?.duration ?? 0;
  const thr = data?.threshold ?? 0.7;
  const tick = useTick(250, busy);
  void tick;
  const blink = Math.floor(Date.now() / 600) % 2 === 0 ? 1 : 0.3;

  // ---- dalga: umumy
  useEffect(() => {
    setOv([]);
    if (!rec || rec.duration <= 0) return;
    void api.get<{ peaks: number[] }>(`/api/long/${rec.id}/peaks?n=220`).then((r) => setOv(r.peaks)).catch(() => {});
  }, [rec?.id, rec?.duration]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- görünýän penjire: win0-dan başlap ~40 sek (iň az 3 segment)
  const visible = useMemo(() => {
    const out: AlignSegment[] = [];
    let total = 0;
    for (let i = win0; i < segs.length && out.length < 10; i++) {
      if (out.length >= 3 && total + segs[i].duration > 42) break;
      out.push(segs[i]); total += segs[i].duration;
    }
    return out;
  }, [segs, win0]);
  useEffect(() => {
    if (selIdx < 0) return;
    const last = win0 + visible.length - 1;
    if (selIdx < win0 || selIdx > last) setWin0(Math.max(0, Math.min(selIdx - 1, Math.max(0, segs.length - 3))));
  }, [selIdx]); // eslint-disable-line react-hooks/exhaustive-deps
  const wA = visible.length ? visible[0].start : 0;
  const wB = visible.length ? visible[visible.length - 1].end : 0;
  useEffect(() => {
    if (!rec || !visible.length) return;
    let off = false;
    void api.get<{ peaks: number[]; start: number; end: number }>(`/api/long/${rec.id}/peaks?start=${wA}&end=${wB}&n=${Math.max(8, Math.ceil((wB - wA) * BARS_PER_S))}`)
      .then((r) => { if (!off) setPeaks({ a: r.start, b: r.end, p: r.peaks }); }).catch(() => {});
    return () => { off = true; };
  }, [rec?.id, wA, wB]); // eslint-disable-line react-hooks/exhaustive-deps
  const bars = (s: { start: number; end: number }): number[] => {
    if (!peaks || !peaks.p.length) return Array.from({ length: Math.max(3, Math.round((s.end - s.start) * BARS_PER_S)) }, () => 0.05);
    const per = (peaks.b - peaks.a) / peaks.p.length;
    const n = Math.max(3, Math.round((s.end - s.start) * BARS_PER_S));
    return Array.from({ length: n }, (_, i) => {
      const t0 = s.start + (i / n) * (s.end - s.start), t1 = s.start + ((i + 1) / n) * (s.end - s.start);
      let m = 0;
      for (let k = Math.max(0, Math.floor((t0 - peaks.a) / per)); k <= Math.min(peaks.p.length - 1, Math.floor((t1 - peaks.a) / per)); k++) m = Math.max(m, peaks.p[k]);
      return m;
    });
  };

  useEffect(() => { setText(sel?.text ?? ""); }, [sel?.id, sel?.text]);

  // ---- oýnatmak
  const stop = () => { audio.current?.pause(); setPlaying(false); };
  const play = (g: AlignSegment | null) => {
    if (!g || !rec) return;
    const a = audio.current ?? (audio.current = new Audio());
    if (playing) { stop(); return; }
    a.src = `/audio/long/${rec.id}`;
    stopAt.current = g.end;
    a.currentTime = g.start;
    a.ontimeupdate = () => { if (a.currentTime >= stopAt.current) stop(); };
    a.onended = () => setPlaying(false);
    void a.play().then(() => setPlaying(true)).catch(() => toast("Ses oýnadylmady", "bad"));
  };
  useEffect(() => () => { audio.current?.pause(); }, []);

  // ---- amallar
  const apply = async (fn: () => Promise<AlignPayload & Record<string, unknown>>, msg?: (d: any) => string, kind: "good" | "warn" = "good") => {
    try { const d = await fn(); setData(d); void useLong.getState().fetch(); if (msg) toast(msg(d), kind); return d; } catch (e) { toast((e as Error).message, "bad"); return null; }
  };
  const merge = async () => { if (sel) { const d = await apply(() => api.post(`/api/align/segments/${sel.id}/merge`), (r) => `Segmentler birleşdirildi (#${r.merged[0]} + #${r.merged[1]})`); if (d) setSelId(sel.id); } };
  const split = async () => {
    if (!sel) return;
    const a = audio.current;
    const t = playing && a && a.currentTime > sel.start + 0.1 && a.currentTime < sel.end - 0.1 ? a.currentTime : undefined;
    const d = await apply(() => api.post(`/api/align/segments/${sel.id}/split`, { t }), () => "Segment bölündi");
    if (d) setSelId(sel.id);
  };
  const del = async () => {
    if (!sel) return;
    const next = segs[selIdx + 1] ?? segs[selIdx - 1];
    const d = await apply(() => api.del(`/api/align/segments/${sel.id}`), () => `Segment #${sel.n} pozuldy`, "warn");
    if (d) setSelId(next?.id ?? null);
  };
  const saveText = async (t: string) => {
    if (!sel || t.trim() === sel.text) return;
    await apply(() => api.patch(`/api/align/segments/${sel.id}`, { text: t }));
  };
  const accept = async () => { if (sel) await apply(() => api.patch(`/api/align/segments/${sel.id}`, { accepted: true }), () => `Segment #${sel.n} tassyklandy`); };
  const acceptHeard = async () => {
    if (!sel) return;
    const words = sel.words.map((w) => (w[5] != null && w[5] < 0.6 && w[4] ? w[4] : w[0]));
    const nt = words.join(" ");
    if (nt === sel.text) { toast("Eşidilen tekst bilen tapawut ýok", "warn"); return; }
    setText(nt);
    await apply(() => api.patch(`/api/align/segments/${sel.id}`, { text: nt }), () => "Eşidilen sözler goýuldy: latynlaşdyrylan görnüşi, ä ç ž ň ö ş ü ý harplaryny barlaň", "warn");
  };
  const startJob = async () => {
    if (rid == null) return;
    try { await api.post("/api/align/jobs", { recording_id: rid }); setJob({ state: "queued", progress: 0, step: 0, detail: "" }); setDetails({}); void load(); } catch (e) { toast((e as Error).message, "bad"); }
  };
  const cancel = async () => { if (rid != null) { await api.post(`/api/align/jobs/${rid}/cancel`); toast("Deňleşdirme ýatyryldy", "warn"); } };
  const doCommit = async (include: boolean) => {
    closeModal();
    if (rid == null) return;
    const d = await apply(() => api.post(`/api/align/${rid}/commit`, { include_flagged: include }), (r) => `${r.added} segment maglumat toplumyna goşuldy`);
    if (d) go("toplum");
  };
  const commit = () => {
    if (!data) return;
    const pending = segs.filter((g) => g.flagged && !g.accepted && !g.clip_id).length;
    if (pending > 0) {
      openModal({ title: "Pes ynamly segmentler barlanmady", body: <span>{pending} segment bellenen we entek tassyklanmady. Olary hem goşmalymy ýa-da diňe tassyklananlary + beletdäkileri goşmalymy?</span>,
        actions: (<><Button variant="outline" onClick={closeModal}>Ýatyr</Button><Button variant="outline" onClick={() => void doCommit(false)}>Pes ynamlylary geç</Button><Button variant="good" onClick={() => void doCommit(true)}>Hemmesini goş</Button></>) });
    } else void doCommit(true);
  };
  const pickChapter = () => openModal({
    title: "Bap saýla",
    body: <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {chapters.filter((c) => c.status === "recorded" || c.status === "aligned").map((c) => (
        <button key={c.id} type="button" className="btn btn-outline" style={{ justifyContent: "space-between" }} onClick={() => { closeModal(); setRid(c.id); useUI.getState().go("denles", { id: String(c.id) }); }}>
          <span>{c.title || c.name}</span><span className="mono sub">{c.status === "aligned" ? "goşuldy" : c.align.state === "done" ? "taýýar" : c.align.state === "running" ? "işlenýär" : "hizalanmady"}</span>
        </button>
      ))}
      {!chapters.some((c) => c.status === "recorded" || c.status === "aligned") ? <span className="sub">Tamamlanan bap ýok.</span> : null}
    </div>,
  });

  // ---- serhedi süýşürmek
  const startDrag = (k: number) => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const el = box.current;
    if (!el) return;
    const L = visible[k], R = visible[k + 1];
    const width = el.getBoundingClientRect().width;
    const total = visible.reduce((s, g) => s + g.duration, 0);
    const spp = total / width;                 // sek / piksel
    const x0 = e.clientX, b0 = L.end;
    const lo = L.start + 0.3, hi = (R ? R.end - 0.3 : Math.min(dur, L.end + 5));
    let cur = b0;
    const move = (ev: PointerEvent) => { cur = Math.min(hi, Math.max(lo, b0 + (ev.clientX - x0) * spp)); setDrag({ k, b: cur }); };
    const up = async () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      setDrag(null);
      if (Math.abs(cur - b0) < 0.01) return;
      const changes: { id: number; start: number; end: number }[] = [{ id: L.id, start: L.start, end: cur }];
      if (R && R.start - L.end < 0.6) changes.push({ id: R.id, start: cur, end: R.end });
      else if (R && cur > R.start - 0.05) changes[0].end = Math.max(L.start + 0.3, R.start - 0.05);
      await apply(() => api.post(`/api/align/${rid}/bounds`, { changes }));
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  const shown = visible.map((g, k) => {
    let { start, end } = g;
    if (drag && drag.k === k) end = drag.b;
    if (drag && drag.k === k - 1 && g.start - visible[k - 1].end < 0.6) start = drag.b;
    return { ...g, start, end, duration: Math.max(0.2, end - start) };
  });

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || useUI.getState().modal || busy || !segs.length) return;
      const k = e.key.toLowerCase();
      if (k === "j") void merge();
      else if (k === "s") void split();
      else if (e.key === "Delete") void del();
      else if (k === "p") play(sel);
      else if (e.key === "ArrowRight" && selIdx < segs.length - 1) { e.preventDefault(); setSelId(segs[selIdx + 1].id); }
      else if (e.key === "ArrowLeft" && selIdx > 0) { e.preventDefault(); setSelId(segs[selIdx - 1].id); }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  });

  const lows = segs.filter((g) => g.flagged && !g.clip_id);
  const added = data?.summary.added ?? 0;
  const startOv = (dur && visible.length) ? (wA / dur) * 100 : 0;
  const widthOv = (dur && visible.length) ? Math.max(0.8, ((wB - wA) / dur) * 100) : 0;
  const ovBars = useMemo(() => {
    const n = 220;
    return Array.from({ length: n }, (_, i) => {
      const a = ov.length ? ov[Math.min(ov.length - 1, Math.floor((i / n) * ov.length))] : 0.05;
      return { h: Math.max(2, Math.round(Math.min(1, Math.sqrt(a)) * 40)), p: (i / n) * 100 };
    });
  }, [ov]);
  const remain = busy && (job?.elapsed ?? 0) > 3 && pct > 3 ? Math.round((job!.elapsed! * (100 - pct)) / pct) : null;
  const ruler = visible.length ? [0, 1, 2, 3, 4, 5, 6].map((i) => ({ x: (i / 6) * 100, l: fmtT(wA + ((wB - wA) * i) / 6).replace(/,\d$/, ""), tf: i === 0 ? "translateX(6px)" : i === 6 ? "translateX(calc(-100% - 6px))" : "translateX(-50%)" })) : [];

  // ---------------------------------------------------------------- boş ýagdaýlar
  if (rid == null || (!data && !chapters.some((c) => c.status === "recorded" || c.status === "aligned"))) {
    return (
      <Shell>
        <main style={{ boxSizing: "border-box", width: "100%", padding: "20px 28px 28px", display: "flex", flexDirection: "column", gap: 16 }}>
          <EmptyState icon={<Icon name="align" size={30} color="var(--text)" />} title="Deňleşdirmäge bap ýok" text="Uzyn okamak ekranynda bapy ýazyp tamamlaň, soň «Deňleşdirmä iber» düwmesine basyň.">
            <Button variant="primary" style={{ height: 46, padding: "0 20px", fontSize: 15 }} onClick={() => go("uzyn")}>Uzyn okamaga geç</Button>
          </EmptyState>
        </main>
      </Shell>
    );
  }
  const idle = !busy && !segs.length;

  return (
    <Shell>
      <main style={{ boxSizing: "border-box", width: "100%", padding: "20px 28px 28px", display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "12px 20px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 650, letterSpacing: "-0.01em" }}>{rec?.title || rec?.name || "…"}</h2>
              <button type="button" className="icon-btn" aria-label="Başga bap saýla" onClick={pickChapter} style={{ width: 28, height: 28 }}><Icon name="chevDown" size={13} stroke={2} /></button>
              {!busy && segs.length ? (<><span style={chip("var(--good-bg)", "var(--good-bd)", "var(--good-soft)")}>{segs.length} segment tapyldy</span>{lows.length ? <span style={chip("var(--warn-bg)", "var(--warn-bd)", "var(--warn)")}>{lows.length} pes ynamly</span> : null}{added ? <span style={chip("var(--surface-4)", "var(--border-4)", "var(--text-3)")}>{added} goşuldy</span> : null}</>) : null}
              {busy ? <span style={chip("var(--surface-4)", "var(--border-4)", "var(--text-3)")}>Işlenýär · {Math.round(pct)}%</span> : null}
            </div>
            <span className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>{rec ? `${rec.name}.wav · ${t2(dur).slice(0, 5)} · ${rec.paragraphs} paragraf · ${rec.words} söz` : ""}</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, opacity: busy ? 0.4 : 1 }}>
            <Button variant="outline" size="md" disabled={busy || !sel || selIdx >= segs.length - 1 || !!sel?.clip_id} kbd="J" style={{ fontWeight: 500 }} onClick={() => void merge()}>Birleşdir</Button>
            <Button variant="outline" size="md" disabled={busy || !sel || !!sel?.clip_id} kbd="S" style={{ fontWeight: 500 }} onClick={() => void split()}>Böl</Button>
            <Button variant="danger" size="md" disabled={busy || !sel || !!sel?.clip_id} kbd="Del" kbdStyle={{ color: "var(--rec-soft)", borderColor: "var(--bad-bd)" }} onClick={() => void del()}>Poz</Button>
            <Button variant="good" size="md" disabled={busy || !segs.length || segs.every((g) => g.clip_id)} style={{ padding: "0 16px", fontSize: 14 }} onClick={commit}>
              <Icon name="check" size={15} stroke={2.4} />Tassykla we maglumat toplumyna goş
            </Button>
          </div>
        </div>

        <section aria-label="Doly ýazgy" style={{ padding: "12px 14px", borderRadius: "var(--r-xl)", background: "var(--surface-2)", border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)" }}><span>Doly ýazgy · 00:00 – {t2(dur).slice(0, 5)}</span><span className="mono" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>{busy ? "işlenýär" : visible.length ? `Görünýän: ${t2(wA).slice(0, 5)} – ${t2(wB).slice(0, 5)}` : ""}
            {!busy && visible.length ? (<>
              <button type="button" className="icon-btn" aria-label="Öňki segmentler" disabled={win0 <= 0} onClick={() => setWin0(Math.max(0, win0 - 3))} style={{ width: 22, height: 22 }}><Icon name="chevLeft" size={11} stroke={2} /></button>
              <button type="button" className="icon-btn" aria-label="Indiki segmentler" disabled={win0 + visible.length >= segs.length} onClick={() => setWin0(Math.min(segs.length - 1, win0 + Math.max(1, visible.length - 1)))} style={{ width: 22, height: 22 }}><Icon name="chevRight" size={11} stroke={2} /></button>
            </>) : null}</span></div>
          <div style={{ position: "relative", height: 44, cursor: segs.length && !busy ? "pointer" : "default" }} onClick={(e) => {
            if (busy || !segs.length || !dur) return;
            const r = e.currentTarget.getBoundingClientRect();
            const t = ((e.clientX - r.left) / r.width) * dur;
            const g = segs.find((x) => t >= x.start && t <= x.end) ?? segs.reduce((a, b) => (Math.abs(b.start - t) < Math.abs(a.start - t) ? b : a));
            setSelId(g.id);
          }}>
            <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", gap: 1 }}>
              {ovBars.map((b, i) => {
                let c = "var(--muted-2)";
                if (busy) c = b.p < pct ? "var(--muted)" : "var(--border-4)";
                else if (visible.length && b.p >= startOv && b.p <= startOv + widthOv) c = "var(--text)";
                return <span key={i} style={{ flex: "1 1 0", height: b.h, background: c, borderRadius: 1 }} />;
              })}
            </div>
            {!busy && dur ? (
              <>
                {lows.map((g) => <span key={g.id} style={{ position: "absolute", bottom: -6, left: (g.start / dur) * 100 + "%", width: 3, height: 6, borderRadius: 1, background: "var(--warn)" }} />)}
                {visible.length ? <div style={{ position: "absolute", top: -3, bottom: -3, left: startOv + "%", width: widthOv + "%", minWidth: 8, borderRadius: 4, border: "2px solid var(--text)", background: "rgba(236,237,238,0.08)", pointerEvents: "none" }} /> : null}
              </>
            ) : busy ? <div style={{ position: "absolute", top: -3, bottom: -3, left: pct + "%", width: 2, background: "var(--text)", boxShadow: "0 0 10px rgba(236,237,238,0.6)" }} /> : null}
          </div>
        </section>

        {idle ? (
          <section aria-label="Deňleşdirme başlanmady" className="card" style={{ boxSizing: "border-box", padding: 32, display: "flex", flexDirection: "column", gap: 16, alignItems: "flex-start" }}>
            <h3 style={{ margin: 0, fontSize: 24, fontWeight: 650, letterSpacing: "-0.02em" }}>{st === "error" ? "Deňleşdirme şowsuz boldy" : st === "cancelled" ? "Deňleşdirme ýatyryldy" : "Bu bap entek deňleşdirilmedi"}</h3>
            <p style={{ margin: 0, maxWidth: 620, fontSize: 14, lineHeight: 1.6, color: st === "error" ? "var(--warn)" : "var(--text-4)" }}>
              {st === "error" ? (job?.error || rec?.align.error || "Näbelli ýalňyşlyk") : "Bap teksti we ýazgy MMS_FA modeli bilen sözlem-sözlem hizalanar. Ilkinji ulanyşda model (≈1,2 GB) ýüklener. Işläp başlandan soň başga bap ýazyp bilersiňiz."}
            </p>
            <Button variant="primary" style={{ height: 42, padding: "0 18px", borderRadius: "var(--r-md)" }} disabled={rec?.status !== "recorded" && rec?.status !== "aligned"} onClick={() => void startJob()}>{st === "error" || st === "cancelled" ? "Täzeden synanyş" : "Deňleşdirmäge başla"}</Button>
          </section>
        ) : !busy ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <section aria-label="Segment düzediji" style={{ borderRadius: "var(--r-card)", background: "var(--surface-2)", border: "1px solid var(--border)", overflow: "visible" }}>
              <div className="mono" style={{ position: "relative", height: 26, borderBottom: "1px solid var(--border-soft)", fontSize: 10, color: "var(--muted)" }}>
                {ruler.map((r) => <span key={r.x} style={{ position: "absolute", top: 7, left: r.x + "%", transform: r.tf }}>{r.l}</span>)}
              </div>
              <div ref={box} style={{ display: "flex", minHeight: 300 }}>
                {shown.map((s, k) => {
                  const on = s.id === selId;
                  const low = s.flagged;
                  const last = k === shown.length - 1;
                  const dragging = drag?.k === k;
                  const b = bars(s);
                  return (
                    <div key={s.id} onClick={() => setSelId(s.id)} style={{ position: "relative", flex: `${s.duration} 1 0`, minWidth: 0, display: "flex", flexDirection: "column", borderRight: `2px solid ${dragging ? "var(--text)" : last ? "transparent" : "var(--muted-4)"}`, boxShadow: on ? "inset 0 0 0 2px var(--warn)" : "none", background: on ? "#191b1f" : "transparent", cursor: "pointer" }}>
                      <div style={{ height: 160, boxSizing: "border-box", padding: "0 6px", display: "flex", alignItems: "center", gap: 1 }}>
                        {b.map((a, i) => <span key={i} style={{ flex: "1 1 0", height: Math.max(2, Math.round(Math.min(1, Math.sqrt(a)) * 130)), borderRadius: 1, background: on ? "var(--text)" : low ? "var(--warn-bar)" : "var(--wave)" }} />)}
                      </div>
                      <div style={{ flex: 1, boxSizing: "border-box", padding: "10px 12px 12px", borderTop: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 6, background: low ? "rgba(245,192,74,0.08)" : "transparent" }}>
                        <div className="mono" style={{ display: "flex", justifyContent: "space-between", gap: 6, fontSize: 11 }}>
                          <span style={{ color: "var(--muted)" }}>#{s.n}{s.accepted ? " ✓" : ""}</span><span style={{ color: low ? "var(--warn)" : "var(--good-soft)" }}>{comma(s.confidence, 2)}</span>
                        </div>
                        <span style={{ fontSize: 13, lineHeight: 1.45, color: low ? "var(--warn-text)" : "var(--text-2)" }}>{s.text}</span>
                      </div>
                      {!last && !s.clip_id ? <span role="separator" aria-label="Serhedi süýşür" onPointerDown={startDrag(k)} style={{ position: "absolute", top: 64, right: -8, zIndex: 2, width: 14, height: 32, borderRadius: 4, background: dragging ? "var(--text)" : "var(--muted-2)", boxShadow: "0 2px 6px rgba(0,0,0,0.5)", cursor: "ew-resize", touchAction: "none" }} /> : null}
                      {dragging ? <span className="mono" style={{ position: "absolute", top: 30, right: -38, zIndex: 3, height: 22, padding: "0 8px", borderRadius: 5, background: "var(--text)", color: "var(--bg)", fontSize: 11, fontWeight: 600, display: "inline-flex", alignItems: "center" }}>{t2(drag!.b)}</span> : null}
                    </div>
                  );
                })}
              </div>
            </section>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
              <section aria-label="Saýlanan segment" className="card" style={{ flex: "1 1 480px", minWidth: 0, boxSizing: "border-box", padding: "18px 20px", borderRadius: "var(--r-card)", display: "flex", flexDirection: "column", gap: 14 }}>
                {sel ? (
                  <>
                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                      <h3 className="h-card">Segment #{sel.n}</h3>
                      <span className="mono" style={{ fontSize: 12, color: "var(--text-4)" }}>{t2(sel.start)} – {t2(sel.end)} · {comma(sel.duration)} sek</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <span className="sub" style={{ width: 52 }}>Ynam</span>
                      <div style={{ flex: 1, height: 6, borderRadius: 3, background: "var(--border)", overflow: "hidden" }}><div style={{ width: Math.round(sel.confidence * 100) + "%", height: "100%", background: sel.confidence < thr ? "var(--warn)" : "var(--good)" }} /></div>
                      <span className="mono" style={{ fontSize: 13, color: sel.confidence < thr ? "var(--warn)" : "var(--good-soft)" }}>{comma(sel.confidence, 2)}</span>
                    </div>
                    {sel.flag_reason ? <span style={{ fontSize: 12, color: "var(--warn)" }}>{sel.flag_reason}</span> : null}
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <span className="sub">Garaşylýan tekst</span>
                      <input className="input" type="text" aria-label="Garaşylýan tekst" disabled={!!sel.clip_id} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => void saveText(text)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} style={{ height: 40, fontSize: 14, color: "var(--text-hi)" }} />
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <span className="sub">Eşidilen (ASR) · latynlaşdyrylan</span>
                      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--text-3)" }}>
                        {sel.words.filter((w) => w[4] || w[5] != null).map((w, i) => (w[5] != null && w[5] < 0.6
                          ? <span key={i} style={{ color: "var(--warn)", background: "rgba(245,192,74,0.12)", borderRadius: 3, boxShadow: "0 2px 0 var(--warn)" }}>{w[4] || "∅"} </span>
                          : <span key={i}>{w[4]} </span>))}
                        {!sel.words.some((w) => w[4]) ? "—" : null}
                      </p>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <Button variant="outline" size="md" kbd="P" style={{ fontWeight: 500 }} onClick={() => play(sel)}><Icon name={playing ? "pause" : "play"} size={13} />{playing ? "Duruz" : "Diňle"}</Button>
                      <Button variant="outline" size="md" disabled={!!sel.clip_id} style={{ fontWeight: 500 }} onClick={() => void acceptHeard()}>Eşidileni kabul et</Button>
                      <Button variant="primary" size="md" disabled={!!sel.clip_id || sel.accepted} onClick={() => void accept()}>{sel.accepted ? "Tassyklandy" : "Segmenti tassykla"}</Button>
                    </div>
                  </>
                ) : <span className="sub">Segment saýlaň</span>}
              </section>

              <section aria-label="Pes ynamly segmentler" className="card" style={{ flex: "1 1 320px", minWidth: 0, boxSizing: "border-box", padding: "18px 20px", borderRadius: "var(--r-card)", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, paddingBottom: 4 }}>
                  <h3 className="h-card">Pes ynamly segmentler</h3><span className="sub">ynam &lt; {comma(thr, 2)}</span>
                </div>
                {lows.length === 0 ? <span className="sub">Bellenen segment ýok.</span> : null}
                {lows.slice(0, 6).map((l) => {
                  const on = l.id === selId;
                  return (
                    <button key={l.id} type="button" onClick={() => setSelId(l.id)} style={{ display: "flex", alignItems: "center", gap: 12, height: 36, padding: "0 10px", borderRadius: 8, border: `1px solid ${on ? "var(--border-5)" : "transparent"}`, background: on ? "var(--border)" : "transparent", color: "var(--text)", fontSize: 13, textAlign: "left" }}>
                      <span className="mono" style={{ fontSize: 12, color: "var(--muted)", width: 40 }}>#{l.n}</span>
                      <span className="mono" style={{ flex: 1, fontSize: 12, color: "var(--text-4)" }}>{fmtT(l.start).replace(",", ",")} · {comma(l.duration)} sek</span>
                      <span className="mono" style={{ fontSize: 12, color: "var(--warn)" }}>{comma(l.confidence, 2)}</span>
                    </button>
                  );
                })}
                {lows.length > 6 ? <span className="sub" style={{ paddingTop: 2 }}>+{lows.length - 6} başga</span> : null}
              </section>
            </div>
          </div>
        ) : (
          <section aria-label="Deňleşdirme işlenýär" className="card" style={{ boxSizing: "border-box", padding: 32, display: "flex", flexWrap: "wrap", gap: "32px 48px" }}>
            <div style={{ flex: "1 1 380px", display: "flex", flexDirection: "column", gap: 18 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 13, color: "var(--text-4)" }}>Awtomatik deňleşdirme</span>
                <h3 style={{ margin: 0, fontSize: 24, fontWeight: 650, letterSpacing: "-0.02em" }}>{st === "queued" ? "Nobatda…" : "Sözlem serhetleri gözlenýär…"}</h3>
              </div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
                <span style={{ fontSize: 56, fontWeight: 650, letterSpacing: "-0.035em", lineHeight: 1 }}>{Math.round(pct)}%</span>
                <span style={{ fontSize: 14, color: "var(--text-4)" }}>{remain != null ? `takmynan ${Math.floor(remain / 60)} min ${String(remain % 60).padStart(2, "0")} sek galdy` : "wagt hasaplanýar…"}</span>
              </div>
              <div role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} style={{ height: 10, borderRadius: 5, background: "var(--border)", overflow: "hidden" }}>
                <div style={{ width: pct + "%", height: "100%", borderRadius: 5, background: "var(--text)", transition: "width .3s linear" }} />
              </div>
              <span style={{ fontSize: 13, lineHeight: 1.55, color: "var(--muted)" }}>Gutarandan soň size habar beriler. Bu aralykda başga bap ýazyp bilersiňiz: deňleşdirme arka fonda dowam eder.</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                <Button variant="primary" style={{ height: 42, padding: "0 16px", borderRadius: "var(--r-md)" }} onClick={() => go("uzyn")}>Arka fonda dowam et</Button>
                <Button variant="outline" style={{ height: 42, padding: "0 16px", borderRadius: "var(--r-md)" }} onClick={() => void cancel()}>Ýatyr</Button>
              </div>
            </div>
            <ol style={{ flex: "1 1 340px", margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
              {STEPS.map((l, i) => {
                const s = i < curStep ? "done" : i === curStep ? "now" : "todo";
                return (
                  <li key={l} style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 14px", borderRadius: "var(--r-lg)", background: s === "now" ? "var(--surface-4)" : "transparent" }}>
                    <span style={{ width: 24, height: 24, flex: "none", borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", background: s === "done" ? "var(--good)" : "transparent", border: `1.5px solid ${s === "done" ? "var(--good)" : s === "now" ? "var(--text)" : "var(--muted-4)"}` }}>
                      {s === "done" ? <Icon name="check" size={13} stroke={2.6} color="#08180f" /> : null}
                      {s === "now" ? <span className="dot" style={{ background: "var(--text)", opacity: blink }} /> : null}
                    </span>
                    <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={{ fontSize: 14, fontWeight: 500, color: s === "todo" ? "var(--text-4)" : "var(--text)" }}>{l}</span>
                      <span className="sub">{s === "todo" ? STEP_SUB[i] : details[i] || STEP_SUB[i]}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        )}
      </main>
    </Shell>
  );
}
