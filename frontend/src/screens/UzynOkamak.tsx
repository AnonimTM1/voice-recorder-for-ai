import { useEffect, useMemo, useRef, useState } from "react";
import { Shell, useTick } from "../components/Shell";
import { Icon } from "../components/Icon";
import { Button, EmptyState, Kbd } from "../components/ui";
import { api, ApiError, type LongChapter, type LongDetail } from "../lib/api";
import { useLong } from "../lib/longStore";
import { rec, tc, useRec } from "../lib/longRec";
import { useLevel, useMic } from "../audio/mic";
import { fmtT, khz } from "../lib/fmt";
import { useUI } from "../store";

const SENT = /(?<=[.!?…]["”»)]?)\s+/;
const sentences = (p: string) => p.split(SENT).filter((x) => x.trim());
const dur = (s: number) => (s > 0 ? tc(s) : "—");

const chapterView = (c: LongChapter, selected: boolean, live: boolean) => {
  if (live) return { kind: "now", st: "Ýazylýar", stC: "var(--rec-soft)" };
  if (c.status === "aligned") return { kind: "done", st: "Deňleşdirildi", stC: "var(--good-soft)" };
  if (c.status === "recorded") return { kind: "rec", st: c.align.state === "running" || c.align.state === "queued" ? "Deňleşdirilýär…" : "Ýazyldy · deňleşdirmä garaşýar", stC: "var(--text-3)" };
  if (c.status === "recording") return { kind: selected ? "now" : "rec", st: "Ýarym galan ýazgy", stC: "var(--warn)" };
  return { kind: selected ? "sel" : "todo", st: "Ýazylmadyk", stC: "var(--muted)" };
};

/* ---------------------------------------------------------------- modallar */
function DefineForm({ sourceId, pages, kind }: { sourceId: number; pages: number; kind: string }) {
  const toast = useUI((s) => s.toast);
  const close = useUI((s) => s.closeModal);
  const [mode, setMode] = useState<"toc" | "pages" | "pattern" | "whole">(kind === "pdf" ? "toc" : "pattern");
  const [spec, setSpec] = useState("");
  const [busy, setBusy] = useState(false);
  const hints: Record<string, string> = {
    toc: "PDF-iň mazmunyndan (TOC) iň ýokary derejeli giriş baplar hökmünde alynýar.",
    pages: `Sahypa aralyklary, «;» ýa-da täze setir bilen: 1-12 Giriş; 13-30 I bap; 31 … (jemi ${pages} sahypa)`,
    pattern: "Başlygy tanaýan nusga (regex). Mysal: ^[IVXLC]+ bap  ýa-da  ^Bap \\d+  — şol nusga bilen başlaýan paragraf täze baby başlaýar.",
    whole: "Tutuş faýl bir bap bolup alynýar.",
  };
  const run = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ made: number; kept: number }>(`/api/long/source/${sourceId}/define`, { mode, spec, title: spec });
      toast(`${r.made} bap döredildi`, "good");
      await useLong.getState().fetch();
      close();
    } catch (e) { toast((e as Error).message, "bad"); }
    setBusy(false);
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {([["toc", "Mazmundan"], ["pages", "Sahypa aralygy"], ["pattern", "Başlyk nusgasy"], ["whole", "Tutuş faýl"]] as const).filter(([m]) => kind === "pdf" || m !== "toc").map(([m, l]) => (
          <button key={m} type="button" className={"btn btn-sm " + (mode === m ? "btn-primary" : "btn-outline")} onClick={() => setMode(m)}>{l}</button>
        ))}
      </div>
      <span className="sub">{hints[mode]}</span>
      {mode === "pages" ? <textarea className="input mono" aria-label="Sahypa aralyklary" rows={4} value={spec} onChange={(e) => setSpec(e.target.value)} style={{ height: "auto", padding: 10, resize: "vertical" }} placeholder="1-12 Giriş; 13-30 I bap" /> : null}
      {mode === "pattern" ? <input className="input mono" aria-label="Başlyk nusgasy" value={spec} onChange={(e) => setSpec(e.target.value)} placeholder="^[IVX]+ bap" /> : null}
      {mode === "whole" ? <input className="input" aria-label="Bap ady" value={spec} onChange={(e) => setSpec(e.target.value)} placeholder="Bap ady" /> : null}
      <span className="sub">Ýazylan baplar saklanýar; diňe entek ýazylmadyk baplar täzeden kesgitlenýär.</span>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
        <Button variant="outline" onClick={close}>Ýap</Button>
        <Button variant="primary" disabled={busy || (mode === "pages" && !spec.trim()) || (mode === "pattern" && !spec.trim())} onClick={run}>Baplary döret</Button>
      </div>
    </div>
  );
}

