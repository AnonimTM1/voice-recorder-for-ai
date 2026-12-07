import { useEffect, useMemo, useRef, useState } from "react";
import { Shell } from "../components/Shell";
import { Icon } from "../components/Icon";
import { Button, EmptyState } from "../components/ui";
import { ExportDialog } from "../components/ExportDialog";
import { EditBookForm, ImportBookForm, TrimForm } from "../components/BookTools";
import { api, type AlignPayload, type LongChapter, type LongDetail } from "../lib/api";
import { useLong } from "../lib/longStore";
import { comma } from "../lib/fmt";
import { useUI } from "../store";

const mmss = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.floor(s % 60);
  return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(r).padStart(2, "0");
};

const statusOf = (c: LongChapter, added: number) => {
  const st = c.align.state;
  if (st === "running" || st === "queued") return { t: `Deňleşdirilýär… ${Math.round(c.align.progress)}%`, c: "var(--warn)" };
  if (c.status === "aligned") return { t: added ? `Deňleşdirildi · ${added} klip` : "Deňleşdirildi", c: "var(--good)" };
  if (st === "done") return { t: "Barlamaga garaşýar", c: "var(--warn)" };
  if (st === "error") return { t: "Deňleşdirme şowsuz", c: "var(--rec)" };
  return { t: "Import edildi", c: "var(--text-3)" };
};

function Step({ n, title, state, children }: { n: number; title: string; state?: "done" | "todo"; children: React.ReactNode }) {
  return (
    <section className="card card-pad" aria-label={title} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ width: 24, height: 24, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 650, background: state === "done" ? "var(--good)" : "var(--surface-4)", color: state === "done" ? "#08180f" : "var(--text)" }}>
          {state === "done" ? <Icon name="check" size={13} stroke={2.6} color="#08180f" /> : n}
        </span>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{title}</h2>
      </div>
      {children}
    </section>
  );
}

