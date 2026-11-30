import { useMemo, useState } from "react";
import { Shell, useTick } from "../components/Shell";
import { Icon } from "../components/Icon";
import { Button, StatusBadge, Waveform, type ClipStatus } from "../components/ui";
import { CLIPS, type ClipRow } from "../mock/data";
import { comma, db as fdb, rnd } from "../lib/fmt";
import { useUI } from "../store";

const CHIPS: { k: "all" | ClipStatus; l: string; n: string; dot: string }[] = [
  { k: "all", l: "Hemmesi", n: "1 732", dot: "var(--text-3)" },
  { k: "ok", l: "OK", n: "1 604", dot: "var(--good)" },
  { k: "warn", l: "Duýduryş", n: "96", dot: "var(--warn)" },
  { k: "bad", l: "Ret edildi", n: "32", dot: "var(--rec)" },
  { k: "none", l: "Tekstsiz", n: "0", dot: "var(--muted-2)" },
];

const iconBtn = { background: "transparent" } as const;

export function VeriSeti() {
  const bos = useUI((s) => s.variant.bos) === "1";
  const go = useUI((s) => s.go);
  const toast = useUI((s) => s.toast);
  const openModal = useUI((s) => s.openModal);
  const closeModal = useUI((s) => s.closeModal);
  const t = useTick(120, !bos);
  const [rows, setRows] = useState<ClipRow[]>(CLIPS);
  const [sel, setSel] = useState(1731);
  const [checked, setChecked] = useState<Record<number, boolean>>({ 1730: true, 1726: true });
  const [filter, setFilter] = useState<"all" | ClipStatus>("all");
  const [query, setQuery] = useState("");
  const [expOpen, setExpOpen] = useState(!bos);
  const [editId, setEditId] = useState<number | null>(1729);
  const [userEdit, setUserEdit] = useState(false);
  const [editText, setEditText] = useState(CLIPS.find((r) => r.id === 1729)!.text);
  const [statusMenu, setStatusMenu] = useState(false);

  const shown = useMemo(() => rows.filter((r) => (filter === "all" || r.st === filter) && (!query || r.text.toLowerCase().includes(query.toLowerCase()) || ("tk_00" + r.id).includes(query))), [rows, filter, query]);
  const cur = rows.find((r) => r.id === sel) ?? rows[1];
  const nChecked = Object.keys(checked).length;
  const pulse = Math.round(2 + 3 * Math.abs(Math.sin(t * 0.15)));

  const big = useMemo(() => Array.from({ length: 90 }, (_, i) => {
    const edge = i < 6 || i > 82;
    const a = edge ? 0.05 + rnd(i, 12.9898, 4.1) * 0.05 : (0.4 + 0.4 * Math.sin(i * 0.2)) * (0.45 + 0.55 * rnd(i + 300, 12.9898, 4.1));
    return { h: Math.max(2, Math.round(a * 100)), c: edge ? "var(--muted-4)" : "var(--text-3)" };
  }), []);

  const wave = (r: ClipRow) => Array.from({ length: 20 }, (_, i) => {
    const edge = i < 2 || i > 17;
    let a = edge ? 0.1 : 0.35 + 0.65 * rnd(r.id * 31 + i, 12.9898, 4.1);
    if (r.st === "warn") a *= 0.5;
    const clipBar = r.st === "bad" && (i === 7 || i === 12);
    return { h: clipBar ? 26 : Math.max(2, Math.round(a * 22)), c: clipBar ? "var(--rec)" : sel === r.id ? "var(--text)" : "var(--muted-2)" };
  });

  const words = cur.text.trim().split(/\s+/).length;
  const durN = parseFloat(cur.dur.replace(",", "."));
  const metrics = [
    { l: "Uzynlyk", v: cur.dur + " sek", c: "var(--text)" },
    { l: "Ortaça dereje", v: fdb(cur.db, 0) + " dB", c: cur.db < -24 ? "var(--warn)" : cur.db > -6 ? "var(--rec-soft)" : "var(--text)" },
    { l: "Iň ýokary", v: cur.st === "bad" ? "0,0 dBFS" : "−6,9 dB", c: cur.st === "bad" ? "var(--rec-soft)" : "var(--text)" },
    { l: "Fon sesi", v: "−58 dB", c: "var(--good-soft)" },
    { l: "SNR", v: "39 dB", c: "var(--text)" },
    { l: "Klipping", v: cur.st === "bad" ? "2 nokat" : "0", c: cur.st === "bad" ? "var(--rec-soft)" : "var(--text)" },
    { l: "Sözler", v: String(words), c: "var(--text)" },
    { l: "Gürleýiş tizligi", v: comma(words / durN, 1) + " söz/sek", c: "var(--text)" },
  ];

  const removeRows = (ids: number[]) => {
    setRows((rs) => rs.filter((r) => !ids.includes(r.id)));
    setChecked((c) => { const n = { ...c }; ids.forEach((i) => delete n[i]); return n; });
    toast(`${ids.length} klip trash/ papkasyna göçürildi · yzyna alyp bolýar`, "warn");
  };
  const confirmDelete = (ids: number[]) =>
    openModal({
      title: ids.length > 1 ? `${ids.length} klipi pozmak` : "Klipi pozmak",
      body: "Faýllar trash/ papkasyna göçürilýär we yzyna alnyp bilner. Ses faýlyny hiç haçan yzyna dolanyp bolmajak görnüşde pozmaýarys.",
      actions: (<><Button variant="outline" onClick={closeModal}>Ýatyr</Button><Button variant="danger" onClick={() => { closeModal(); removeRows(ids); }}>Poz</Button></>),
    });

  const setStatus = (st: ClipStatus) => {
    const ids = Object.keys(checked).map(Number);
    setRows((rs) => rs.map((r) => (ids.includes(r.id) ? { ...r, st } : r)));
    setStatusMenu(false);
    toast(`${ids.length} klipiň ýagdaýy üýtgedildi`, "good");
  };

  if (bos) {
    return (
      <Shell title="Maglumat toplumy" total="0 min">
        <PathBar bos pulse={pulse} expOpen={false} toggle={() => {}} />
        <main style={{ flex: 1, boxSizing: "border-box", padding: "40px 28px", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ boxSizing: "border-box", width: "100%", maxWidth: 760, padding: 48, borderRadius: 20, background: "var(--surface)", border: "1px solid var(--border)", display: "flex", flexWrap: "wrap", gap: 40, alignItems: "center" }}>
            <div style={{ flex: "1 1 300px", display: "flex", flexDirection: "column", gap: 18 }}>
              <span style={{ width: 60, height: 60, borderRadius: 16, background: "var(--surface-4)", border: "1px solid var(--border-3)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name="folderPlus" size={26} color="var(--text)" /></span>
              <h2 style={{ margin: 0, fontSize: 26, fontWeight: 650, letterSpacing: "-0.02em" }}>Papka birikdirilmedik</h2>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: "var(--text-4)" }}>Ýazgylaryňyz saklanýan papkany saýlaň. Ses Ýazgy ony janly yzarlar we täze faýllary tablisa awtomatik goşar.</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                <Button variant="primary" onClick={() => toast("Papka saýlamak 2-nji ädimde backend bilen birleşer", "warn")}>Papka saýla</Button>
                <Button variant="outline" onClick={() => toast("Täze taslama döretmek 2-nji ädimde backend bilen birleşer", "warn")}>Täze taslama döret</Button>
              </div>
            </div>
            <div style={{ flex: "1 1 240px", display: "flex", flexDirection: "column", gap: 10 }}>
              <span className="sub">Garaşylýan gurluş</span>
              <pre className="mono" style={{ margin: 0, padding: "16px 18px", borderRadius: "var(--r-xl)", background: "#0f1012", border: "1px solid var(--border)", fontSize: 13, lineHeight: 1.7, color: "var(--text-3)", whiteSpace: "pre" }}>{`türkmen-ses-v1/
├─ wavs/
│  ├─ tk_000001.wav
│  ├─ tk_000002.wav
│  └─ …
└─ metadata.csv`}</pre>
              <span className="sub">metadata.csv bolmasa, ilkinji ýazgy bilen awtomatik dörediler.</span>
            </div>
          </div>
        </main>
      </Shell>
    );
  }

  return (
    <Shell title="Maglumat toplumy">
      <PathBar pulse={pulse} expOpen={expOpen} toggle={() => setExpOpen((v) => !v)} onPick={(k) => { setExpOpen(false); toast(`${k} eksport 5-nji ädimde işjeňleşer`, "warn"); }} />
      <div style={{ flex: 1, display: "flex", flexWrap: "wrap", minWidth: 0 }}>
        <main style={{ flex: "999 1 560px", minWidth: 0, boxSizing: "border-box", padding: "16px 24px 24px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <label style={{ flex: "1 1 220px", display: "flex", alignItems: "center", gap: 8, height: 38, padding: "0 12px", borderRadius: "var(--r-md)", background: "var(--surface)", border: "1px solid var(--border-2)" }}>
              <Icon name="search" size={15} stroke={2} color="var(--muted)" />
              <input type="search" aria-label="Gözleg" placeholder="Tekst ýa-da faýl ady boýunça gözle" value={query} onChange={(e) => setQuery(e.target.value)} style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", color: "var(--text)", fontSize: 13 }} />
            </label>
            {[["Uzynlyk", "1–15 sek"], ["Tertip", "Täzeler öňde"]].map(([a, b]) => (
              <Button key={a} variant="outline" size="md" style={{ background: "var(--surface)", color: "var(--text-3)", borderColor: "var(--border-2)", fontWeight: 400 }} onClick={() => toast(`${a} süzgüji 5-nji ädimde işjeňleşer`, "warn")}>
                <span style={{ color: "var(--muted)" }}>{a}</span>{b}<Icon name="chevDown" size={14} stroke={2} />
              </Button>
            ))}
          </div>
          <div aria-label="Ýagdaý boýunça süzgüç" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {CHIPS.map((c) => {
              const on = filter === c.k;
              return (
                <button key={c.k} type="button" aria-pressed={on} onClick={() => setFilter(c.k)} style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 32, padding: "0 12px", borderRadius: 999, border: `1px solid ${on ? "var(--border-5)" : "var(--border-2)"}`, background: on ? "var(--border-2)" : "transparent", color: on ? "var(--text-hi)" : "var(--text-3)", fontSize: 13, fontWeight: 500 }}>
                  <span className="dot" style={{ width: 7, height: 7, background: c.dot }} />{c.l}<span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>{c.n}</span>
                </button>
              );
            })}
          </div>

          {nChecked > 0 ? (
            <div style={{ position: "relative", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 10px", padding: "8px 10px 8px 14px", borderRadius: "var(--r-lg)", background: "#1c1f23", border: "1px solid var(--border-3)" }}>
              <span style={{ fontSize: 13, fontWeight: 600, marginRight: 6 }}>{nChecked} saýlandy</span>
              <Button variant="outline" size="sm" onClick={() => setStatusMenu((v) => !v)}>Ýagdaýy üýtget<Icon name="chevDown" size={14} stroke={2} /></Button>
              {statusMenu ? (
                <div role="menu" style={{ position: "absolute", top: 46, left: 100, zIndex: 6, padding: 6, borderRadius: 10, background: "var(--surface-3)", border: "1px solid var(--border-3)", boxShadow: "var(--shadow-menu)", display: "flex", flexDirection: "column", gap: 2 }}>
                  {(["ok", "warn", "bad"] as ClipStatus[]).map((s) => (
                    <button key={s} role="menuitem" type="button" onClick={() => setStatus(s)} style={{ display: "flex", padding: "6px 10px", border: "none", background: "transparent", borderRadius: 6 }}><StatusBadge status={s} /></button>
                  ))}
                </div>
              ) : null}
              <Button variant="outline" size="sm" onClick={() => toast(`${nChecked} klip täzeden normalizasiýa edildi`, "good")}>Täzeden normalizasiýa et</Button>
              <Button variant="danger" size="sm" onClick={() => confirmDelete(Object.keys(checked).map(Number))}>Poz</Button>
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
              {shown.length === 0 ? (
                <div style={{ padding: "28px 12px", textAlign: "center", fontSize: 13, color: "var(--muted)", borderTop: "1px solid var(--border-soft)" }}>Süzgüje laýyk klip tapylmady</div>
              ) : null}
              {shown.map((r) => {
                const on = sel === r.id;
                const editing = editId === r.id;
                const file = `tk_00${r.id}.wav`;
                return (
                  <div key={r.id} role="row" className="trow tbody-row" style={{ background: on ? "#1b1e22" : r.isNew ? "rgba(61,214,140,0.05)" : "transparent", boxShadow: `inset 2px 0 0 ${on ? "var(--text)" : "transparent"}` }}>
                    <input type="checkbox" aria-label={`${file} saýla`} checked={!!checked[r.id]} onChange={() => setChecked((c) => { const n = { ...c }; if (n[r.id]) delete n[r.id]; else n[r.id] = true; return n; })} style={{ width: 16, height: 16, margin: 0, accentColor: "var(--text)" }} />
                    <button type="button" className="round-btn" aria-label={`${file} diňle`} onClick={() => { setSel(r.id); toast(`${file} diňlenýär`); }}><Icon name="play" size={10} /></button>
                    <Waveform bars={wave(r)} height={26} />
                    <button type="button" onClick={() => setSel(r.id)} className="mono" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, padding: 0, border: "none", background: "transparent", color: "var(--text-3)", fontSize: 12, textAlign: "left" }}>
                      {file}{r.isNew ? <span style={{ fontFamily: "var(--font-sans)", fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", color: "var(--good-soft)" }}>TÄZE</span> : null}
                    </button>
                    {editing ? (
                      <input className="input" type="text" aria-label="Tekst" autoFocus={userEdit} value={editText} onChange={(e) => setEditText(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, text: editText } : x))); setEditId(null); toast("Tekst ýatda saklandy (.txt hem täzelendi)", "good"); } if (e.key === "Escape") setEditId(null); }}
                        style={{ width: "100%", height: 34, padding: "0 10px", borderRadius: 7, borderColor: "var(--muted-3)", background: "var(--bg)", color: "var(--text-hi)" }} />
                    ) : (
                      <span onDoubleClick={() => { setUserEdit(true); setEditId(r.id); setEditText(r.text); }} title="Üýtgetmek üçin iki gezek basyň" style={{ fontSize: 13, color: "var(--text-2)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.text}</span>
                    )}
                    <span className="mono" style={{ textAlign: "right", fontSize: 12, color: "var(--text-3)" }}>{r.dur}</span>
                    <span className="mono" style={{ textAlign: "right", fontSize: 12, color: r.db > -6 ? "var(--rec-soft)" : r.db < -24 ? "var(--warn)" : "var(--text-4)" }}>{fdb(r.db, 0)}</span>
                    <span style={{ justifySelf: "start" }}><StatusBadge status={r.st} /></span>
                    <span style={{ display: "flex", justifyContent: "flex-end", gap: 4 }}>
                      <button type="button" className="icon-btn sm" aria-label={`${file} täzeden ýaz`} style={iconBtn} onClick={() => go("sozlem", { durum: "", tekrar: String(r.id) })}><Icon name="retry" size={14} stroke={2} /></button>
                      <button type="button" className="icon-btn sm" aria-label={`${file} poz`} style={iconBtn} onClick={() => confirmDelete([r.id])}><Icon name="trash" size={14} stroke={2} /></button>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, fontSize: 12, color: "var(--muted)" }}>
            <span>{shown.length} klip görkezilýär · jemi 2 sag 24 min</span>
            <span className="mono">1 / 193 sahypa</span>
          </div>
        </main>

        <aside aria-label="Klip jikme-jigi" style={{ flex: "1 1 340px", boxSizing: "border-box", padding: "18px 22px 24px", borderLeft: "1px solid var(--border-nav)", background: "var(--rail)", display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <span className="mono" style={{ fontSize: 15, fontWeight: 600 }}>tk_00{cur.id}.wav</span>
              <span className="sub" >{cur.dur} sek · 44,1 kHz · 16 bit · mono</span>
            </div>
            <StatusBadge status={cur.st} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ position: "relative", height: 120, borderRadius: "var(--r-lg)", background: "var(--surface-2)", border: "1px solid var(--border)", overflow: "hidden" }}>
              <div style={{ position: "absolute", inset: "0 8px", display: "flex", alignItems: "center", gap: 1 }}>
                {big.map((b, i) => <span key={i} style={{ flex: "1 1 0", height: b.h, borderRadius: 1, background: b.c }} />)}
              </div>
              <div style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: "6%", background: "rgba(14,15,17,0.72)" }} />
              <div style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: "8%", background: "rgba(14,15,17,0.72)" }} />
              {[{ k: "Başlangyç kesgiji", p: { left: "6%" } }, { k: "Soňky kesgiji", p: { right: "8%" } }].map((h) => (
                <div key={h.k} aria-label={h.k} style={{ position: "absolute", top: 0, bottom: 0, width: 3, background: "var(--text)", cursor: "ew-resize", ...h.p }}>
                  <span style={{ position: "absolute", top: "50%", left: -5, width: 13, height: 28, marginTop: -14, borderRadius: 4, background: "var(--text)", boxShadow: "0 2px 6px rgba(0,0,0,0.5)" }} />
                </div>
              ))}
            </div>
            <div className="mono" style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--text-4)" }}><span>Başy kesilýär: 0,28 sek</span><span>Soňy: 0,40 sek</span></div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="outline" size="md" style={{ flex: 1, height: 40, fontWeight: 500 }} kbd="P" onClick={() => toast(`tk_00${cur.id}.wav diňlenýär`)}><Icon name="play" size={14} />Diňle</Button>
            <Button variant="outline" size="md" style={{ flex: 1, height: 40, fontWeight: 500 }} kbd="R" onClick={() => go("sozlem", { tekrar: String(cur.id) })}>Täzeden ýaz</Button>
          </div>
          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span className="sub">Tekst</span>
            <textarea key={cur.id} rows={3} defaultValue={cur.text} style={{ boxSizing: "border-box", width: "100%", padding: "10px 12px", borderRadius: "var(--r-md)", border: "1px solid var(--border-3)", background: "var(--surface-2)", color: "var(--text-hi)", fontSize: 14, lineHeight: 1.5, resize: "vertical", outline: "none" }} />
          </label>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span className="sub">Hil görkezijileri</span>
            <div className="grid-metrics">
              {metrics.map((m) => (
                <div key={m.l}><span style={{ fontSize: 11, color: "var(--muted)" }}>{m.l}</span><span className="mono" style={{ fontSize: 14, fontWeight: 500, color: m.c }}>{m.v}</span></div>
              ))}
            </div>
          </div>
          <div style={{ marginTop: "auto", display: "flex", gap: 8 }}>
            <Button variant="primary" style={{ flex: 1, height: 42, borderRadius: "var(--r-md)" }} onClick={() => toast("Klip ýatda saklandy", "good")}>Ýatda sakla</Button>
            <button type="button" aria-label="Klipi poz" className="icon-btn" style={{ width: 42, height: 42, borderRadius: 9, borderColor: "var(--bad-bd)", color: "var(--rec-soft)" }} onClick={() => confirmDelete([cur.id])}><Icon name="trash" size={16} stroke={2} /></button>
          </div>
        </aside>
      </div>
          </Shell>
  );
}