function EditTextForm({ d }: { d: LongDetail }) {
  const toast = useUI((s) => s.toast);
  const close = useUI((s) => s.closeModal);
  const [title, setTitle] = useState(d.title);
  const [text, setText] = useState(d.text);
  const save = async () => {
    try {
      await api.patch(`/api/long/${d.id}`, { title, text });
      toast("Bap teksti ýatda saklandy", "good");
      await useLong.getState().fetchDetail(); await useLong.getState().fetch();
      close();
    } catch (e) { toast((e as Error).message, "bad"); }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <input className="input" aria-label="Bap ady" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea className="input" aria-label="Bap teksti" rows={16} value={text} onChange={(e) => setText(e.target.value)} style={{ height: "auto", padding: 12, lineHeight: 1.6, resize: "vertical", width: "100%", fontSize: 14 }} />
      <span className="sub">Okaljak tekst bilen ýazgy birme-bir gabat gelmeli: hizalama şu teksti ulanýar. Paragraflar boş setir bilen aýrylýar. Tekst üýtgese, öňki hizalama ýatyrylýar.</span>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
        <Button variant="outline" onClick={close}>Ýatyr</Button>
        <Button variant="primary" onClick={save}>Ýatda sakla</Button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- ekran */
export function UzynOkamak() {
  const toast = useUI((s) => s.toast);
  const go = useUI((s) => s.go);
  const openModal = useUI((s) => s.openModal);
  const closeModal = useUI((s) => s.closeModal);
  const { source, loaded, selected, detail, select } = useLong();
  const chapters = useLong((s) => s.chapters).filter((c) => c.origin !== "import");
  const R = useRec();
  const mic = useMic((m) => m.status);
  const micRate = useMic((m) => m.rate);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [fontBig, setFontBig] = useState(false);
  const [sent, setSent] = useState(0);
  const [staticPeaks, setStaticPeaks] = useState<number[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => { void useLong.getState().fetch(); }, []);

  const active = R.phase !== "idle";
  const live = active && R.recId === selected;
  const paused = R.phase === "paused";
  const done = !active && !!detail && (detail.status === "recorded" || detail.status === "aligned");
  const paras = detail?.paragraphs_list ?? [];
  const para = Math.min(R.para, Math.max(0, paras.length - 1));
  const curSents = useMemo(() => sentences(paras[para] ?? ""), [paras, para]);
  const t = useTick(100, live && !paused);
  const blink = live && !paused && Math.floor(t / 5) % 2 === 0 ? 1 : 0.3;

  // bap üýtgände okaýjy başa gaýdýar
  useEffect(() => { if (!active) { useRec.setState({ para: 0 }); setSent(0); } }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSent(0); }, [para]);

  // ýazgy bar bolsa dalga (peaks) serwerden
  useEffect(() => {
    setStaticPeaks([]);
    if (!detail || active || detail.status === "todo" || detail.duration <= 0) return;
    let off = false;
    void api.get<{ peaks: number[] }>(`/api/long/${detail.id}/peaks?n=240`).then((r) => { if (!off) setStaticPeaks(r.peaks); }).catch(() => {});
    return () => { off = true; };
  }, [detail?.id, detail?.status, detail?.duration, active]); // eslint-disable-line react-hooks/exhaustive-deps

  // seçilen bap ýazylýarka başga bap saýlanyp bilinmez
  const choose = (id: number) => { if (active) { toast("Ýazgy dowam edýär: ilki «Bölümi tamamla»", "warn"); return; } select(id); };

  // ---- dereje duýduryşlary
  const lvl = useLevel();
  const quietSince = useRef<number | null>(null);
  const [warn, setWarn] = useState<string | null>(null);
  useEffect(() => {
    if (!live || paused) { setWarn(null); quietSince.current = null; return; }
    if (lvl.peakDb >= -0.5) { setWarn("Ses kesilýär (clipping): mikrofondan uzaklaşyň ýa-da gazanjy peseldiň"); return; }
    if (lvl.rmsDb < -55) { quietSince.current ??= Date.now(); if (Date.now() - quietSince.current > 4000) { setWarn("Ses gaty pes ýa-da mikrofon ümsüm — mikrofony barlaň"); return; } } else quietSince.current = null;
    if (lvl.rmsDb < -40 && lvl.rmsDb >= -55) { setWarn("Ses derejesi pes: mikrofona ýakynlaşyň"); return; }
    setWarn(null);
  }, [lvl.rmsDb, lvl.peakDb, live, paused]);

  // ---- amallar
  const upload = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData(); fd.append("file", file);
      const r = await fetch("/api/long/source", { method: "POST", body: fd });
      if (!r.ok) throw new ApiError(r.status, (await r.json()).detail ?? r.statusText);
      const j = await r.json() as { source_id: number; needs_define: boolean; auto: number };
      await useLong.getState().fetch();
      const src = useLong.getState().source;
      if (j.needs_define) {
        toast(`${file.name}: mazmun tapylmady — baplary özüňiz kesgitläň`, "warn");
        openModal({ title: "Baplary kesgitle", body: <DefineForm sourceId={j.source_id} pages={src?.pages ?? 0} kind={src?.kind ?? "pdf"} />, actions: <span /> });
      } else toast(`${file.name}: ${j.auto} bap mazmundan döredildi`, "good");
    } catch (e) { toast((e as Error).message, "bad"); }
    setUploading(false);
  };
  const openDefine = () => { if (source) openModal({ title: "Baplary kesgitle", body: <DefineForm sourceId={source.id} pages={source.pages} kind={source.kind} />, actions: <span /> }); };
  const openEdit = () => { if (detail && !active) openModal({ title: `${detail.name} · tekst`, body: <EditTextForm d={detail} />, actions: <span /> }); };

  const begin = async (resume: boolean) => { if (detail) { closeModal(); if (!resume) { useRec.setState({ para: 0 }); setSent(0); } await rec.start(detail, resume); } };
  const start = () => {
    if (!detail || active) return;
    if (mic !== "live") { toast("Mikrofon birikdirilmedik: «Mikrofon» ekranyndan birikdiriň", "bad"); return; }
    if (detail.status === "recording") {
      openModal({ title: "Ýarym galan ýazgy bar", body: <span>«{detail.name}» üçin {tc(detail.duration)} ýazylan ses diskde saklanýar. Şol ýerden dowam edip bilersiňiz ýa-da täzeden başlap bilersiňiz (öňki ses <b>trash/long/</b> papkasyna göçürilýär).</span>,
        actions: (<><Button variant="outline" onClick={() => void begin(false)}>Täzeden başla</Button><Button variant="primary" onClick={() => void begin(true)}>Dowam et</Button></>) });
    } else if (detail.status !== "todo") {
      openModal({ title: "Bap täzeden ýazylsynmy?", body: <span>Öňki ýazgy (<b>{tc(detail.duration)}</b>) <b>trash/long/</b> papkasyna göçürilýär we bu bapyň hizalamasy pozulýar.</span>,
        actions: (<><Button variant="outline" onClick={closeModal}>Ýatyr</Button><Button variant="primary" onClick={() => void begin(false)}>Täzeden ýaz</Button></>) });
    } else void begin(false);
  };
  const toggle = () => { if (!active) start(); else if (R.phase === "recording") rec.pause(); else if (R.phase === "paused") rec.resume(); };
  const finish = async () => {
    if (!active) return;
    const d = await rec.finish();
    if (d) toast(`Bölüm tamamlandy: ${d.name}.wav saklandy`, "good");
  };
  const listen = () => {
    if (!detail || detail.status === "todo" || detail.duration <= 0) { toast("Entek diňlenjek ýazgy ýok", "warn"); return; }
    const a = audioRef.current ?? (audioRef.current = new Audio());
    if (!a.paused) { a.pause(); return; }
    const end = active ? R.sec : detail.duration;
    a.src = `/audio/long/${detail.id}?v=${Math.floor(end)}`;
    a.currentTime = Math.max(0, end - 8);
    void a.play().catch(() => toast("Ses oýnadylmady", "bad"));
  };
  const send = async () => {
    if (!detail || !done) return;
    try {
      await api.post("/api/align/jobs", { recording_id: detail.id });
      toast(`${detail.name}: deňleşdirme başlandy`, "good");
      go("denles", { id: String(detail.id) });
    } catch (e) { toast((e as Error).message, "bad"); }
  };

  const nextPara = (d: 1 | -1) => {
    const n = paras.length;
    if (!n) return;
    if (d === 1) {
      if (sent < curSents.length - 1) setSent(sent + 1);
      else if (para < n - 1) { rec.setPara(para + 1); useRec.setState({ para: para + 1 }); }
    } else if (sent > 0) setSent(sent - 1);
    else if (para > 0) { rec.setPara(para - 1); useRec.setState({ para: para - 1 }); setSent(sentences(paras[para - 1]).length - 1); }
  };
  const gotoPage = (d: 1 | -1) => {
    const pp = detail?.paragraph_pages ?? [];
    const cur = pp[para];
    if (cur == null) return;
    const idx = d === 1 ? pp.findIndex((p, i) => i > para && p > cur) : pp.findIndex((p) => p === (Math.max(...pp.filter((x) => x < cur), -1)));
    if (idx >= 0) { rec.setPara(idx); useRec.setState({ para: idx }); }
  };

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || useUI.getState().modal) return;
      if (e.code === "Space") { e.preventDefault(); toggle(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); nextPara(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); nextPara(-1); }
      else if (e.key.toLowerCase() === "m") rec.addMarker(false);
      else if (e.key.toLowerCase() === "r") rec.addMarker(true);
      else if (e.key.toLowerCase() === "p") listen();
      else if (e.key.toLowerCase() === "e") openEdit();
      else if (e.key === "Enter") void finish();
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  });

  // ---- göstermek üçin hasaplamalar
  const sec = live ? R.sec : detail?.duration ?? 0;
  const timer = String(Math.floor(sec / 60)).padStart(2, "0") + ":" + (sec % 60).toFixed(1).padStart(4, "0").replace(".", ",");
  const markers = live ? R.markers : detail?.marker_list ?? [];
  const total = live ? Math.max(60, sec * 1.1 + 10) : Math.max(60, sec);
  const head = Math.min(0.99, total ? sec / total : 0);
  const bars = useMemo(() => {
    const src = live ? R.peaks : staticPeaks;
    const step = live ? 0.25 : sec / Math.max(1, staticPeaks.length);
    return Array.from({ length: 200 }, (_, i) => {
      const a0 = (i / 200) * total, a1 = ((i + 1) / 200) * total;
      let m = 0;
      for (let k = Math.floor(a0 / step); k <= Math.min(src.length - 1, Math.floor(a1 / step)); k++) if (k >= 0) m = Math.max(m, src[k]);
      return { h: Math.round(3 + Math.min(1, Math.sqrt(m)) * 76), p: i / 200, has: m > 0 || a0 < sec };
    });
  }, [live, R.peaks, staticPeaks, total, sec]);
  const pageNow = detail?.paragraph_pages?.[para] ?? detail?.page_from ?? 1;
  const paraTs = (i: number) => {
    const marks = live ? R.paraMarks : detail?.para_marks ?? [];
    const m = marks.filter((x) => x.p === i);
    if (!m.length) return undefined;
    const start = m[m.length - 1].t;
    const nxt = marks.find((x) => x.t > start && x.p !== i);
    const end = nxt ? nxt.t : (i === para && live ? sec : undefined);
    if (end == null) return undefined;
    const d = Math.max(0, Math.round(end - start));
    return `${Math.floor(d / 60)}:${String(d % 60).padStart(2, "0")}`;
  };
  const rate = live ? R.sampleRate : detail?.sample_rate || micRate;
  const fmtLine = `${detail?.name ?? "bap"}.wav · ${rate ? khz(rate) : "—"} kHz · ${(detail?.channels ?? 1) === 1 ? "mono" : "stereo"}`;
  const first = Math.max(0, Math.min(para - 2, paras.length - 5));
  const shown = paras.slice(first, first + 5);
  const hasChapters = chapters.length > 0;

  return (
    <Shell title="Uzyn okamak" dimNav={0.35} dimTop={0.5}>
      <input ref={fileRef} type="file" accept=".pdf,.txt,application/pdf,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
      <div style={{ flex: 1, display: "flex", flexWrap: "wrap", minWidth: 0 }}>
        <nav aria-label="Baplar" style={{ flex: "1 1 260px", maxWidth: "100%", boxSizing: "border-box", padding: "22px 16px", borderRight: "1px solid var(--border-nav)", background: "var(--rail)", display: "flex", flexDirection: "column", gap: 14, opacity: active ? 0.55 : 1 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 2, padding: "0 8px" }}>
            <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Baplar</h2>
            <span className="sub">{source ? `${source.filename} · ${chapters.length} bap` : "Çeşme ýüklenmedi"}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {chapters.map((c) => {
              const on = c.id === selected;
              const v = chapterView(c, on, active && R.recId === c.id);
              return (
                <a key={c.id} href="#/uzyn" onClick={(e) => { e.preventDefault(); choose(c.id); }} style={{ display: "flex", alignItems: "center", gap: 10, padding: 10, borderRadius: 9, textDecoration: "none", color: "var(--text)", background: on ? "var(--surface-3)" : "transparent", border: `1px solid ${on ? "rgba(255,94,77,0.35)" : "transparent"}` }}>
                  <span style={{ width: 22, height: 22, flex: "none", borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", background: v.kind === "done" ? "var(--good)" : "transparent", border: `1.5px solid ${v.kind === "done" ? "var(--good)" : v.kind === "rec" ? "var(--text)" : v.kind === "now" ? "var(--rec)" : "var(--muted-4)"}` }}>
                    {v.kind === "done" ? <Icon name="check" size={12} stroke={2.6} color="#08180f" /> : null}
                    {v.kind === "now" ? <span className="dot" style={{ background: "var(--rec)" }} /> : null}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.title || c.name}</span>
                    <span style={{ fontSize: 11, color: v.stC }}>{v.st}</span>
                  </span>
                  <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>{dur(c.duration)}</span>
                </a>
              );
            })}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <Button variant="outline" size="md" disabled={active || uploading} style={{ fontWeight: 500 }} onClick={() => fileRef.current?.click()}><Icon name="upload" size={14} stroke={2} />{source ? "Başga çeşme" : "PDF / tekst ýükle"}</Button>
            {source ? <Button variant="outline" size="md" disabled={active} style={{ fontWeight: 500 }} onClick={openDefine}><Icon name="list" size={14} stroke={2} />Baplary kesgitle</Button> : null}
          </div>
          <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 6, padding: "12px 10px 0", borderTop: "1px solid var(--border-nav)", fontSize: 11, color: "var(--muted)" }}>
            <span>Her bap aýratyn faýl bolup ýazylýar</span>
            <span className="mono" style={{ color: "var(--text-4)" }}>{hasChapters ? `${chapters[0].name}.wav … ${chapters[chapters.length - 1].name}.wav` : "bap-01.wav …"}</span>
          </div>
        </nav>

        <main style={{ flex: "999 1 560px", minWidth: 0, boxSizing: "border-box", padding: "24px 40px", display: "flex", flexDirection: "column", gap: 20 }}>
          {!loaded || !detail ? (
            <EmptyState icon={<Icon name="book" size={30} color="var(--text)" />} title={uploading ? "Faýl işlenýär…" : hasChapters ? "Bap saýlaň" : "Uzyn okamak üçin kitap ýükläň"}
              text={hasChapters ? "Çep tarapdan okamaga başlajak bapyňyzy saýlaň." : "PDF ýa-da .txt faýlyny ýükläň. Baplar PDF mazmunyndan awtomatik çykarylar; mazmun ýok bolsa sahypa aralygy ýa-da başlyk nusgasy bilen özüňiz kesgitlärsiňiz."}>
              {!hasChapters ? (
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
                  <Button variant="primary" disabled={uploading} style={{ height: 46, padding: "0 20px", fontSize: 15, borderRadius: "var(--r-lg)" }} onClick={() => fileRef.current?.click()}>Faýl saýla</Button>
                  {source ? <Button variant="outline" style={{ height: 46, padding: "0 20px", fontSize: 15 }} onClick={openDefine}>Baplary kesgitle</Button> : null}
                </div>
              ) : null}
            </EmptyState>
          ) : (
            <>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, opacity: active ? 0.6 : 1 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                  <span className="sub">{source?.filename}</span>
                  <h2 style={{ margin: 0, fontSize: 20, fontWeight: 650, letterSpacing: "-0.01em" }}>{detail.title || detail.name}</h2>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <button type="button" aria-label="Öňki sahypa" className="icon-btn" onClick={() => gotoPage(-1)} style={{ width: 34, height: 34, borderColor: "var(--border-2)", color: "var(--text-3)" }}><Icon name="chevLeft" size={14} stroke={2} /></button>
                  <span className="mono" style={{ fontSize: 12, color: "var(--text-4)" }}>Sahypa {pageNow} / {source?.pages ?? "—"}</span>
                  <button type="button" aria-label="Indiki sahypa" className="icon-btn" onClick={() => gotoPage(1)} style={{ width: 34, height: 34, borderColor: "var(--border-2)", color: "var(--text-3)" }}><Icon name="chevRight" size={14} stroke={2} /></button>
                  <span style={{ width: 1, height: 20, background: "var(--border-2)", margin: "0 4px" }} />
                  <button type="button" aria-label="Teksti üýtget" title="Teksti üýtget (E)" disabled={active} className="icon-btn" onClick={openEdit} style={{ width: 34, height: 34, borderColor: "var(--border-2)", color: "var(--text-3)" }}><Icon name="edit" size={14} stroke={2} /></button>
                  <button type="button" aria-label="Ýazgy ölçegi" onClick={() => setFontBig((v) => !v)} className="icon-btn" style={{ width: "auto", height: 34, padding: "0 10px", borderColor: "var(--border-2)", color: "var(--text-3)", fontSize: 13, fontWeight: 600 }}>Aa</button>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 12, opacity: 0.7 }}>
                <div aria-label={`Paragraf ${para + 1} / ${paras.length}`} style={{ flex: 1, display: "grid", gridTemplateColumns: `repeat(${Math.max(1, paras.length)}, minmax(0, 1fr))`, gap: paras.length > 40 ? 1 : 4 }}>
                  {paras.map((_, i) => <span key={i} style={{ height: 4, borderRadius: 2, background: i < para ? "var(--muted-2)" : i === para ? "var(--rec)" : "var(--border-2)" }} />)}
                </div>
                <span className="mono" style={{ fontSize: 12, color: "var(--text-4)" }}>Paragraf {para + 1} / {paras.length}</span>
              </div>

              <article style={{ maxWidth: 780, display: "flex", flexDirection: "column", gap: 22 }}>
                {shown.map((text, k) => {
                  const i = first + k;
                  const read = i < para, now = i === para;
                  const fs = fontBig ? 1.12 : 1;
                  const ts = paraTs(i);
                  if (now) {
                    const ss = curSents;
                    return (
                      <div key={i} style={{ display: "grid", gridTemplateColumns: "52px minmax(0, 1fr)", gap: 16, margin: "0 -18px", padding: 18, borderRadius: "var(--r-card)", background: "var(--surface)", border: "1px solid var(--border-3)" }}>
                        <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, paddingTop: 8 }}>
                          <span className="dot" style={{ width: 10, height: 10, background: live ? "var(--rec)" : "var(--muted-2)", opacity: blink }} />
                          {ts ? <span className="mono" style={{ fontSize: 11, color: "var(--rec-soft)" }}>{ts}</span> : null}
                        </span>
                        <p style={{ margin: 0, fontSize: 24 * fs, lineHeight: 1.65, fontWeight: 500, color: "var(--text-hi)" }}>
                          {ss.map((x, si) => si === sent
                            ? <span key={si} style={{ background: "rgba(255,94,77,0.14)", borderRadius: 4, boxShadow: "0 2px 0 var(--rec)" }}>{x}{" "}</span>
                            : <span key={si} style={{ color: si < sent ? "var(--text-4)" : undefined }}>{x}{" "}</span>)}
                        </p>
                      </div>
                    );
                  }
                  return (
                    <div key={i} style={{ display: "grid", gridTemplateColumns: "52px minmax(0, 1fr)", gap: 16 }}>
                      <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, paddingTop: 5, textAlign: "right" }}>
                        {read ? <Icon name="check" size={14} stroke={2.4} color="var(--muted-2)" /> : <span className="mono" style={{ fontSize: 11, color: "var(--muted-2)" }}>{i + 1}</span>}
                        {read && ts ? <span className="mono" style={{ fontSize: 11, color: "var(--muted-2)" }}>{ts}</span> : null}
                      </span>
                      <p style={{ margin: 0, fontSize: 21 * fs, lineHeight: 1.7, color: read ? "var(--muted-2)" : "var(--text-3)" }}>{text}</p>
                    </div>
                  );
                })}
              </article>
            </>
          )}
        </main>
      </div>

      <section aria-label="Uzyn ýazgy wagt çyzgysy" style={{ boxSizing: "border-box", padding: "18px 28px 22px", borderTop: "1px solid rgba(255,94,77,0.3)", background: "#121316", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "12px 24px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
            <span className="badge rec" style={{ gap: 8 }}><span className="dot" style={{ background: live && !paused ? "var(--rec)" : "var(--muted-2)", opacity: blink }} />{R.phase === "finishing" ? "SAKLANÝAR" : live ? (paused ? "ARAKESME" : "ÝAZYLÝAR") : done ? "TAMAMLANDY" : "TAÝÝAR"}</span>
            <span className="mono" style={{ fontSize: 26, fontWeight: 500, color: live && !paused ? "var(--rec-soft)" : "var(--text-3)" }}>{timer}</span>
            <span className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>{fmtLine}</span>
            {live && R.pending > 0 ? <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>diske ýazylýar · {R.pending}</span> : null}
          </div>
          <div role={warn || R.error ? "alert" : undefined} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: "var(--r-lg)", background: warn || R.error ? "rgba(245,192,74,0.08)" : "#17191c", border: `1px solid ${warn || R.error ? "rgba(245,192,74,0.4)" : "#262a2f"}`, fontSize: 13, color: warn || R.error ? "var(--warn)" : "var(--text-3)" }}>
            <Icon name={warn || R.error ? "warn" : "bulb"} size={16} stroke={2} color="var(--warn)" />{R.error ?? warn ?? "Sözlemleriň arasynda ~1 sek duruň: awtomatik bölmek has takyk bolar"}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="mono" style={{ position: "relative", height: 14, fontSize: 10, color: "var(--muted-2)" }}>
            {Array.from({ length: Math.floor(total / 60) + 1 }, (_, i) => ((i * 60) / total) * 100 < 94 ? <span key={i} style={{ position: "absolute", left: ((i * 60) / total) * 100 + "%" }}>{String(i).padStart(2, "0") + ":00"}</span> : null)}
          </div>
          <div style={{ position: "relative", height: 96, borderRadius: "var(--r-lg)", background: "#0f1012", border: "1px solid var(--border-nav)", overflow: "hidden" }}>
            <div style={{ position: "absolute", left: 10, right: 10, top: 0, bottom: 0, display: "flex", alignItems: "center", gap: 1 }}>
              {bars.map((b, i) => {
                const after = b.p > head || (!b.has && !live);
                const liveBar = live && !after && b.p > head - 0.03;
                return <div key={i} style={{ flex: "1 1 0", minWidth: 1, height: after ? 2 : b.h, borderRadius: 1, background: after ? "var(--border-2)" : liveBar ? "var(--rec)" : "var(--wave)" }} />;
              })}
            </div>
            {markers.filter((m) => m.kind === "again").map((m) => (
              <div key={"z" + m.id} style={{ position: "absolute", top: 0, bottom: 0, left: (m.t / total) * 100 - 0.9 + "%", width: "1.79%", background: "rgba(245,192,74,0.16)", borderLeft: "1px dashed var(--warn)", borderRight: "1px dashed var(--warn)" }} />
            ))}
            {markers.map((m, i) => {
              const again = m.kind === "again";
              return (
                <div key={m.id}>
                  <div style={{ position: "absolute", top: 0, bottom: 0, left: (m.t / total) * 100 + "%", width: 2, background: again ? "var(--warn)" : "var(--text)" }} />
                  <span className="mono" style={{ position: "absolute", [i % 2 ? "bottom" : "top"]: 6, left: `calc(${(m.t / total) * 100}% + 4px)`, height: 18, padding: "0 6px", borderRadius: 4, background: again ? "var(--warn)" : "var(--text)", color: again ? "#1a1404" : "var(--bg)", fontSize: 10, fontWeight: 600, display: "inline-flex", alignItems: "center" }}>{m.label}</span>
                </div>
              );
            })}
            {live || done ? <div style={{ position: "absolute", top: 0, bottom: 0, left: head * 100 + "%", width: 2, background: "var(--rec)", boxShadow: "0 0 10px rgba(255,94,77,0.7)" }} /> : null}
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px 10px" }}>
          <button type="button" aria-label={!live ? "Ýazga başla" : paused ? "Dowam et" : "Arakesme"} disabled={!detail || R.phase === "finishing"} onClick={toggle} style={{ width: 60, height: 60, flex: "none", borderRadius: "50%", border: "none", background: live && !paused ? "var(--rec)" : live ? "var(--surface-4)" : "var(--rec)", display: "inline-flex", alignItems: "center", justifyContent: "center", marginRight: 6, boxShadow: live && !paused ? "0 0 0 6px rgba(255,94,77,0.14)" : "none", opacity: detail ? 1 : 0.4 }}>
            {live && !paused ? <Icon name="pause" size={20} color="#fff" /> : live ? <Icon name="play" size={22} color="#fff" /> : <span className="dot" style={{ width: 20, height: 20, background: "#fff" }} />}
          </button>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginRight: 12 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{!live ? "Ýazga başla" : paused ? "Dowam et" : "Arakesme"}</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--muted)" }}><Kbd>Space</Kbd>{live ? "dowam / sakla" : "başla"}</span>
          </div>
          <Button variant="outline" size="xl" disabled={!live} style={{ height: 44, padding: "0 12px 0 14px", fontWeight: 500 }} kbd="M" onClick={() => rec.addMarker(false)}><Icon name="flag" size={15} stroke={2} />Marker goş</Button>
          <Button variant="warn" size="xl" disabled={!live} style={{ height: 44, padding: "0 12px 0 14px" }} kbd="R" kbdStyle={{ color: "var(--warn)", borderColor: "rgba(245,192,74,0.4)" }} onClick={() => rec.addMarker(true)}><Icon name="retry" size={15} stroke={2} />Soňky sözlemi täzeden oka</Button>
          <Button variant="outline" size="xl" style={{ height: 44, padding: "0 12px 0 14px", fontWeight: 500 }} kbd="P" onClick={listen}><Icon name="play" size={13} />Diňle</Button>
          <span style={{ flex: "1 1 20px" }} />
          <Button variant="primary" size="xl" disabled={!active || R.phase === "finishing"} style={{ height: 44, padding: "0 12px 0 16px" }} kbd="Enter" kbdStyle={{ borderColor: "rgba(0,0,0,0.2)", background: "rgba(0,0,0,0.06)", color: "var(--bg)" }} onClick={() => void finish()}>Bölümi tamamla</Button>
          <Button variant="outline" size="xl" disabled={!done} style={{ height: 44, padding: "0 16px" }} onClick={() => void send()}><Icon name="arrowRight" size={15} stroke={2} />Deňleşdirmä iber</Button>
        </div>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>«Deňleşdirmä iber» bölüm tamamlanandan soň açylar. Täzeden okalan bölekler deňleşdirmede awtomatik aýrylar.{live ? " ↓ / ↑: indiki / öňki sözlem." : ""}</span>
      </section>
    </Shell>
  );
}
