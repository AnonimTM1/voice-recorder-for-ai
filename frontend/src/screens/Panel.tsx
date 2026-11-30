import { Shell } from "../components/Shell";
import { Button, Card, Badge } from "../components/ui";
import { Icon } from "../components/Icon";
import { useUI } from "../store";
import { PANEL } from "../mock/data";
import { useSettings } from "../audio/mic";
import { noiseGrade } from "./Mikrofon";
import { db as fdb } from "../lib/fmt";

const stat: React.CSSProperties = { boxSizing: "border-box", padding: "16px 18px", borderRadius: "var(--r-card)", background: "var(--surface)", border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 6 };
const big: React.CSSProperties = { fontSize: 28, fontWeight: 650, letterSpacing: "-0.02em" };

function Stat({ label, value, sub, dot, subColor }: { label: string; value: string; sub: string; dot?: string; subColor?: string }) {
  return (
    <div style={stat}>
      <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--text-4)" }}>
        {dot ? <span className="dot" style={{ background: dot }} /> : null}{label}
      </span>
      <span style={big}>{value}</span>
      <span style={{ fontSize: 12, color: subColor ?? "var(--muted)" }}>{sub}</span>
    </div>
  );
}

function Ring({ pct, size = 180 }: { pct: number; size?: number }) {
  const c = 2 * Math.PI * 78;
  return (
    <svg role="img" aria-label={`Maksadyň ${pct} göterimi ýygnaldy`} width={size} height={size} viewBox="0 0 180 180">
      <circle cx="90" cy="90" r="78" fill="none" stroke="var(--border)" strokeWidth="12" />
      {pct > 0 ? <circle cx="90" cy="90" r="78" fill="none" stroke="var(--text)" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${(c * pct) / 100} ${c}`} transform="rotate(-90 90 90)" /> : null}
    </svg>
  );
}

function Dot({ c }: { c: string }) { return <span className="dot" style={{ width: 8, height: 8, background: c }} />; }

export function Panel() {
  const go = useUI((s) => s.go);
  const toast = useUI((s) => s.toast);
  const bos = useUI((s) => s.variant.bos) === "1";
  const nf = useSettings((x) => x.s?.noise_floor_db ?? null);
  const g = nf == null ? null : noiseGrade(nf);
  const d = PANEL;
  const maxBin = Math.max(...d.bins);
  const maxDay = Math.max(...d.days.map((x) => x[1]));
  return (
    <Shell total={bos ? "0 min" : "2 sag 24 min"}>
      <main style={{ boxSizing: "border-box", width: "100%", maxWidth: 1240, padding: "28px 32px 40px", display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: 13, color: "var(--muted)" }}>Duşenbe, 30-njy noýabr</span>
            <h2 style={{ margin: 0, fontSize: 26, fontWeight: 650, letterSpacing: "-0.02em" }}>Şu günki ýagdaý</h2>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
            {nf != null && g ? (
              <button type="button" onClick={() => go("mikrofon")} aria-label="Otagyň fon sesi" className={`badge ${g === "good" ? "ok" : g === "ok" ? "warn" : "bad"}`} style={{ height: 26 }}>Otag fon sesi · {fdb(nf, 0)} dB · {g === "good" ? "Gowy" : g === "ok" ? "Kabul ederlik" : "Erbet"}</button>
            ) : (
              <button type="button" onClick={() => go("mikrofon")} className="badge none" style={{ height: 26 }}>Otag fon sesi · synag ýok</button>
            )}
            <span style={{ fontSize: 13, color: "var(--muted)" }}>{bos ? "Taslama täze döredildi" : "Soňky ýazgy: 14 minut öň"}</span>
          </div>
        </div>

        {!bos ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
              <section aria-label="Umumy ösüş" style={{ flex: "1 1 560px", minWidth: 0, padding: 28, borderRadius: "var(--r-hero)", background: "var(--surface)", border: "1px solid var(--border)", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 32 }}>
                <div style={{ position: "relative", width: 180, height: 180, flex: "none" }}>
                  <Ring pct={48} />
                  <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2 }}>
                    <span style={{ fontSize: 40, fontWeight: 650, letterSpacing: "-0.03em" }}>48%</span>
                    <span style={{ fontSize: 12, color: "var(--muted)" }}>maksatdan</span>
                  </div>
                </div>
                <div style={{ flex: "1 1 260px", minWidth: 0, display: "flex", flexDirection: "column", gap: 20 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <span style={{ fontSize: 13, color: "var(--text-4)" }}>Ýygnalan ses</span>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 56, fontWeight: 650, letterSpacing: "-0.035em", lineHeight: 1 }}>2,4 sag</span>
                      <span style={{ fontSize: 24, fontWeight: 500, color: "var(--muted-2)" }}>/ 5 sag</span>
                    </div>
                    <span style={{ fontSize: 14, color: "var(--text-4)" }}>Galan 2 sag 36 min · häzirki depgin bilen takmynan 9 gün</span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", height: 8, borderRadius: 4, overflow: "hidden", background: "var(--border)" }}>
                      <div style={{ width: "32%", background: "var(--text)" }} /><div style={{ width: "16%", background: "var(--muted-2)" }} />
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 20px", fontSize: 13, color: "var(--text-4)" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: "var(--text)" }} />Sözlem ýazgysy · 1,6 sag</span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: "var(--muted-2)" }} />Uzyn okamak · 0,8 sag</span>
                    </div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
                    <Button variant="primary" size="xl" style={{ height: 46, padding: "0 20px", fontSize: 15 }} onClick={() => go("sozlem")}>
                      <span className="dot" style={{ width: 10, height: 10, background: "var(--rec-dot)" }} />Ýazga dowam et
                    </Button>
                    <Button variant="outline" style={{ height: 46, padding: "0 18px", fontSize: 15, borderColor: "var(--border-3)" }} onClick={() => go("uzyn")}>Uzyn okamaga geç</Button>
                  </div>
                </div>
              </section>
              <div style={{ flex: "1 1 400px", minWidth: 0, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
                <Stat label="Jemi klip" value="1 732" sub="+141 şu gün" />
                <Stat label="Kabul edilen" value="1 604" sub="92,6%" dot="var(--good)" subColor="var(--good-soft)" />
                <Stat label="Duýduryşly" value="96" sub="5,5% · gözden geçir" dot="var(--warn)" subColor="var(--warn)" />
                <Stat label="Ret edilen" value="32" sub="1,8%" dot="var(--rec)" subColor="var(--rec-soft-2)" />
                <Stat label="Ortaça klip uzynlygy" value="5,1 sek" sub="Mediana 4,6 sek" />
                <Stat label="Şu günki seans" value="38 min" sub="12 min ses · 141 klip" />
              </div>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
              <section aria-label="Klip uzynlygynyň paýlanyşy" style={{ flex: "1 1 560px", minWidth: 0, padding: "22px 24px", borderRadius: "var(--r-hero)", background: "var(--surface)", border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 16 }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <h3 className="h-card">Klip uzynlygynyň paýlanyşy</h3>
                    <span className="sub">Sekunt boýunça · 1 732 klip</span>
                  </div>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 26, padding: "0 10px", borderRadius: 999, background: "var(--good-bg)", border: "1px solid rgba(61,214,140,0.28)", fontSize: 12, fontWeight: 500, color: "var(--good-soft)" }}>Amatly aralyk · 1–15 sek</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(16, minmax(0, 1fr))", height: 190, borderBottom: "1px solid var(--border-3)" }}>
                  {d.bins.map((v, i) => {
                    const ok = i >= 1 && i <= 14;
                    return (
                      <div key={i} style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", gap: 6, background: ok ? "rgba(61,214,140,0.07)" : "transparent" }}>
                        <span className="mono" style={{ fontSize: 10, color: ok ? "var(--text-4)" : "var(--muted-2)" }}>{v}</span>
                        <div style={{ width: "62%", height: Math.max(3, Math.round((v / maxBin) * 140)), borderRadius: "3px 3px 0 0", background: ok ? "var(--text-2)" : "var(--muted-3)" }} />
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(16, minmax(0, 1fr))", marginTop: -8 }}>
                  {d.labels.map((l) => <span key={l} className="mono" style={{ textAlign: "center", fontSize: 11, color: "var(--muted)" }}>{l}</span>)}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 20px", fontSize: 13, color: "var(--text-4)" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Dot c="var(--good)" />1 702 klip (98,3%) amatly aralykda</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Dot c="var(--warn)" />18 gysga (&lt; 1 sek)</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Dot c="var(--warn)" />12 uzyn (&gt; 15 sek)</span>
                </div>
              </section>

              <section aria-label="Soňky 7 günüň işjeňligi" style={{ flex: "1 1 360px", minWidth: 0, padding: "22px 24px", borderRadius: "var(--r-hero)", background: "var(--surface)", border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 16 }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <h3 className="h-card">Soňky 7 gün</h3>
                    <span className="sub">Ýazylan ses, minut</span>
                  </div>
                  <span style={{ fontSize: 20, fontWeight: 650, letterSpacing: "-0.01em" }}>1 sag 42 min</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 10, height: 190, borderBottom: "1px solid var(--border-3)" }}>
                  {d.days.map(([n, m], i) => (
                    <div key={n} style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center", gap: 6 }}>
                      <span className="mono" style={{ fontSize: 11, color: i === 6 ? "var(--text)" : "var(--muted)" }}>{m}</span>
                      <div style={{ width: "60%", height: m ? Math.round((m / maxDay) * 140) : 3, borderRadius: "4px 4px 0 0", background: i === 6 ? "var(--text)" : "#4e545c" }} />
                    </div>
                  ))}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 10, marginTop: -8 }}>
                  {d.days.map(([n], i) => <span key={n} style={{ textAlign: "center", fontSize: 12, fontWeight: 500, color: i === 6 ? "var(--text)" : "var(--muted)" }}>{n}</span>)}
                </div>
                <span style={{ fontSize: 13, color: "var(--text-4)" }}>Iň köp: Şenbe, 26 min · Ortaça 15 min / gün</span>
              </section>
            </div>

            <Card label="Gözden geçirilmeli kliplar" style={{ padding: "20px 24px 10px", borderRadius: "var(--r-hero)", display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, paddingBottom: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <h3 className="h-card">Gözden geçirilmeli</h3>
                  <span style={{ height: 22, padding: "0 8px", borderRadius: 999, background: "rgba(245,192,74,0.12)", color: "var(--warn)", fontSize: 12, fontWeight: 600, display: "inline-flex", alignItems: "center" }}>96</span>
                </div>
                <a href="#/toplum?durum=warn" style={{ fontSize: 13, fontWeight: 500, textDecoration: "none", color: "var(--text-3)" }}>Hemmesini aç →</a>
              </div>
              {d.review.map((r) => (
                <div key={r.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 16px", padding: "12px 0", borderTop: "1px solid #202327" }}>
                  <span className="mono" style={{ fontSize: 12, color: "var(--muted)", width: 56 }}>#{r.id}</span>
                  <span style={{ flex: "1 1 260px", minWidth: 0, fontSize: 14, color: "var(--text-2)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.text}</span>
                  <Badge kind="warn" small>{r.reason}</Badge>
                  <span className="mono" style={{ fontSize: 12, color: "var(--text-4)", width: 56, textAlign: "right" }}>{r.dur} sek</span>
                  <button type="button" className="icon-btn" aria-label={`#${r.id} klipini diňle`} onClick={() => toast(`#${r.id} diňlenýär`)}><Icon name="play" size={12} /></button>
                </div>
              ))}
            </Card>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <section aria-label="Başlangyç" style={{ padding: 40, borderRadius: "var(--r-hero)", background: "var(--surface)", border: "1px solid var(--border)", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 48 }}>
              <div style={{ position: "relative", width: 180, height: 180, flex: "none" }}>
                <Ring pct={0} />
                <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4 }}>
                  <span style={{ fontSize: 30, fontWeight: 650, letterSpacing: "-0.02em" }}>0 / 5 sag</span>
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>maksat</span>
                </div>
              </div>
              <div style={{ flex: "1 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 24 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <h3 style={{ margin: 0, fontSize: 28, fontWeight: 650, letterSpacing: "-0.02em" }}>Entek ýazgy ýok</h3>
                  <p style={{ margin: 0, maxWidth: 560, fontSize: 15, lineHeight: 1.6, color: "var(--text-4)" }}>Ilkinji sözlemleri ýazanyňyzdan soň bu ýerde ösüş, klip uzynlygynyň paýlanyşy we gündelik işjeňlik görüner. Başlamak üçin üç ädim:</p>
                </div>
                <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 10 }}>
                  {[
                    { n: 1, t: "PDF ýükläň", s: "Kitapdan sözlemler awtomatik çykarylar", b: "PDF ýükle", primary: true, to: "sozlem", v: { pdf: "0" } },
                    { n: 2, t: "Mikrofony barlaň", s: "Otagyň ümsümlik synagyny geçiriň we gazanjy sazlaň", b: "Mikrofon sazlamalary", to: "mikrofon" },
                    { n: 3, t: "Ilkinji sözlemi ýazyň", s: "1–15 sekuntlyk kliplar iň amatly", b: "Ýazga başla", rec: true, to: "sozlem" },
                  ].map((s) => (
                    <li key={s.n} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16, padding: "14px 16px", borderRadius: "var(--r-xl)", background: "var(--surface-3)", border: "1px solid #262a2f" }}>
                      <span style={{ width: 28, height: 28, borderRadius: "50%", border: "1px solid var(--border-5)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 600 }}>{s.n}</span>
                      <span style={{ flex: "1 1 220px", display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 15, fontWeight: 600 }}>{s.t}</span><span style={{ fontSize: 13, color: "var(--muted)" }}>{s.s}</span></span>
                      <Button variant={s.primary ? "primary" : "outline"} style={{ height: 40, padding: "0 16px", fontSize: 14, borderRadius: "var(--r-md)", borderColor: s.primary ? undefined : "var(--border-3)", fontWeight: s.primary ? 600 : 500 }} onClick={() => go(s.to as "sozlem", s.v)}>
                        {s.rec ? <span className="dot" style={{ background: "var(--rec)" }} /> : null}{s.b}
                      </Button>
                    </li>
                  ))}
                </ol>
              </div>
            </section>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
              {[["Klip uzynlygynyň paýlanyşy", "Ilkinji 20 klipden soň görüner"], ["Soňky 7 gün", "Işjeňlik entek ýok"], ["Gözden geçirilmeli", "Duýduryşly kliplar şu ýerde peýda bolar"]].map(([a, b]) => (
                <div key={a} className="empty-dash"><span style={{ fontSize: 15, fontWeight: 600, color: "var(--text-3)" }}>{a}</span><span style={{ fontSize: 13, color: "var(--muted)" }}>{b}</span></div>
              ))}
            </div>
          </div>
        )}
      </main>
    </Shell>
  );
}
