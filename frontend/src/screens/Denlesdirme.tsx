import { useMemo, useState } from "react";
import { Shell, useTick } from "../components/Shell";
import { Icon } from "../components/Icon";
import { Button } from "../components/ui";
import { comma, rnd } from "../lib/fmt";
import { useUI } from "../store";

const DEFS = [
  { n: 41, d: 5.2, c: 0.97, text: "Köpetdag Türkmenistanyň günorta serhedi boýunça uzalyp gidýär." },
  { n: 42, d: 6.8, c: 0.94, text: "Onuň iň belent depesi deňiz derejesinden üç müň metrden hem ýokary galýar." },
  { n: 43, d: 4.1, c: 0.62, text: "Dag eteklerinde gadymy obalar ýerleşýär." },
  { n: 44, d: 7.4, c: 0.91, text: "Ýazyna jülgeler gyzyl lälelerden doly bolýar we syýahatçylar bu gözelligi görmäge gelýärler.", drag: true },
  { n: 45, d: 6.0, c: 0.48, text: "", sel: true },
  { n: 46, d: 6.5, c: 0.95, text: "Agşamlaryna dagdan sowuk şemal öwüsýär we howa birden salkynlaýar." },
];
const LOWS = [
  { n: 43, t: "04:24,0 · 4,1 sek", c: "0,62" },
  { n: 45, t: "04:30,5 · 6,0 sek", c: "0,48", sel: true },
  { n: 89, t: "08:51,2 · 5,5 sek", c: "0,55" },
  { n: 116, t: "11:37,8 · 3,2 sek", c: "0,59" },
  { n: 131, t: "13:02,4 · 7,9 sek", c: "0,41" },
  { n: 157, t: "15:20,1 · 4,7 sek", c: "0,66" },
];
const STEPS = [
  { l: "Ses ýüklendi we normalizasiýa edildi", d: "bap-02.wav · 21:05", s: "done" },
  { l: "Tekst sözlemlere bölündi", d: "287 sözlem · 2 986 söz", s: "done" },
  { l: "Mejbury deňleşdirme (forced alignment)", d: "", s: "now" },
  { l: "Ynam bahalaryny hasaplamak", d: "ASR bilen deňeşdirme", s: "todo" },
  { l: "Segmentleri kesmek we barlamak", d: "1–15 sek çäklerinde", s: "todo" },
];
const LOW_TICKS = [20.3, 20.8, 41.9, 55.1, 61.8, 72.3, 80.6, 88.2, 94.0];

const chip = (bg: string, bd: string, fg: string): React.CSSProperties => ({ height: 24, padding: "0 9px", borderRadius: 999, background: bg, border: `1px solid ${bd}`, color: fg, fontSize: 12, fontWeight: 500, display: "inline-flex", alignItems: "center" });