export function SesliKitap() {
  const toast = useUI((s) => s.toast);
  const go = useUI((s) => s.go);
  const openModal = useUI((s) => s.openModal);
  const all = useLong((s) => s.chapters);
  const loaded = useLong((s) => s.loaded);
  const books = useMemo(() => all.filter((c) => c.origin === "import"), [all]);
  const [sel, setSel] = useState<number | null>(null);
  const [d, setD] = useState<LongDetail | null>(null);
  const [al, setAl] = useState<AlignPayload | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => { void useLong.getState().fetch(); }, []);
  useEffect(() => { if (sel == null || !books.some((b) => b.id === sel)) setSel(books[books.length - 1]?.id ?? null); }, [books, sel]);
  const cur = books.find((b) => b.id === sel) ?? null;
  const sig = cur ? `${cur.id}|${cur.duration}|${cur.status}|${cur.align.state}|${cur.words}|${cur.title}` : "";

  useEffect(() => {
    if (!cur) { setD(null); setAl(null); setPeaks([]); return; }
    let off = false;
    void api.get<LongDetail>(`/api/long/${cur.id}`).then((r) => { if (!off) setD(r); }).catch(() => {});
    void api.get<{ peaks: number[] }>(`/api/long/${cur.id}/peaks?n=260`).then((r) => { if (!off) setPeaks(r.peaks); }).catch(() => {});
    if (cur.align.state === "done" || cur.status === "aligned") void api.get<AlignPayload>(`/api/align/${cur.id}`).then((r) => { if (!off) setAl(r); }).catch(() => {});
    else setAl(null);
    return () => { off = true; };
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps

  const busy = !!cur && (cur.align.state === "running" || cur.align.state === "queued");
  const aligned = !!cur && (cur.align.state === "done" || cur.status === "aligned");
  const added = al?.summary.added ?? 0;
  const paras = d?.paragraphs_list ?? [];

  const openImport = () => openModal({ title: "Kitap import (ses + tekst)", body: <ImportBookForm />, actions: <span /> });
  const send = async () => {
    if (!cur) return;
    try {
      await api.post("/api/align/jobs", { recording_id: cur.id });
      toast(`${cur.title || cur.name}: deňleşdirme başlandy`, "good");
      go("denles", { id: String(cur.id) });
    } catch (e) { toast((e as Error).message, "bad"); }
  };
  const remove = () => {
    if (!cur) return;
    openModal({
      title: "Kitap pozulsynmy?", body: <span>«{cur.title || cur.name}» bapy we onuň sesi <b>trash/long/</b> papkasyna göçürilýär. Maglumat toplumyna eýýäm goşulan klipler <b>pozulmaýar</b>.</span>,
      actions: (<><Button variant="outline" onClick={() => useUI.getState().closeModal()}>Ýatyr</Button>
        <Button variant="danger" onClick={async () => { useUI.getState().closeModal(); try { await api.del(`/api/long/${cur.id}`); await useLong.getState().fetch(); } catch (e) { toast((e as Error).message, "bad"); } }}>Poz</Button></>),
    });
  };

  return (
    <Shell title="Sesli kitap" dimNav={0.35} dimTop={0.5}>
      <div style={{ flex: 1, display: "flex", flexWrap: "wrap", minWidth: 0 }}>
        <nav aria-label="Kitaplar" style={{ flex: "1 1 260px", maxWidth: "100%", boxSizing: "border-box", padding: "22px 16px", borderRight: "1px solid var(--border-nav)", background: "var(--rail)", display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 2, padding: "0 8px" }}>
            <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Sesli kitaplar</h2>
            <span className="sub">{books.length ? `${books.length} kitap` : "Entek import edilmedi"}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {books.map((c) => {
              const on = c.id === sel; const v = statusOf(c, on ? added : 0);
              return (
                <a key={c.id} href="#/kitap" onClick={(e) => { e.preventDefault(); setSel(c.id); }} style={{ display: "flex", flexDirection: "column", gap: 3, padding: 10, borderRadius: 9, textDecoration: "none", color: "var(--text)", background: on ? "var(--surface-3)" : "transparent", border: `1px solid ${on ? "rgba(255,94,77,0.35)" : "transparent"}` }}>
                  <span style={{ fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title || c.name}</span>
                  <span style={{ fontSize: 11, color: v.c }}>{v.t} · {mmss(c.duration)}</span>
                </a>
              );
            })}
          </div>
          <Button variant="outline" size="md" style={{ fontWeight: 500 }} onClick={openImport}><Icon name="upload" size={14} stroke={2} />Kitap import (mp3 + tekst)</Button>
          <div style={{ marginTop: "auto", padding: "12px 10px 0", borderTop: "1px solid var(--border-nav)", fontSize: 11, color: "var(--muted)", lineHeight: 1.5 }}>
            Akym: import → sesi kes → tekst → deňleşdirme → klipler → STT eksport.
          </div>
        </nav>

        <main style={{ flex: "999 1 560px", minWidth: 0, boxSizing: "border-box", padding: "24px 40px", display: "flex", flexDirection: "column", gap: 16 }}>
          {!loaded || !cur ? (
            <EmptyState icon={<Icon name="book" size={30} color="var(--text)" />} title="Sesli kitaby maglumat toplumyna öwüriň"
              text="Taýýar sesli kitaby (mp3 ýa-da başga ses) we onuň tekstini import ediň. Soňra başyny/soňuny kesip, awtomatik sözlemlere bölüp, STT eğitimi üçin klipler döredersiňiz.">
              <Button variant="primary" style={{ height: 46, padding: "0 20px", fontSize: 15, borderRadius: "var(--r-lg)" }} onClick={openImport}>Kitap import et</Button>
            </EmptyState>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 3, flex: "1 1 240px", minWidth: 0 }}>
                  <h1 style={{ margin: 0, fontSize: 22, fontWeight: 650 }}>{cur.title || cur.name}</h1>
                  <span className="sub">{cur.name} · {mmss(cur.duration)} · {comma(cur.words / 1000, 1)} müň söz · {cur.paragraphs} paragraf · {comma(cur.sample_rate / 1000, 1)} kHz</span>
                </div>
                <Button variant="ghost" size="sm" onClick={remove}>Poz</Button>
              </div>

              <Step n={1} title="Ses: başyny we soňuny kes" state={undefined}>
                <div aria-hidden style={{ height: 64, display: "flex", alignItems: "center", gap: 1, background: "var(--surface-2)", border: "1px solid var(--border-3)", borderRadius: "var(--r-md)", padding: "0 2px", overflow: "hidden" }}>
                  {peaks.map((p, i) => <span key={i} style={{ flex: 1, minWidth: 1, height: `${Math.max(3, p * 100)}%`, background: "var(--muted-2)", borderRadius: 1 }} />)}
                </div>
                <audio ref={audio} controls preload="none" src={`/audio/long/${cur.id}`} style={{ width: "100%", height: 36 }} />
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <Button variant="outline" disabled={!d || busy || cur.status === "aligned"} onClick={() => d && openModal({ title: `${cur.title || cur.name} · sesiň başyny / soňuny kes`, body: <TrimForm d={d} />, actions: <span /> })}>Sesi kes (baş / soň)</Button>
                  <span className="sub">{cur.status === "aligned" ? "Klipler goşulandan soň ses kesilmeýär." : "Tanyşdyryş, mazmun we reklama bölekleri aýrylýar. Asyl nusga long/.orig/ içinde."}</span>
                </div>
              </Step>

              <Step n={2} title="Tekst" state={undefined}>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, lineHeight: 1.6, color: "var(--text-2)" }}>
                  {paras.slice(0, 2).map((p, i) => <p key={i} style={{ margin: 0 }}>{p.length > 260 ? p.slice(0, 260) + "…" : p}</p>)}
                  {paras.length > 3 ? <p style={{ margin: 0, color: "var(--muted)" }}>… {paras.length - 3} paragraf …</p> : null}
                  {paras.length > 2 ? <p style={{ margin: 0 }}>{paras[paras.length - 1].length > 260 ? "…" + paras[paras.length - 1].slice(-260) : paras[paras.length - 1]}</p> : null}
                </div>
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <Button variant="outline" disabled={!d || busy} onClick={() => d && openModal({ title: `${cur.title || cur.name} · tekst`, body: <EditBookForm d={d} />, actions: <span /> })}>Teksti üýtget</Button>
                  <span className="sub">Sesde aýdylmaýan başlyk/sahypa belgilerini aýyryň; tekst ses bilen gabat gelmeli.</span>
                </div>
              </Step>

              <Step n={3} title="Deňleşdirme (sözlemlere bölmek)" state={aligned ? "done" : undefined}>
                {busy ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ height: 8, borderRadius: 999, background: "var(--surface-4)", overflow: "hidden" }}><div style={{ width: `${cur.align.progress}%`, height: "100%", background: "var(--good)" }} /></div>
                    <span className="sub">{cur.align.detail || "Işlenýär…"} · {Math.round(cur.align.progress)}%</span>
                  </div>
                ) : aligned && al ? (
                  <span style={{ fontSize: 13 }}>{al.summary.count} segment · <b style={{ color: al.summary.low ? "var(--warn)" : "var(--good)" }}>{al.summary.low}</b> pes ynamly (barlamaly) · maglumat toplumyna goşulan: <b>{al.summary.added}</b></span>
                ) : cur.align.state === "error" ? (
                  <span style={{ fontSize: 13, color: "var(--rec)" }}>{cur.align.error || "Näbelli ýalňyşlyk"}</span>
                ) : <span className="sub">MMS_FA bilen tekst sese deňleşdirilýär, her sözlem aýratyn klip bolýar. GPU-da 1 sagatlyk kitap birnäçe minut alýar.</span>}
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  {!aligned && !busy ? <Button variant="primary" onClick={send}><Icon name="arrowRight" size={15} stroke={2} />Deňleşdirmä iber</Button> : null}
                  {aligned ? <Button variant="primary" onClick={() => go("denles", { id: String(cur.id) })}>{cur.status === "aligned" ? "Segmentlere seret" : "Barla we klipleri goş"}</Button> : null}
                  {aligned && cur.status !== "aligned" ? <Button variant="outline" onClick={send}>Täzeden deňleşdir</Button> : null}
                </div>
              </Step>

              <Step n={4} title="Maglumat toplumy we STT eksport" state={added > 0 ? "done" : undefined}>
                <span className="sub lh">Deňleşdirmede tassyklanan segmentler <b>clips/</b> içine WAV + TXT bolup goşulýar. «STT eksport» 16 kHz WAV-lar, <b>train.csv / val.csv</b> we wav2vec2 betigi üçin <b>final_part.csv</b> (audio,text,duration,source) ýazýar.</span>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <Button variant="outline" onClick={() => setExportOpen(true)}>STT eksport…</Button>
                  <Button variant="ghost" onClick={() => go("toplum")}>Maglumat toplumyny aç</Button>
                </div>
              </Step>
            </>
          )}
        </main>
      </div>
      {exportOpen ? <ExportDialog kind="stt" onClose={() => setExportOpen(false)} onToast={toast} /> : null}
    </Shell>
  );
}
