import { useEffect, useRef, useState } from "react";
import { Shell, useTick } from "../components/Shell";
import { Icon } from "../components/Icon";
import { Button, Segmented, StatusBadge, Switch, Waveform, type ClipStatus } from "../components/ui";
import { comma, db as fdb } from "../lib/fmt";
import { useUI } from "../store";
import { api } from "../lib/api";
import { useClips, type ClipItem } from "../lib/clipsStore";
import { useProject } from "../lib/live";
import { usePlayer } from "../audio/player";
import { TrimWave, type Range, type TrimHandle } from "../components/TrimWave";
import { ExportDialog, type ExportKind } from "../components/ExportDialog";

const CHIPS: { k: "all" | ClipStatus; l: string; dot: string }[] = [
  { k: "all", l: "Hemmesi", dot: "var(--text-3)" },
  { k: "ok", l: "OK", dot: "var(--good)" },
  { k: "warn", l: "Duýduryş", dot: "var(--warn)" },
  { k: "bad", l: "Ret edildi", dot: "var(--rec)" },
  { k: "none", l: "Tekstsiz", dot: "var(--muted-2)" },
];
const SORTS: [string, string][] = [["new", "Täzeler öňde"], ["old", "Köneler öňde"], ["dur", "Uzynlar öňde"], ["dur_asc", "Gysgalar öňde"], ["name", "Faýl ady"], ["level", "Dereje (pesler öňde)"]];
const DURS: [string, string, number | undefined, number | undefined][] = [["all", "Hemmesi", undefined, undefined], ["ideal", "1–15 sek", 1, 15], ["short", "< 1 sek", 0, 0.999], ["long", "> 15 sek", 15.001, undefined]];