function PathBar({ bos, pulse, expOpen, toggle, onPick }: { bos?: boolean; pulse: number; expOpen: boolean; toggle: () => void; onPick?: (k: string) => void }) {
  const items = [
    { k: "Piper", tag: "TTS", t: "Piper formaty", s: "wavs/ + metadata.csv · 22,05 kHz", mono: true },
    { k: "STT", tag: "STT", t: "STT formaty (wav2vec2)", s: "16 kHz · train / test · transcript.tsv", mono: true },
    { k: "Statistika", tag: "", t: "Statistika hasabaty", s: "Uzynlyk, dereje we ýagdaý boýunça CSV" },
  ];
  return (
    <div style={{ position: "relative", boxSizing: "border-box", padding: "18px 28px 14px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, borderBottom: "1px solid var(--border-soft)" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 14px", minWidth: 0 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 10, height: 36, padding: "0 12px", borderRadius: 8, background: "var(--surface)", border: "1px solid var(--border-2)", minWidth: 0 }}>
          <Icon name="folder" size={16} color="var(--text-4)" />
          <span className="mono" style={{ fontSize: 12, color: bos ? "var(--muted)" : "var(--text-2)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{bos ? "Papka saýlanmady" : "~/ses-yazgy/türkmen-ses-v1/wavs"}</span>
        </span>
        {bos ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 28, padding: "0 10px", borderRadius: 999, background: "var(--surface-3)", border: "1px solid var(--border-2)", color: "var(--text-4)", fontSize: 12, fontWeight: 600 }}><span className="dot" style={{ width: 7, height: 7, background: "var(--muted-3)" }} />Yzarlanmaýar</span>
        ) : (
          <>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 28, padding: "0 10px", borderRadius: 999, background: "var(--good-bg)", border: "1px solid rgba(61,214,140,0.28)", color: "var(--good-soft)", fontSize: 12, fontWeight: 600 }}>
              <span className="dot" style={{ width: 7, height: 7, background: "var(--good)", boxShadow: `0 0 0 ${pulse}px rgba(61,214,140,0.25)` }} />Janly yzarlanýar
            </span>
            <span style={{ fontSize: 12, color: "var(--text-4)" }}>Täze faýl goşuldy: <span className="mono" style={{ color: "var(--text)" }}>tk_001732.wav</span> · 14 sek öň</span>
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
