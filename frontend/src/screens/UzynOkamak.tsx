import { useEffect, useMemo, useState } from "react";
import { Shell, useTick } from "../components/Shell";
import { Icon } from "../components/Icon";
import { Button, Kbd } from "../components/ui";
import { CHAPTERS } from "../mock/data";
import { rnd } from "../lib/fmt";
import { useUI } from "../store";

const TOTAL = 504;
const PARAS = [
  { t: "Garagum çöli Türkmenistanyň çäkleriniň dörtden üç bölegini tutýar. Ilkinji gezek görende ol tükeniksiz we jansyz ýaly bolup görünýär, emma bu pikir aldawdyr.", ts: "0:21" },
  { t: "Ýaz aýlarynda çäge depeleriniň arasy ýaşyl öwüsýär. Ýylgyn, sazak we çerkez ýaly ösümlikler gysga wagtyň içinde gülleýär, guşlar bolsa uzak ýollardan gelip, täze höwürtgelerini gurýarlar.", ts: "0:24" },
  { t: "Çölüň ýaşaýjylary üçin suw hemişe iň gymmatly baýlyk bolupdyr. Gadymy guýular nesilden-nesle geçip, olaryň her biriniň öz ady we taryhy bar. Çopanlar guýynyň suwuny dadyp görüp, onuň haýsy ýerden gelýändigini aýdyp bilýärler.", ts: "0:14" },
  { t: "Gijelerine asman şeýle bir arassa bolýar welin, ýyldyzlaryň ýagtysyna ýol tapyp bolýar. Kerwençiler müňlerçe ýyl bäri şu ýyldyzlara seredip ugur saýlapdyrlar." },
  { t: "Häzir hem çölüň içinde ýaşaýan maldarlar köne däpleri dowam etdirýärler. Olar myhmany çaý bilen garşylap, ýoluň uzaklygyny we howanyň nähili boljakdygyny soraýarlar." },
];
const CUR = 2;

type Marker = { id: number; t: number; label: string; kind: "m" | "again" };

const tc = (s: number) => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(Math.floor(s % 60)).padStart(2, "0");