const fmtDur = (d: number) => comma(d, 1);
const hms = (s: number) => { if (s < 60) return `${Math.round(s)} sek`; const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} sag ${m} min` : `${m} min`; };
const spaced = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

export function VeriSeti() {
  const forceBos = useUI((s) => s.variant.bos) === "1";
  const project = useProject((s) => s.project);
  const bos = forceBos || !project;
  const go = useUI((s) => s.go);
  const toast = useUI((s) => s.toast);
  const openModal = useUI((s) => s.openModal);
  const closeModal = useUI((s) => s.closeModal);
  const t = useTick(120, !bos);
  const { items, total, pages, counts, totalDuration, query, setQuery, fetch: refetch, lastAdded, error } = useClips();
  const { playingId, play } = usePlayer();
  const [sel, setSel] = useState<number | null>(null);
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [expOpen, setExpOpen] = useState(false);
  const [menu, setMenu] = useState<null | "sort" | "dur" | "status">(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [search, setSearch] = useState("");
  const [range, setRange] = useState<Range>({ start: 0, end: 0 });
  const [wavePlaying, setWavePlaying] = useState(false);
  const [exportKind, setExportKind] = useState<ExportKind | null>(null);
  const wave_ref = useRef<TrimHandle>(null);
  const [dn, setDn] = useState<{ strength: "light" | "medium"; highpass: boolean; hum: 0 | 50 | 60 }>({ strength: "light", highpass: true, hum: 0 });
  const [dnPrev, setDnPrev] = useState<{ url: string; before: number; after: number } | null>(null);
  const [dnBusy, setDnBusy] = useState(false);
  const [dnPlay, setDnPlay] = useState<null | "orig" | "clean">(null);
  const abAudio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => { if (!bos) void refetch(); }, [bos, refetch]);
  useEffect(() => {
    const id = setTimeout(() => { if (search !== query.q) setQuery({ q: search }); }, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const cur: ClipItem | undefined = items.find((c) => c.id === sel) ?? items[0];
  // gysga ýol: P — saýlanan klipi diňle
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || bos) return;
      if (e.key.toLowerCase() === "p" && cur) wave_ref.current?.toggle();
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [cur, play, bos]);

  const nChecked = Object.keys(checked).length;
  const pulse = Math.round(2 + 3 * Math.abs(Math.sin(t * 0.15)));
  const ids = () => Object.keys(checked).map(Number);

  const wave = (c: ClipItem) => (c.mini.length ? c.mini : Array.from({ length: 20 }, () => 0.05)).map((p) => ({
    h: Math.max(2, Math.round(Math.sqrt(p) * 22)),
    c: c.clip_events > 0 && p > 0.94 ? "var(--rec)" : cur?.id === c.id ? "var(--text)" : "var(--muted-2)",
  }));

  const bulk = async (action: string, status?: string, msg?: string, options?: object) => {
    try {
      const r = await api.post<{ done: number; errors: unknown[] }>("/api/clips/bulk", { ids: ids(), action, status, options });
      toast(`${msg ?? "Tamam"} · ${r.done} klip`, r.errors.length ? "warn" : "good");
      if (action === "delete") setChecked({});
      void refetch();
    } catch (e) { toast((e as Error).message, "bad"); }
  };
  const confirmDelete = (list: number[]) =>
    openModal({
      title: list.length > 1 ? `${list.length} klipi pozmak` : "Klipi pozmak",
      body: "Faýllar trash/clips/ papkasyna göçürilýär we yzyna alnyp bilner. Ses faýlyny hiç haçan yzyna dolanyp bolmajak görnüşde pozmaýarys.",
      actions: (<><Button variant="outline" onClick={closeModal}>Ýatyr</Button><Button variant="danger" onClick={async () => {
        closeModal();
        try {
          const r = await api.post<{ done: number }>("/api/clips/bulk", { ids: list, action: "delete" });
          setChecked({});
          toast(`${r.done} klip trash/clips/ papkasyna göçürildi`, "warn");
          void refetch();
        } catch (e) { toast((e as Error).message, "bad"); }
      }}>Poz</Button></>),
    });
  const saveText = async (c: ClipItem, text: string) => {
    try {
      const r = await fetch(`/api/clips/${c.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      if (!r.ok) throw new Error((await r.json()).detail);
      toast("Tekst ýatda saklandy (.txt hem täzelendi)", "good");
      void refetch();
    } catch (e) { toast((e as Error).message, "bad"); }
  };

  function openFolder(kind: "open" | "create") {
    let path = "";
    openModal({
      title: kind === "open" ? "Taslama papkasyny aç" : "Täze taslama döret",
      body: (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <span>{kind === "open" ? "project.db bar bolan papkanyň doly ýoly:" : "Täze taslama üçin papkanyň doly ýoly (ýok bolsa döredilýär):"}</span>
          <input className="input mono" autoFocus placeholder="C:\Users\...\turkmen-ses-v1" onChange={(e) => (path = e.target.value)} style={{ width: "100%" }} />
        </div>
      ),
      actions: (<><Button variant="outline" onClick={closeModal}>Ýatyr</Button><Button variant="primary" onClick={async () => {
        try { await api.post(`/api/project/${kind}`, { path }); closeModal(); toast("Taslama açyldy", "good"); void refetch(); } catch (e) { toast((e as Error).message, "bad"); }
      }}>{kind === "open" ? "Aç" : "Döret"}</Button></>),
    });
  }

  const cutLead = cur ? Math.max(0, range.start) : 0;
  const cutTail = cur ? Math.max(0, cur.duration - range.end) : 0;
  const trimmed = cutLead > 0.01 || cutTail > 0.01;
  const applyTrim = async () => {
    if (!cur) return;
    try {
      const r = await api.post<{ clip: ClipItem }>(`/api/clips/${cur.id}/trim`, { start: range.start, end: range.end });
      toast(`Kesildi: ${comma(r.clip.duration, 2)} sek · asyl .orig/ içinde saklanýar`, "good");
      void refetch();
    } catch (e) { toast((e as Error).message, "bad"); }
  };
  const revertTrim = async () => {
    if (!cur) return;
    try { await api.post(`/api/clips/${cur.id}/revert-trim`); toast("Asyl nusga dikeldildi", "good"); void refetch(); }
    catch (e) { toast((e as Error).message, "bad"); }
  };

  const stopAb = () => { abAudio.current?.pause(); abAudio.current = null; setDnPlay(null); };
  const playAb = (which: "orig" | "clean") => {
    if (!cur) return;
    if (dnPlay === which) { stopAb(); return; }
    stopAb();
    wave_ref.current?.stop();
    const url = which === "orig" ? `/audio/${cur.id}?v=${Math.round(cur.mtime)}` : dnPrev!.url;
    const a = new Audio(url);
    a.onended = () => setDnPlay(null);
    abAudio.current = a;
    void a.play();
    setDnPlay(which);
  };
  useEffect(() => { stopAb(); setDnPrev(null); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [cur?.id, cur?.mtime]);
  useEffect(() => { setDnPrev(null); stopAb(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [dn.strength, dn.highpass, dn.hum]);
  const dnBody = () => ({ strength: dn.strength, highpass: dn.highpass, hum_hz: dn.hum });
  const previewDenoise = async () => {
    if (!cur) return;
    setDnBusy(true);
    try {
      const r = await api.post<{ url: string; noise_before_db: number; noise_after_db: number }>(`/api/clips/${cur.id}/denoise-preview`, dnBody());
      setDnPrev({ url: r.url, before: r.noise_before_db, after: r.noise_after_db });
    } catch (e) { toast((e as Error).message, "bad"); }
    setDnBusy(false);
  };
  const applyDenoise = async () => {
    if (!cur) return;
    setDnBusy(true);
    try {
      await api.post(`/api/clips/${cur.id}/denoise`, dnBody());
      toast("Gürültü azaldyldy · öňki nusga .orig/ içinde saklandy", "good");
      setDnPrev(null);
      void refetch();
    } catch (e) { toast((e as Error).message, "bad"); }
    setDnBusy(false);
  };
  const bulkDenoise = () =>
    openModal({
      title: `${ids().length} klipde gürültüni azaltmak`,
      body: `Hafif güýç, 75 Hz süzgüç bilen. Her klipiň öňki nusgasy clips/.orig/ içinde saklanýar. Netijäni bir klipde A/B diňläp barlamagy maslahat berýäris.`,
      actions: (<><Button variant="outline" onClick={closeModal}>Ýatyr</Button><Button variant="primary" onClick={() => { closeModal(); void bulk("denoise", undefined, "Gürültü azaldyldy", { strength: "light", highpass: true, hum_hz: 0 }); }}>Ulan</Button></>),
    });

  const curDur = cur ? cur.duration : 0;
  const words = cur?.text ? cur.text.trim().split(/\s+/).length : 0;
  const metrics = cur ? [
    { l: "Uzynlyk", v: fmtDur(curDur) + " sek", c: cur.reasons.some((r) => r.code.includes("short") || r.code === "long") ? "var(--warn)" : "var(--text)" },
    { l: "Ortaça dereje", v: fdb(cur.rms_db, 0) + " dB", c: cur.rms_db < -24 ? "var(--warn)" : cur.rms_db > -6 ? "var(--rec-soft)" : "var(--text)" },
    { l: "Iň ýokary", v: fdb(cur.peak_db, 1) + " dB", c: cur.peak_db >= -0.5 ? "var(--rec-soft)" : "var(--text)" },
    { l: "Fon sesi", v: cur.noise_db == null ? "—" : fdb(cur.noise_db, 0) + " dB", c: cur.noise_db != null && cur.noise_db > -45 ? "var(--warn)" : "var(--good-soft)" },
    { l: "SNR", v: cur.noise_db == null ? "—" : Math.round(cur.rms_db - cur.noise_db) + " dB", c: "var(--text)" },
    { l: "Klipping", v: cur.clip_events ? `${cur.clip_events} nokat` : "0", c: cur.clip_events ? "var(--rec-soft)" : "var(--text)" },
    { l: "Sözler", v: String(words), c: "var(--text)" },
    { l: "Gürleýiş tizligi", v: curDur ? comma(words / curDur, 1) + " söz/sek" : "—", c: "var(--text)" },
  ] : [];

  if (bos) {
    return (
      <Shell title="Maglumat toplumy">
        <PathBar bos pulse={pulse} expOpen={false} toggle={() => {}} />
        <main style={{ flex: 1, boxSizing: "border-box", padding: "40px 28px", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ boxSizing: "border-box", width: "100%", maxWidth: 760, padding: 48, borderRadius: 20, background: "var(--surface)", border: "1px solid var(--border)", display: "flex", flexWrap: "wrap", gap: 40, alignItems: "center" }}>
            <div style={{ flex: "1 1 300px", display: "flex", flexDirection: "column", gap: 18 }}>
              <span style={{ width: 60, height: 60, borderRadius: 16, background: "var(--surface-4)", border: "1px solid var(--border-3)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name="folderPlus" size={26} color="var(--text)" /></span>
              <h2 style={{ margin: 0, fontSize: 26, fontWeight: 650, letterSpacing: "-0.02em" }}>Papka birikdirilmedik</h2>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: "var(--text-4)" }}>Ýazgylaryňyz saklanýan papkany saýlaň. Ses Ýazgy ony janly yzarlar we täze faýllary tablisa awtomatik goşar.</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                <Button variant="primary" onClick={() => openFolder("open")}>Papka saýla</Button>
                <Button variant="outline" onClick={() => openFolder("create")}>Täze taslama döret</Button>
              </div>
            </div>
            <div style={{ flex: "1 1 240px", display: "flex", flexDirection: "column", gap: 10 }}>
              <span className="sub">Garaşylýan gurluş</span>
              <pre className="mono" style={{ margin: 0, padding: "16px 18px", borderRadius: "var(--r-xl)", background: "#0f1012", border: "1px solid var(--border)", fontSize: 13, lineHeight: 1.7, color: "var(--text-3)", whiteSpace: "pre" }}>{`türkmen-ses-v1/
├─ clips/
│  ├─ tk_000001.wav
│  ├─ tk_000001.txt
│  └─ …
└─ project.db`}</pre>
              <span className="sub">clips/ içindäki WAV faýllary (we şol ada .txt) özi tablisa düşer.</span>
            </div>
          </div>
        </main>
      </Shell>
    );
  }

  const sortLabel = SORTS.find(([k]) => k === query.sort)?.[1] ?? "";
  const durKey = DURS.find(([, , a, b]) => a === query.min_dur && b === query.max_dur)?.[0] ?? "all";
  const durLabel = DURS.find(([k]) => k === durKey)?.[1] ?? "";
  const addedAgo = lastAdded ? Math.max(0, Math.round((Date.now() - lastAdded.at) / 1000)) : null;

  return (
    <Shell title="Maglumat toplumy">
      <PathBar pulse={pulse} path={project ? project.path + "\\clips" : ""} added={lastAdded && addedAgo != null && addedAgo < 3600 ? { file: lastAdded.file, ago: addedAgo } : null} expOpen={expOpen} toggle={() => setExpOpen((v) => !v)} onPick={(k) => { setExpOpen(false); setExportKind(k === "Piper" ? "piper" : k === "STT" ? "stt" : "stats"); }} />
      <div style={{ flex: 1, display: "flex", flexWrap: "wrap", minWidth: 0 }}>
        <main style={{ flex: "999 1 560px", minWidth: 0, boxSizing: "border-box", padding: "16px 24px 24px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ position: "relative", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <label style={{ flex: "1 1 220px", display: "flex", alignItems: "center", gap: 8, height: 38, padding: "0 12px", borderRadius: "var(--r-md)", background: "var(--surface)", border: "1px solid var(--border-2)" }}>
              <Icon name="search" size={15} stroke={2} color="var(--muted)" />
              <input type="search" aria-label="Gözleg" placeholder="Tekst ýa-da faýl ady boýunça gözle" value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", color: "var(--text)", fontSize: 13 }} />
            </label>
            {([["dur", "Uzynlyk", durLabel], ["sort", "Tertip", sortLabel]] as const).map(([k, a, b]) => (
              <Button key={k} variant="outline" size="md" aria-expanded={menu === k} style={{ background: "var(--surface)", color: "var(--text-3)", borderColor: "var(--border-2)", fontWeight: 400 }} onClick={() => setMenu(menu === k ? null : k)}>
                <span style={{ color: "var(--muted)" }}>{a}</span>{b}<Icon name="chevDown" size={14} stroke={2} />
              </Button>
            ))}
            {menu === "dur" || menu === "sort" ? (
              <div role="menu" style={{ position: "absolute", zIndex: 6, top: 44, right: menu === "sort" ? 0 : 150, minWidth: 190, padding: 6, borderRadius: 10, background: "var(--surface-3)", border: "1px solid var(--border-3)", boxShadow: "var(--shadow-menu)", display: "flex", flexDirection: "column" }}>
                {(menu === "sort" ? SORTS.map(([k, l]) => ({ k, l, on: k === query.sort })) : DURS.map(([k, l]) => ({ k, l, on: k === durKey }))).map((o) => (
                  <button key={o.k} role="menuitem" type="button" onClick={() => {
                    if (menu === "sort") setQuery({ sort: o.k });
                    else { const d = DURS.find(([k]) => k === o.k)!; setQuery({ min_dur: d[2], max_dur: d[3] }); }
                    setMenu(null);
                  }} style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", border: "none", borderRadius: 6, background: o.on ? "var(--border)" : "transparent", color: "var(--text)", fontSize: 13, textAlign: "left" }}>{o.l}{o.on ? <Icon name="check" size={13} stroke={2.4} color="var(--good-soft)" /> : null}</button>
                ))}
              </div>
            ) : null}
          </div>
          <div aria-label="Ýagdaý boýunça süzgüç" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {CHIPS.map((c) => {
              const on = query.status === c.k;
              return (
                <button key={c.k} type="button" aria-pressed={on} onClick={() => setQuery({ status: c.k })} style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 32, padding: "0 12px", borderRadius: 999, border: `1px solid ${on ? "var(--border-5)" : "var(--border-2)"}`, background: on ? "var(--border-2)" : "transparent", color: on ? "var(--text-hi)" : "var(--text-3)", fontSize: 13, fontWeight: 500 }}>
                  <span className="dot" style={{ width: 7, height: 7, background: c.dot }} />{c.l}<span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>{spaced(counts[c.k] ?? 0)}</span>
                </button>
              );
            })}
          </div>

          {nChecked > 0 ? (
            <div style={{ position: "relative", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 10px", padding: "8px 10px 8px 14px", borderRadius: "var(--r-lg)", background: "#1c1f23", border: "1px solid var(--border-3)" }}>
              <span style={{ fontSize: 13, fontWeight: 600, marginRight: 6 }}>{nChecked} saýlandy</span>
              <Button variant="outline" size="sm" onClick={() => setMenu(menu === "status" ? null : "status")}>Ýagdaýy üýtget<Icon name="chevDown" size={14} stroke={2} /></Button>
              {menu === "status" ? (
                <div role="menu" style={{ position: "absolute", top: 46, left: 100, zIndex: 6, padding: 6, borderRadius: 10, background: "var(--surface-3)", border: "1px solid var(--border-3)", boxShadow: "var(--shadow-menu)", display: "flex", flexDirection: "column", gap: 2 }}>
                  {(["ok", "warn", "bad"] as ClipStatus[]).map((s) => (
                    <button key={s} role="menuitem" type="button" onClick={() => { setMenu(null); void bulk("status", s, "Ýagdaý üýtgedildi"); }} style={{ display: "flex", padding: "6px 10px", border: "none", background: "transparent", borderRadius: 6 }}><StatusBadge status={s} /></button>
                  ))}
                  <button role="menuitem" type="button" onClick={() => { setMenu(null); void bulk("status", "auto", "Awtomatik kalite dikeldildi"); }} style={{ padding: "6px 10px", border: "none", background: "transparent", borderRadius: 6, color: "var(--text-4)", fontSize: 12, textAlign: "left" }}>Awtomatik (barlagdan)</button>
                </div>
              ) : null}
              <Button variant="outline" size="sm" onClick={() => void bulk("normalize", undefined, "Täzeden normalizasiýa edildi (asyl .orig/-de)")}>Täzeden normalizasiýa et</Button>
              <Button variant="outline" size="sm" onClick={bulkDenoise}>Gürültüni azalt</Button>
              <Button variant="danger" size="sm" onClick={() => confirmDelete(ids())}>Poz</Button>
              <span style={{ flex: 1 }} />
              <Button variant="ghost" size="sm" onClick={() => setChecked({})}>Saýlawy aýyr</Button>
            </div>
          ) : null}

          <div style={{ borderRadius: "var(--r-xl)", border: "1px solid var(--border)", background: "var(--surface-2)", overflowX: "auto" }}>
            <div role="table" aria-label="Kliplar" className="table">
              <div role="row" className="trow thead">
                <span /><span />
                <span role="columnheader">Tolkun</span><span role="columnheader">Faýl</span><span role="columnheader">Tekst</span>
                <span role="columnheader" style={{ textAlign: "right" }}>Sek</span><span role="columnheader" style={{ textAlign: "right" }}>dB</span>
                <span role="columnheader">Ýagdaý</span><span role="columnheader" style={{ textAlign: "right" }}>Iş</span>
              </div>
              {items.length === 0 ? (
                <div style={{ padding: "28px 12px", textAlign: "center", fontSize: 13, color: "var(--muted)", borderTop: "1px solid var(--border-soft)" }}>
                  {error ? `Ýalňyşlyk: ${error}` : counts.all === 0 ? "Entek klip ýok. clips/ papkasyna WAV goýuň ýa-da Sözlem ýazgysyndan ýazyň." : "Süzgüje laýyk klip tapylmady"}
                </div>
              ) : null}
              {items.map((r) => {
                const on = cur?.id === r.id;
                const editing = editId === r.id;
                return (
                  <div key={r.id} role="row" className="trow tbody-row" style={{ background: on ? "#1b1e22" : r.is_new ? "rgba(61,214,140,0.05)" : "transparent", boxShadow: `inset 2px 0 0 ${on ? "var(--text)" : "transparent"}` }}>
                    <input type="checkbox" aria-label={`${r.file} saýla`} checked={!!checked[r.id]} onChange={() => setChecked((c) => { const n = { ...c }; if (n[r.id]) delete n[r.id]; else n[r.id] = true; return n; })} style={{ width: 16, height: 16, margin: 0, accentColor: "var(--text)" }} />
                    <button type="button" className="round-btn" aria-label={`${r.file} diňle`} onClick={() => { setSel(r.id); play(r.id); }}><Icon name={playingId === r.id ? "pause" : "play"} size={10} /></button>
                    <Waveform bars={wave(r)} height={26} />
                    <button type="button" onClick={() => setSel(r.id)} className="mono" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, padding: 0, border: "none", background: "transparent", color: "var(--text-3)", fontSize: 12, textAlign: "left" }}>
                      {r.file}{r.is_new ? <span style={{ fontFamily: "var(--font-sans)", fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", color: "var(--good-soft)" }}>TÄZE</span> : null}
                    </button>
                    {editing ? (
                      <input className="input" type="text" aria-label="Tekst" autoFocus value={editText} onChange={(e) => setEditText(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { void saveText(r, editText); setEditId(null); } if (e.key === "Escape") setEditId(null); }}
                        onBlur={() => setEditId(null)}
                        style={{ width: "100%", height: 34, padding: "0 10px", borderRadius: 7, borderColor: "var(--muted-3)", background: "var(--bg)", color: "var(--text-hi)" }} />
                    ) : (
                      <span onDoubleClick={() => { setEditId(r.id); setEditText(r.text ?? ""); }} title="Üýtgetmek üçin iki gezek basyň" style={{ fontSize: 13, color: r.text ? "var(--text-2)" : "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.text ?? "— tekst ýok —"}</span>
                    )}
                    <span className="mono" style={{ textAlign: "right", fontSize: 12, color: "var(--text-3)" }}>{fmtDur(r.duration)}</span>
                    <span className="mono" style={{ textAlign: "right", fontSize: 12, color: r.rms_db > -6 ? "var(--rec-soft)" : r.rms_db < -24 ? "var(--warn)" : "var(--text-4)" }}>{fdb(r.rms_db, 0)}</span>
                    <span style={{ justifySelf: "start" }} title={r.reasons.map((x) => x.text).join("\n")}><StatusBadge status={r.status} /></span>
                    <span style={{ display: "flex", justifyContent: "flex-end", gap: 4 }}>
                      <button type="button" className="icon-btn sm" aria-label={`${r.file} täzeden ýaz`} style={{ background: "transparent" }} onClick={() => go("sozlem", { tekrar: String(r.id) })}><Icon name="retry" size={14} stroke={2} /></button>
                      <button type="button" className="icon-btn sm" aria-label={`${r.file} poz`} style={{ background: "transparent" }} onClick={() => confirmDelete([r.id])}><Icon name="trash" size={14} stroke={2} /></button>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 12, color: "var(--muted)" }}>
            <span>{items.length} klip görkezilýär{total !== items.length ? ` (${total} laýyk)` : ""} · jemi {hms(totalDuration)}</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <button type="button" className="icon-btn sm" aria-label="Öňki sahypa" disabled={query.page <= 1} onClick={() => { useClips.setState({ query: { ...query, page: query.page - 1 } }); void refetch(); }}><Icon name="chevLeft" size={13} stroke={2} /></button>
              <span className="mono">{query.page} / {pages} sahypa</span>
              <button type="button" className="icon-btn sm" aria-label="Indiki sahypa" disabled={query.page >= pages} onClick={() => { useClips.setState({ query: { ...query, page: query.page + 1 } }); void refetch(); }}><Icon name="chevRight" size={13} stroke={2} /></button>
            </span>
          </div>
        </main>

        <aside aria-label="Klip jikme-jigi" style={{ flex: "1 1 340px", boxSizing: "border-box", padding: "18px 22px 24px", borderLeft: "1px solid var(--border-nav)", background: "var(--rail)", display: "flex", flexDirection: "column", gap: 16 }}>
          {cur ? (
            <>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                  <span className="mono" style={{ fontSize: 15, fontWeight: 600 }}>{cur.file}</span>
                  <span className="sub">{fmtDur(cur.duration)} sek · {String(cur.sample_rate / 1000).replace(".", ",")} kHz · mono</span>
                </div>
                <StatusBadge status={cur.status} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <TrimWave ref={wave_ref} clipId={cur.id} version={Math.round(cur.mtime)} duration={cur.duration} onRange={setRange} onPlaying={setWavePlaying} />
                <div className="mono" style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--text-4)" }}><span>Başy kesilýär: {comma(cutLead, 2)} sek</span><span>Soňy: {comma(cutTail, 2)} sek</span></div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Button variant="outline" size="sm" disabled={!trimmed} onClick={() => void applyTrim()}><Icon name="scissors" size={13} stroke={2} />Kes</Button>
                  <Button variant="ghost" size="sm" disabled={!trimmed} onClick={() => wave_ref.current?.reset()}>Tutawaçlary dikelt</Button>
                  <Button variant="ghost" size="sm" disabled={!cur.has_orig} onClick={() => void revertTrim()}>Asyl nusga</Button>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                  <span className="sub">Gürültüni azalt <span style={{ color: "var(--muted-2)" }}>· asyl .orig/ içinde saklanýar</span></span>
                  <Segmented label="Gürültü güýji" value={dn.strength} onChange={(v) => setDn((d) => ({ ...d, strength: v }))} options={[{ value: "light", label: "Hafif" }, { value: "medium", label: "Orta" }]} />
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                    <span style={{ fontSize: 13 }}>75 Hz süzgüç <span className="sub">(fan / yrgyldy)</span></span>
                    <Switch on={dn.highpass} onChange={(v) => setDn((d) => ({ ...d, highpass: v }))} label="75 Hz süzgüç" />
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 13 }}>Şebeke uğultusy</span>
                    <Segmented label="Uğultu çentigi" value={String(dn.hum)} onChange={(v) => setDn((d) => ({ ...d, hum: Number(v) as 0 | 50 | 60 }))} options={[{ value: "0", label: "Ýok" }, { value: "50", label: "50 Hz" }, { value: "60", label: "60 Hz" }]} />
                  </div>
                  {dnPrev ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ display: "flex", gap: 8 }}>
                        <Button variant={dnPlay === "orig" ? "primary" : "outline"} size="sm" style={{ flex: 1 }} onClick={() => playAb("orig")}><Icon name={dnPlay === "orig" ? "pause" : "play"} size={12} />Asyl</Button>
                        <Button variant={dnPlay === "clean" ? "primary" : "outline"} size="sm" style={{ flex: 1 }} onClick={() => playAb("clean")}><Icon name={dnPlay === "clean" ? "pause" : "play"} size={12} />Arassalanan</Button>
                      </div>
                      <span className="mono" style={{ fontSize: 11, color: "var(--text-4)" }}>Fon sesi: {fdb(dnPrev.before, 0)} → {fdb(dnPrev.after, 0)} dB</span>
                    </div>
                  ) : null}
                  <div style={{ display: "flex", gap: 8 }}>
                    <Button variant="outline" size="sm" disabled={dnBusy} onClick={() => void previewDenoise()}>{dnBusy && !dnPrev ? "Taýýarlanýar…" : dnPrev ? "Täzeden barla" : "Barla (A/B)"}</Button>
                    <Button variant="primary" size="sm" disabled={dnBusy || !dnPrev} onClick={() => void applyDenoise()}>Ulan</Button>
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <Button variant="outline" size="md" style={{ flex: 1, height: 40, fontWeight: 500 }} kbd="P" onClick={() => wave_ref.current?.toggle()}><Icon name={wavePlaying ? "pause" : "play"} size={14} />{wavePlaying ? "Duruz" : "Diňle"}</Button>
                <Button variant="outline" size="md" style={{ flex: 1, height: 40, fontWeight: 500 }} kbd="R" onClick={() => go("sozlem", { tekrar: String(cur.id) })}>Täzeden ýaz</Button>
              </div>
              <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="sub">Tekst</span>
                <textarea key={cur.id + (cur.text ?? "")} id="detail-text" rows={3} defaultValue={cur.text ?? ""} placeholder="Tekst ýok" style={{ boxSizing: "border-box", width: "100%", padding: "10px 12px", borderRadius: "var(--r-md)", border: "1px solid var(--border-3)", background: "var(--surface-2)", color: "var(--text-hi)", fontSize: 14, lineHeight: 1.5, resize: "vertical", outline: "none" }} />
              </label>
              {cur.reasons.length ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {cur.reasons.map((r) => <span key={r.code} className={`badge ${r.sev === "bad" ? "bad" : "warn"} sm`}>{r.text}</span>)}
                </div>
              ) : null}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <span className="sub">Hil görkezijileri</span>
                <div className="grid-metrics">
                  {metrics.map((m) => <div key={m.l}><span style={{ fontSize: 11, color: "var(--muted)" }}>{m.l}</span><span className="mono" style={{ fontSize: 14, fontWeight: 500, color: m.c }}>{m.v}</span></div>)}
                </div>
                {cur.lufs != null ? <span className="sub mono">LUFS {fdb(cur.lufs, 1)}</span> : null}
              </div>
              <div style={{ marginTop: "auto", display: "flex", gap: 8 }}>
                <Button variant="primary" style={{ flex: 1, height: 42, borderRadius: "var(--r-md)" }} onClick={() => void saveText(cur, (document.getElementById("detail-text") as HTMLTextAreaElement).value)}>Ýatda sakla</Button>
                <button type="button" aria-label="Klipi poz" className="icon-btn" style={{ width: 42, height: 42, borderRadius: 9, borderColor: "var(--bad-bd)", color: "var(--rec-soft)" }} onClick={() => confirmDelete([cur.id])}><Icon name="trash" size={16} stroke={2} /></button>
              </div>
            </>
          ) : <span style={{ fontSize: 13, color: "var(--muted)" }}>Klip saýlanmady.</span>}
        </aside>
      </div>
      {exportKind ? <ExportDialog kind={exportKind} onClose={() => setExportKind(null)} onToast={toast} /> : null}
    </Shell>
  );
}

function PathBar({ bos, pulse, expOpen, toggle, onPick, path, added }: { bos?: boolean; pulse: number; expOpen: boolean; toggle: () => void; onPick?: (k: string) => void; path?: string; added?: { file: string; ago: number } | null }) {
  const items = [
    { k: "Piper", tag: "TTS", t: "Piper formaty", s: "wavs/ + metadata.csv · 22,05 kHz", mono: true },
    { k: "STT", tag: "STT", t: "STT formaty (wav2vec2)", s: "16 kHz · train / val · CSV (path,text)", mono: true },
    { k: "Statistika", tag: "", t: "Statistika hasabaty", s: "Uzynlyk, dereje we ýagdaý boýunça CSV" },
  ];
  return (
    <div style={{ position: "relative", boxSizing: "border-box", padding: "18px 28px 14px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, borderBottom: "1px solid var(--border-soft)" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 14px", minWidth: 0 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 10, height: 36, padding: "0 12px", borderRadius: 8, background: "var(--surface)", border: "1px solid var(--border-2)", minWidth: 0 }}>
          <Icon name="folder" size={16} color="var(--text-4)" />
          <span className="mono" style={{ fontSize: 12, color: bos ? "var(--muted)" : "var(--text-2)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{bos ? "Papka saýlanmady" : path}</span>
        </span>
        {bos ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 28, padding: "0 10px", borderRadius: 999, background: "var(--surface-3)", border: "1px solid var(--border-2)", color: "var(--text-4)", fontSize: 12, fontWeight: 600 }}><span className="dot" style={{ width: 7, height: 7, background: "var(--muted-3)" }} />Yzarlanmaýar</span>
        ) : (
          <>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 28, padding: "0 10px", borderRadius: 999, background: "var(--good-bg)", border: "1px solid rgba(61,214,140,0.28)", color: "var(--good-soft)", fontSize: 12, fontWeight: 600 }}>
              <span className="dot" style={{ width: 7, height: 7, background: "var(--good)", boxShadow: `0 0 0 ${pulse}px rgba(61,214,140,0.25)` }} />Janly yzarlanýar
            </span>
            {added ? <span style={{ fontSize: 12, color: "var(--text-4)" }}>Täze faýl goşuldy: <span className="mono" style={{ color: "var(--text)" }}>{added.file}</span> · {added.ago} sek öň</span> : null}
          </>
        )}
      </div>
      <button type="button" aria-expanded={expOpen} disabled={bos} onClick={toggle} style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 38, padding: "0 14px", borderRadius: "var(--r-md)", border: "none", background: bos ? "var(--border)" : "var(--text)", color: bos ? "var(--muted-2)" : "var(--bg)", fontSize: 14, fontWeight: 600 }}>
        <Icon name="download" size={15} stroke={2} />Eksport<Icon name="chevDown" size={14} stroke={2} />
      </button>
      {expOpen && !bos ? (
        <div role="menu" aria-label="Eksport formatlary" style={{ position: "absolute", zIndex: 5, top: 62, right: 28, boxSizing: "content-box", width: 330, padding: 6, borderRadius: "var(--r-xl)", background: "var(--surface-3)", border: "1px solid var(--border-3)", boxShadow: "var(--shadow-menu)", display: "flex", flexDirection: "column" }}>
          {items.map((it, i) => (
            <div key={it.k}>
              {i === 2 ? <div style={{ height: 1, margin: "4px 8px", background: "var(--border-2)" }} /> : null}
              <button type="button" role="menuitem" onClick={() => onPick?.(it.k)} style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "10px 12px", borderRadius: 8, border: "none", background: i === 0 ? "var(--border)" : "transparent", color: "var(--text)", textAlign: "left", width: "100%" }}>
                <span className="mono" style={{ width: 32, height: 32, flex: "none", borderRadius: 8, background: "var(--border-3)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 600 }}>
                  {it.tag || <Icon name="bars" size={15} stroke={2} />}
                </span>
                <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{it.t}</span>
                  <span className={it.mono ? "mono" : ""} style={{ fontSize: it.mono ? 11 : 12, color: "var(--text-4)" }}>{it.s}</span>
                </span>
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