export function Denlesdirme() {
  const busy = useUI((s) => s.variant.durum) === "isleyar";
  const go = useUI((s) => s.go);
  const toast = useUI((s) => s.toast);
  const t = useTick(150, busy);
  const [expText, setExpText] = useState("Arçabil ýoly bu ýerleriň iň owadan ugurlarynyň biridir.");
  const [selN, setSelN] = useState(45);

  const pct = busy ? Math.min(96, 64 + (t % 400) * 0.08) : 100;
  const left = Math.max(5, Math.round((80 * (100 - pct)) / 36));
  const blink = Math.floor(t / 4) % 2 === 0 ? 1 : 0.3;

  const ov = useMemo(() => Array.from({ length: 220 }, (_, i) => {
    const pause = Math.sin(i * 0.9) > 0.92;
    const a = pause ? 0.08 : (0.5 + 0.3 * Math.sin(i * 0.11)) * (0.4 + 0.6 * rnd(i, 12.9898, 9.17));
    return { h: Math.max(2, Math.round(a * 40)), p: (i / 220) * 100 };
  }), []);

  let seed = 0;
  const segs = useMemo(() => DEFS.map((s, si) => {
    const low = s.c < 0.7;
    const nb = Math.round(s.d * 6);
    const bars = Array.from({ length: nb }, (_, i) => {
      seed++;
      const edge = i < 2 || i > nb - 3;
      const a = edge ? 0.06 + rnd(seed, 12.9898, 9.17) * 0.06 : (0.45 + 0.35 * Math.sin(seed * 0.3)) * (0.45 + 0.55 * rnd(seed + 77, 12.9898, 9.17));
      return Math.max(2, Math.round(a * 130));
    });
    return { ...s, bars, low, last: si === DEFS.length - 1 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  const ruler = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ x: (i / 6) * 100, l: "04:" + String(12 + i * 6).padStart(2, "0"), tf: i === 0 ? "translateX(6px)" : i === 6 ? "translateX(calc(-100% - 6px))" : "translateX(-50%)" }));

  return (
    <Shell>
      <main style={{ boxSizing: "border-box", width: "100%", padding: "20px 28px 28px", display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "12px 20px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 650, letterSpacing: "-0.01em" }}>II bap · Köpetdag</h2>
              {!busy ? (<><span style={chip("var(--good-bg)", "var(--good-bd)", "var(--good-soft)")}>214 segment tapyldy</span><span style={chip("var(--warn-bg)", "var(--warn-bd)", "var(--warn)")}>9 pes ynamly</span></>) : null}
              {busy ? <span style={chip("var(--surface-4)", "var(--border-4)", "var(--text-3)")}>Işlenýär · {Math.round(pct)}%</span> : null}
            </div>
            <span className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>bap-02.wav · 21:05 · 287 sözlem</span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, opacity: busy ? 0.4 : 1 }}>
            <Button variant="outline" size="md" disabled={busy} kbd="J" style={{ fontWeight: 500 }} onClick={() => toast("Segmentler birleşdirildi (#44 + #45)", "good")}>Birleşdir</Button>
            <Button variant="outline" size="md" disabled={busy} kbd="S" style={{ fontWeight: 500 }} onClick={() => toast("Segment bölündi", "good")}>Böl</Button>
            <Button variant="danger" size="md" disabled={busy} kbd="Del" kbdStyle={{ color: "var(--rec-soft)", borderColor: "var(--bad-bd)" }} onClick={() => toast("Segment pozuldy", "warn")}>Poz</Button>
            <Button variant="good" size="md" disabled={busy} style={{ padding: "0 16px", fontSize: 14 }} onClick={() => { toast("214 segment maglumat toplumyna goşuldy", "good"); go("toplum"); }}>
              <Icon name="check" size={15} stroke={2.4} />Tassykla we maglumat toplumyna goş
            </Button>
          </div>
        </div>

        <section aria-label="Doly ýazgy" style={{ padding: "12px 14px", borderRadius: "var(--r-xl)", background: "var(--surface-2)", border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)" }}><span>Doly ýazgy · 00:00 – 21:05</span><span className="mono">{busy ? "işlenýär" : "Görünýän: 04:12 – 04:48"}</span></div>
          <div style={{ position: "relative", height: 44 }}>
            <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", gap: 1 }}>
              {ov.map((b, i) => {
                let c = "var(--muted-2)";
                if (busy) c = b.p < pct ? "var(--muted)" : "var(--border-4)";
                else if (b.p >= 19.9 && b.p <= 22.75) c = "var(--text)";
                return <span key={i} style={{ flex: "1 1 0", height: b.h, background: c, borderRadius: 1 }} />;
              })}
            </div>
            {!busy ? (
              <>
                {LOW_TICKS.map((x) => <span key={x} style={{ position: "absolute", bottom: -6, left: x + "%", width: 3, height: 6, borderRadius: 1, background: "var(--warn)" }} />)}
                <div style={{ position: "absolute", top: -3, bottom: -3, left: "19.9%", width: "2.85%", minWidth: 8, borderRadius: 4, border: "2px solid var(--text)", background: "rgba(236,237,238,0.08)" }} />
              </>
            ) : <div style={{ position: "absolute", top: -3, bottom: -3, left: pct + "%", width: 2, background: "var(--text)", boxShadow: "0 0 10px rgba(236,237,238,0.6)" }} />}
          </div>
        </section>

        {!busy ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <section aria-label="Segment düzediji" style={{ borderRadius: "var(--r-card)", background: "var(--surface-2)", border: "1px solid var(--border)", overflow: "hidden" }}>
              <div className="mono" style={{ position: "relative", height: 26, borderBottom: "1px solid var(--border-soft)", fontSize: 10, color: "var(--muted)" }}>
                {ruler.map((r) => <span key={r.l} style={{ position: "absolute", top: 7, left: r.x + "%", transform: r.tf }}>{r.l}</span>)}
              </div>
              <div style={{ display: "flex", minHeight: 300 }}>
                {segs.map((s) => {
                  const on = s.n === selN;
                  const text = s.n === 45 ? expText : s.text;
                  return (
                    <div key={s.n} onClick={() => setSelN(s.n)} style={{ position: "relative", flex: `${s.d} 1 0`, minWidth: 0, display: "flex", flexDirection: "column", borderRight: `2px solid ${s.drag ? "var(--text)" : s.last ? "transparent" : "var(--muted-4)"}`, boxShadow: on ? "inset 0 0 0 2px var(--warn)" : "none", background: on ? "#191b1f" : "transparent", cursor: "pointer" }}>
                    <div style={{ height: 160, boxSizing: "border-box", padding: "0 6px", display: "flex", alignItems: "center", gap: 1 }}>
                      {s.bars.map((h, i) => <span key={i} style={{ flex: "1 1 0", height: h, borderRadius: 1, background: on ? "var(--text)" : s.low ? "var(--warn-bar)" : "var(--wave)" }} />)}
                    </div>
                    <div style={{ flex: 1, boxSizing: "border-box", padding: "10px 12px 12px", borderTop: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 6, background: s.low ? "rgba(245,192,74,0.08)" : "transparent" }}>
                      <div className="mono" style={{ display: "flex", justifyContent: "space-between", gap: 6, fontSize: 11 }}>
                        <span style={{ color: "var(--muted)" }}>#{s.n}</span><span style={{ color: s.low ? "var(--warn)" : "var(--good-soft)" }}>{comma(s.c, 2)}</span>
                      </div>
                      <span style={{ fontSize: 13, lineHeight: 1.45, color: s.low ? "var(--warn-text)" : "var(--text-2)" }}>{text}</span>
                    </div>
                    <span aria-label="Serhedi süýşür" style={{ position: "absolute", top: 64, right: -8, zIndex: 2, width: 14, height: 32, borderRadius: 4, background: s.drag ? "var(--text)" : s.last ? "transparent" : "var(--muted-2)", boxShadow: "0 2px 6px rgba(0,0,0,0.5)", cursor: "ew-resize" }} />
                    {s.drag ? <span className="mono" style={{ position: "absolute", top: 30, right: -38, zIndex: 3, height: 22, padding: "0 8px", borderRadius: 5, background: "var(--text)", color: "var(--bg)", fontSize: 11, fontWeight: 600, display: "inline-flex", alignItems: "center" }}>04:30,52</span> : null}
                  </div>
                  );
                })}
              </div>
            </section>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
              <section aria-label="Saýlanan segment" className="card" style={{ flex: "1 1 480px", minWidth: 0, boxSizing: "border-box", padding: "18px 20px", borderRadius: "var(--r-card)", display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                  <h3 className="h-card">Segment #{selN}</h3>
                  <span className="mono" style={{ fontSize: 12, color: "var(--text-4)" }}>04:30,52 – 04:36,52 · 6,0 sek</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span className="sub" style={{ width: 52 }}>Ynam</span>
                  <div style={{ flex: 1, height: 6, borderRadius: 3, background: "var(--border)", overflow: "hidden" }}><div style={{ width: "48%", height: "100%", background: "var(--warn)" }} /></div>
                  <span className="mono" style={{ fontSize: 13, color: "var(--warn)" }}>0,48</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <span className="sub">Garaşylýan tekst</span>
                  <input className="input" type="text" aria-label="Garaşylýan tekst" value={expText} onChange={(e) => setExpText(e.target.value)} style={{ height: 40, fontSize: 14, color: "var(--text-hi)" }} />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <span className="sub">Eşidilen (ASR)</span>
                  <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--text-3)" }}>Arçabil ýoly bu ýerleriň iň owadan <span style={{ color: "var(--warn)", background: "rgba(245,192,74,0.12)", borderRadius: 3, boxShadow: "0 2px 0 var(--warn)" }}>ýollarynyň</span> biridir.</p>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <Button variant="outline" size="md" kbd="P" style={{ fontWeight: 500 }} onClick={() => toast(`Segment #${selN} diňlenýär`)}><Icon name="play" size={13} />Diňle</Button>
                  <Button variant="outline" size="md" style={{ fontWeight: 500 }} onClick={() => { setExpText("Arçabil ýoly bu ýerleriň iň owadan ýollarynyň biridir."); toast("Eşidilen tekst kabul edildi", "good"); }}>Eşidileni kabul et</Button>
                  <Button variant="primary" size="md" onClick={() => toast(`Segment #${selN} tassyklandy`, "good")}>Segmenti tassykla</Button>
                </div>
              </section>

              <section aria-label="Pes ynamly segmentler" className="card" style={{ flex: "1 1 320px", minWidth: 0, boxSizing: "border-box", padding: "18px 20px", borderRadius: "var(--r-card)", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, paddingBottom: 4 }}>
                  <h3 className="h-card">Pes ynamly segmentler</h3><span className="sub">ynam &lt; 0,70</span>
                </div>
                {LOWS.map((l) => {
                  const on = l.n === selN;
                  return (
                    <button key={l.n} type="button" onClick={() => setSelN(l.n)} style={{ display: "flex", alignItems: "center", gap: 12, height: 36, padding: "0 10px", borderRadius: 8, border: `1px solid ${on ? "var(--border-5)" : "transparent"}`, background: on ? "var(--border)" : "transparent", color: "var(--text)", fontSize: 13, textAlign: "left" }}>
                      <span className="mono" style={{ fontSize: 12, color: "var(--muted)", width: 40 }}>#{l.n}</span>
                      <span className="mono" style={{ flex: 1, fontSize: 12, color: "var(--text-4)" }}>{l.t}</span>
                      <span className="mono" style={{ fontSize: 12, color: "var(--warn)" }}>{l.c}</span>
                    </button>
                  );
                })}
                <span className="sub" style={{ paddingTop: 2 }}>+3 başga</span>
              </section>
            </div>
          </div>
        ) : (
          <section aria-label="Deňleşdirme işlenýär" className="card" style={{ boxSizing: "border-box", padding: 32, display: "flex", flexWrap: "wrap", gap: "32px 48px" }}>
            <div style={{ flex: "1 1 380px", display: "flex", flexDirection: "column", gap: 18 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 13, color: "var(--text-4)" }}>Awtomatik deňleşdirme</span>
                <h3 style={{ margin: 0, fontSize: 24, fontWeight: 650, letterSpacing: "-0.02em" }}>Sözlem serhetleri gözlenýär…</h3>
              </div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
                <span style={{ fontSize: 56, fontWeight: 650, letterSpacing: "-0.035em", lineHeight: 1 }}>{Math.round(pct)}%</span>
                <span style={{ fontSize: 14, color: "var(--text-4)" }}>takmynan {Math.floor(left / 60)} min {String(left % 60).padStart(2, "0")} sek galdy</span>
              </div>
              <div role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} style={{ height: 10, borderRadius: 5, background: "var(--border)", overflow: "hidden" }}>
                <div style={{ width: pct + "%", height: "100%", borderRadius: 5, background: "var(--text)", transition: "width .3s linear" }} />
              </div>
              <span style={{ fontSize: 13, lineHeight: 1.55, color: "var(--muted)" }}>Gutarandan soň size habar beriler. Bu aralykda başga bap ýazyp bilersiňiz: deňleşdirme arka fonda dowam eder.</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                <Button variant="primary" style={{ height: 42, padding: "0 16px", borderRadius: "var(--r-md)" }} onClick={() => go("uzyn")}>Arka fonda dowam et</Button>
                <Button variant="outline" style={{ height: 42, padding: "0 16px", borderRadius: "var(--r-md)" }} onClick={() => { toast("Deňleşdirme ýatyryldy", "warn"); useUI.getState().setVariant("durum", null); }}>Ýatyr</Button>
              </div>
            </div>
            <ol style={{ flex: "1 1 340px", margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 4 }}>
              {STEPS.map((s) => (
                <li key={s.l} style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 14px", borderRadius: "var(--r-lg)", background: s.s === "now" ? "var(--surface-4)" : "transparent" }}>
                  <span style={{ width: 24, height: 24, flex: "none", borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", background: s.s === "done" ? "var(--good)" : "transparent", border: `1.5px solid ${s.s === "done" ? "var(--good)" : s.s === "now" ? "var(--text)" : "var(--muted-4)"}` }}>
                    {s.s === "done" ? <Icon name="check" size={13} stroke={2.6} color="#08180f" /> : null}
                    {s.s === "now" ? <span className="dot" style={{ background: "var(--text)", opacity: blink }} /> : null}
                  </span>
                  <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 14, fontWeight: 500, color: s.s === "todo" ? "var(--text-4)" : "var(--text)" }}>{s.l}</span>
                    <span className="sub">{s.s === "now" ? `${Math.round((287 * pct) / 100)} / 287 sözlem` : s.d}</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </main>
    </Shell>
  );
}