export function UzynOkamak() {
  const toast = useUI((s) => s.toast);
  const go = useUI((s) => s.go);
  const [paused, setPaused] = useState(false);
  const [done, setDone] = useState(false);
  const [para, setPara] = useState(CUR);
  const [fontBig, setFontBig] = useState(false);
  const [markers, setMarkers] = useState<Marker[]>([
    { id: 1, t: 151, label: "M1 · 02:31", kind: "m" },
    { id: 2, t: 347, label: "Täzeden okaldy · 05:47", kind: "again" },
    { id: 3, t: 422, label: "M2 · 07:02", kind: "m" },
  ]);
  const t = useTick(100, !paused && !done);
  const [extra, setExtra] = useState(0);
  useEffect(() => { if (!paused && !done) setExtra(t * 0.1); }, [t, paused, done]);
  const sec = 494.6 + extra;
  const timer = String(Math.floor(sec / 60)).padStart(2, "0") + ":" + (sec % 60).toFixed(1).padStart(4, "0").replace(".", ",");
  const blink = !paused && Math.floor(t / 5) % 2 === 0 ? 1 : 0.3;
  const total = Math.max(TOTAL, sec + 10);
  const head = Math.min(0.99, sec / total);

  const bars = useMemo(() => Array.from({ length: 200 }, (_, i) => {
    const pause = Math.sin(i * 0.83) > 0.9;
    const env = 0.55 + 0.3 * Math.sin(i * 0.13) + 0.15 * Math.sin(i * 0.41);
    const a = pause ? 0.06 : Math.max(0.1, Math.min(1, env * (0.5 + 0.5 * rnd(i, 7.137, 3.71))));
    return { h: Math.round(3 + a * 76), p: i / 200 };
  }), []);

  const addMarker = (again = false) => {
    setMarkers((m) => {
      const n = m.filter((x) => x.kind === "m").length + 1;
      return [...m, { id: Date.now(), t: sec, kind: again ? "again" : "m", label: again ? `Täzeden okaldy · ${tc(sec)}` : `M${n} · ${tc(sec)}` }];
    });
    toast(again ? "«Soňky sözlemi täzeden okadym» belligi goýuldy" : "Marker goşuldy", again ? "warn" : "good");
  };
  const finish = () => { setDone(true); setPaused(true); toast("Bölüm tamamlandy: bap-03.wav saklandy", "good"); };

  // gysga ýollar (Space / M / R / P / Enter / ↓)
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Space") { e.preventDefault(); if (!done) setPaused((p) => !p); }
      else if (e.key === "ArrowDown") { e.preventDefault(); setPara((p) => Math.min(PARAS.length - 1, p + 1)); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setPara((p) => Math.max(0, p - 1)); }
      else if (e.key.toLowerCase() === "m") addMarker(false);
      else if (e.key.toLowerCase() === "r") addMarker(true);
      else if (e.key.toLowerCase() === "p") toast("Diňlemek 3-nji ädimden soň işjeňleşer", "warn");
      else if (e.key === "Enter") finish();
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  });

  return (
    <Shell title="Uzyn okamak" dimNav={0.35} dimTop={0.5}>
      <div style={{ flex: 1, display: "flex", flexWrap: "wrap", minWidth: 0 }}>
        <nav aria-label="Baplar" style={{ flex: "1 1 260px", maxWidth: "100%", boxSizing: "border-box", padding: "22px 16px", borderRight: "1px solid var(--border-nav)", background: "var(--rail)", display: "flex", flexDirection: "column", gap: 14, opacity: 0.55 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 2, padding: "0 8px" }}>
            <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Baplar</h2>
            <span className="sub" >saýlanan-eserler.pdf · 7 bap</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {CHAPTERS.map((c) => (
              <a key={c.name} href="#/uzyn" onClick={(e) => e.preventDefault()} style={{ display: "flex", alignItems: "center", gap: 10, padding: 10, borderRadius: 9, textDecoration: "none", color: "var(--text)", background: c.kind === "now" ? "var(--surface-3)" : "transparent", border: `1px solid ${c.kind === "now" ? "rgba(255,94,77,0.35)" : "transparent"}` }}>
                <span style={{ width: 22, height: 22, flex: "none", borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", background: c.kind === "done" ? "var(--good)" : "transparent", border: `1.5px solid ${c.kind === "done" ? "var(--good)" : c.kind === "rec" ? "var(--text)" : c.kind === "now" ? "var(--rec)" : "var(--muted-4)"}` }}>
                  {c.kind === "done" ? <Icon name="check" size={12} stroke={2.6} color="#08180f" /> : null}
                  {c.kind === "now" ? <span className="dot" style={{ background: "var(--rec)" }} /> : null}
                </span>
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.name}</span>
                  <span style={{ fontSize: 11, color: c.stC }}>{c.st}</span>
                </span>
                <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>{c.dur}</span>
              </a>
            ))}
          </div>
          <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 6, padding: "12px 10px 0", borderTop: "1px solid var(--border-nav)", fontSize: 11, color: "var(--muted)" }}>
            <span>Her bap aýratyn faýl bolup ýazylýar</span>
            <span className="mono" style={{ color: "var(--text-4)" }}>bap-01.wav … bap-07.wav</span>
          </div>
        </nav>

        <main style={{ flex: "999 1 560px", minWidth: 0, boxSizing: "border-box", padding: "24px 40px", display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, opacity: 0.6 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span className="sub">saýlanan-eserler.pdf</span>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 650, letterSpacing: "-0.01em" }}>III bap · Garagum</h2>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button type="button" aria-label="Öňki sahypa" className="icon-btn" style={{ width: 34, height: 34, borderColor: "var(--border-2)", color: "var(--text-3)" }}><Icon name="chevLeft" size={14} stroke={2} /></button>
              <span className="mono" style={{ fontSize: 12, color: "var(--text-4)" }}>Sahypa 14 / 212</span>
              <button type="button" aria-label="Indiki sahypa" className="icon-btn" style={{ width: 34, height: 34, borderColor: "var(--border-2)", color: "var(--text-3)" }}><Icon name="chevRight" size={14} stroke={2} /></button>
              <span style={{ width: 1, height: 20, background: "var(--border-2)", margin: "0 4px" }} />
              <button type="button" aria-label="Ýazgy ölçegi" onClick={() => setFontBig((v) => !v)} className="icon-btn" style={{ width: "auto", height: 34, padding: "0 10px", borderColor: "var(--border-2)", color: "var(--text-3)", fontSize: 13, fontWeight: 600 }}>Aa</button>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 12, opacity: 0.7 }}>
            <div aria-label={`Paragraf ${para + 1} / 9`} style={{ flex: 1, display: "grid", gridTemplateColumns: "repeat(9, minmax(0, 1fr))", gap: 4 }}>
              {Array.from({ length: 9 }, (_, i) => <span key={i} style={{ height: 4, borderRadius: 2, background: i < para ? "var(--muted-2)" : i === para ? "var(--rec)" : "var(--border-2)" }} />)}
            </div>
            <span className="mono" style={{ fontSize: 12, color: "var(--text-4)" }}>Paragraf {para + 1} / 9</span>
          </div>

          <article style={{ maxWidth: 780, display: "flex", flexDirection: "column", gap: 22 }}>
            {PARAS.map((p, i) => {
              const read = i < para, now = i === para;
              const fs = fontBig ? 1.12 : 1;
              if (now) {
                const split = p.t.indexOf("Çopanlar");
                const a = split > 0 ? p.t.slice(0, split) : "";
                const b = split > 0 ? p.t.slice(split) : p.t;
                return (
                  <div key={i} style={{ display: "grid", gridTemplateColumns: "52px minmax(0, 1fr)", gap: 16, margin: "0 -18px", padding: 18, borderRadius: "var(--r-card)", background: "var(--surface)", border: "1px solid var(--border-3)" }}>
                    <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, paddingTop: 8 }}>
                      <span className="dot" style={{ width: 10, height: 10, background: "var(--rec)", opacity: blink }} />
                      <span className="mono" style={{ fontSize: 11, color: "var(--rec-soft)" }}>{p.ts ?? "0:14"}</span>
                    </span>
                    <p style={{ margin: 0, fontSize: 24 * fs, lineHeight: 1.65, fontWeight: 500, color: "var(--text-hi)" }}>
                      <span style={{ color: "var(--text-4)" }}>{a}</span>
                      <span style={{ background: "rgba(255,94,77,0.14)", borderRadius: 4, boxShadow: "0 2px 0 var(--rec)" }}>{b}</span>
                    </p>
                  </div>
                );
              }
              return (
                <div key={i} style={{ display: "grid", gridTemplateColumns: "52px minmax(0, 1fr)", gap: 16 }}>
                  <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, paddingTop: 5, textAlign: "right" }}>
                    {read ? <Icon name="check" size={14} stroke={2.4} color="var(--muted-2)" /> : <span className="mono" style={{ fontSize: 11, color: "var(--muted-2)" }}>{i + 1}</span>}
                    {read && p.ts ? <span className="mono" style={{ fontSize: 11, color: "var(--muted-2)" }}>{p.ts}</span> : null}
                  </span>
                  <p style={{ margin: 0, fontSize: 21 * fs, lineHeight: 1.7, color: read ? "var(--muted-2)" : "var(--text-3)" }}>{p.t}</p>
                </div>
              );
            })}
          </article>
        </main>
      </div>

      <section aria-label="Uzyn ýazgy wagt çyzgysy" style={{ boxSizing: "border-box", padding: "18px 28px 22px", borderTop: "1px solid rgba(255,94,77,0.3)", background: "#121316", display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "12px 24px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
            <span className="badge rec" style={{ gap: 8 }}><span className="dot" style={{ background: paused ? "var(--muted-2)" : "var(--rec)", opacity: blink }} />{done ? "TAMAMLANDY" : paused ? "ARAKESME" : "ÝAZYLÝAR"}</span>
            <span className="mono" style={{ fontSize: 26, fontWeight: 500, color: paused ? "var(--text-3)" : "var(--rec-soft)" }}>{timer}</span>
            <span className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>bap-03.wav · 44,1 kHz · mono</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: "var(--r-lg)", background: "#17191c", border: "1px solid #262a2f", fontSize: 13, color: "var(--text-3)" }}>
            <Icon name="bulb" size={16} stroke={2} color="var(--warn)" />Sözlemleriň arasynda ~1 sek duruň: awtomatik bölmek has takyk bolar
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="mono" style={{ position: "relative", height: 14, fontSize: 10, color: "var(--muted-2)" }}>
            {Array.from({ length: Math.floor(total / 60) + 1 }, (_, i) => <span key={i} style={{ position: "absolute", left: ((i * 60) / total) * 100 + "%" }}>{"0" + i + ":00"}</span>)}
          </div>
          <div style={{ position: "relative", height: 96, borderRadius: "var(--r-lg)", background: "#0f1012", border: "1px solid var(--border-nav)", overflow: "hidden" }}>
            <div style={{ position: "absolute", left: 10, right: 10, top: 0, bottom: 0, display: "flex", alignItems: "center", gap: 1 }}>
              {bars.map((b, i) => {
                const after = b.p > head;
                const live = !after && b.p > head - 0.03;
                return <div key={i} style={{ flex: "1 1 0", minWidth: 1, height: after ? 2 : b.h, borderRadius: 1, background: after ? "var(--border-2)" : live ? "var(--rec)" : "var(--wave)" }} />;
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
            <div style={{ position: "absolute", top: 0, bottom: 0, left: head * 100 + "%", width: 2, background: "var(--rec)", boxShadow: "0 0 10px rgba(255,94,77,0.7)" }} />
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px 10px" }}>
          <button type="button" aria-label={paused ? "Dowam et" : "Arakesme"} onClick={() => !done && setPaused((p) => !p)} style={{ width: 60, height: 60, flex: "none", borderRadius: "50%", border: "none", background: paused ? "var(--surface-4)" : "var(--rec)", display: "inline-flex", alignItems: "center", justifyContent: "center", marginRight: 6, boxShadow: paused ? "none" : "0 0 0 6px rgba(255,94,77,0.14)" }}>
            {paused ? <Icon name="play" size={22} color="#fff" /> : <Icon name="pause" size={20} color="#fff" />}
          </button>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginRight: 12 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{paused ? "Dowam et" : "Arakesme"}</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--muted)" }}><Kbd>Space</Kbd>dowam / sakla</span>
          </div>
          <Button variant="outline" size="xl" style={{ height: 44, padding: "0 12px 0 14px", fontWeight: 500 }} kbd="M" onClick={() => addMarker(false)}><Icon name="flag" size={15} stroke={2} />Marker goş</Button>
          <Button variant="warn" size="xl" style={{ height: 44, padding: "0 12px 0 14px" }} kbd="R" kbdStyle={{ color: "var(--warn)", borderColor: "rgba(245,192,74,0.4)" }} onClick={() => addMarker(true)}><Icon name="retry" size={15} stroke={2} />Soňky sözlemi täzeden oka</Button>
          <Button variant="outline" size="xl" style={{ height: 44, padding: "0 12px 0 14px", fontWeight: 500 }} kbd="P" onClick={() => toast("Diňlemek 3-nji ädimden soň işjeňleşer", "warn")}><Icon name="play" size={13} />Diňle</Button>
          <span style={{ flex: "1 1 20px" }} />
          <Button variant="primary" size="xl" style={{ height: 44, padding: "0 12px 0 16px" }} kbd="Enter" kbdStyle={{ borderColor: "rgba(0,0,0,0.2)", background: "rgba(0,0,0,0.06)", color: "var(--bg)" }} onClick={finish}>Bölümi tamamla</Button>
          <Button variant="outline" size="xl" disabled={!done} style={{ height: 44, padding: "0 16px" }} onClick={() => go("denles", { durum: "isleyar" })}><Icon name="arrowRight" size={15} stroke={2} />Deňleşdirmä iber</Button>
        </div>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>«Deňleşdirmä iber» bölüm tamamlanandan soň açylar. Täzeden okalan bölekler deňleşdirmede awtomatik aýrylar.</span>
      </section>
    </Shell>
  );
}
