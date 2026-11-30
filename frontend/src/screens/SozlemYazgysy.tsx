import { useEffect, useMemo, useState } from "react";
import { Shell, useTick } from "../components/Shell";
import { Icon } from "../components/Icon";
import { Button, EmptyState, Kbd, LevelMeter, Segmented, Switch } from "../components/ui";
import { SENTENCES } from "../mock/data";
import { comma, db as fdb, fmtN, fmtT, levelColor, rnd } from "../lib/fmt";
import { useUI } from "../store";
import { useMic } from "../audio/mic";

type Phase = "ready" | "recording" | "review";
type Recent = { id: string; d: string; s: "good" | "warn"; txt: string };

const N = 120;
const CLIP_IDX = [34, 35, 78];
const amp = (i: number) => {
  if (i < 8 || i > N - 10) return 0.03 + rnd(i) * 0.04;
  const env = 0.5 + 0.3 * Math.sin(i * 0.19) + 0.2 * Math.sin(i * 0.071);
  const gap = Math.sin(i * 0.52) > 0.86 ? 0.2 : 1;
  return Math.max(0.06, Math.min(1, env * gap * (0.45 + 0.55 * rnd(i))));
};

export function SozlemYazgysy() {
  const v = useUI((s) => s.variant);
  // varyant üýtgände ekrany täzeden başlat (dizaýn ýagdaýlary üçin)
  return <SozlemInner key={JSON.stringify(v)} />;
}

function SozlemInner() {
  const v = useUI((s) => s.variant);
  const toast = useUI((s) => s.toast);
  const hasPdf = v.pdf !== "0";
  const micStatus = useMic((m) => m.status);
  const lostInfo = useMic((m) => m.lostInfo);
  const reopenMic = useMic((m) => m.reopen);
  // ?mic=0 dizaýn ýagdaýy mock; ýogsa hakyky mikrofon ýagdaýy
  const micOk = v.mic !== undefined ? v.mic !== "0" : !["lost", "none", "denied", "error"].includes(micStatus);
  const bad = v.hil === "erbet";
  const [phase, setPhase] = useState<Phase>((v.durum as Phase) || "ready");
  const ph: Phase = !hasPdf || !micOk ? "ready" : phase;
  const isReady = ph === "ready", isRec = ph === "recording", isReview = ph === "review";
  const canRec = micOk && hasPdf;

  const [idx, setIdx] = useState(0);
  const [mode, setMode] = useState<"random" | "seq">("random");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [el, setEl] = useState(0);
  const [minW, setMinW] = useState(4);
  const [maxW, setMaxW] = useState(24);
  const [noNum, setNoNum] = useState(true);
  const [dedup, setDedup] = useState(true);
  const [acc, setAcc] = useState(44);
  const [wrn, setWrn] = useState(2);
  const [skp, setSkp] = useState(1);
  const [sec, setSec] = useState(236);
  const [nextId, setNextId] = useState(1732);
  const [recent, setRecent] = useState<Recent[]>([
    { id: "#1731", d: "5,8 sek", s: "good", txt: "Kabul edildi" },
    { id: "#1730", d: "4,1 sek", s: "warn", txt: "Ses derejesi pes" },
    { id: "#1729", d: "7,3 sek", s: "good", txt: "Kabul edildi" },
  ]);

  const t = useTick(100, isRec || (isReady && canRec));
  useEffect(() => { if (isRec) setEl((e) => (e + 0.1 >= 8 ? 0 : e + 0.1)); }, [t, isRec]);

  const k = idx % SENTENCES.length;
  const sentence = edits[k] ?? SENTENCES[k];
  const next = SENTENCES[(idx + 1) % SENTENCES.length];
  const words = sentence.trim().split(/\s+/).length;

  // dalga formasy
  const vis = isRec ? Math.floor(Math.min(1, el / 6.2) * N) : 0;
  const wave = useMemo(() => Array.from({ length: N }, (_, i) => {
    const edge = i < 8 || i > N - 10;
    let h = Math.round(4 + amp(i) * 104);
    let c = "var(--border-2)";
    if (isReview) {
      if (bad && CLIP_IDX.includes(i)) { h = 112; c = "var(--rec)"; }
      else { if (bad) h = Math.round(4 + amp(i) * 44); c = edge ? "var(--muted-4)" : "var(--text-2)"; }
    } else if (isRec && i < vis) c = i > vis - 4 ? "var(--rec-soft)" : "var(--rec)";
    else h = 2;
    return { h, c };
  }), [isReview, isRec, bad, vis]);

  // dereje
  let dbv: number, clip = false, peak: number | null = null;
  if (!micOk) dbv = -60;
  else if (isRec) {
    const c = t % 60;
    if (c >= 56) { dbv = -0.4; clip = true; } else dbv = -13 + 4 * Math.sin(t * 0.9) + 2.5 * Math.sin(t * 2.3);
    peak = -8.6;
  } else if (isReview) { dbv = bad ? -29 : -19; peak = bad ? 0 : -7.2; clip = bad; }
  else dbv = -54 + 2 * Math.sin(t * 0.5);
  const lc = levelColor(dbv, isReady);
  const clipOn = clip && (isReview || Math.floor(t / 2) % 2 === 0);

  let hint = "Otag ümsüm · fon sesi gowy", hintC = "var(--muted)";
  if (!micOk) { hint = "Signal ýok: mikrofon birikdirilmedik"; hintC = "var(--rec-soft)"; }
  else if (isRec) {
    if (clip) { hint = "Klipping! Mikrofondan azajyk daşlaşyň ýa-da gazanjy azaldyň"; hintC = "var(--rec-soft)"; }
    else { hint = "Dereje maksat zolagynda (−18 … −6 dB)"; hintC = "var(--good-soft)"; }
  } else if (isReview) {
    if (bad) { hint = "Iň ýokary 0,0 dBFS (klipping) · ortaça dereje gaty pes"; hintC = "var(--rec-soft)"; }
    else { hint = "Iň ýokary −7,2 dB · maksat zolagynda"; hintC = "var(--good-soft)"; }
  }

  const qc: { k: "good" | "warn" | "bad"; t: string }[] = bad
    ? [{ k: "good", t: "Uzynlyk kadaly · 5,4 sek" }, { k: "bad", t: "Klipping · 2 nokatda" }, { k: "warn", t: "Ses derejesi pes · −29 dB" }, { k: "good", t: "Fon sesi kadaly · −55 dB" }]
    : [{ k: "good", t: "Uzynlyk kadaly · 6,1 sek" }, { k: "good", t: "Klipping ýok" }, { k: "good", t: "Dereje kadaly · −19 dB" }, { k: "warn", t: "Soňky ümsümlik gysga · 0,12 sek" }];
  const tone = { good: ["var(--good-bg)", "var(--good-bd)", "var(--good-soft)"], warn: ["var(--warn-bg)", "var(--warn-bd)", "var(--warn)"], bad: ["var(--bad-bg)", "var(--bad-bd)", "var(--rec-soft)"] };

  const f0 = 3412 - (noNum ? 286 : 0) - (dedup ? 40 : 0);
  const frac = Math.min(1, 0.55 + (maxW - minW) * 0.02088);
  const filtered = Math.round(f0 * frac);
  const coverN = (filtered / 3412) * 100;

  // ---- amallar ----
  const toggleRec = () => {
    if (!canRec) return;
    if (isReady) { setPhase("recording"); setEl(0); setEditing(false); }
    else if (isRec) setPhase("review");
    else { setPhase("recording"); setEl(0); }
  };
  const accept = () => {
    if (!isReview) return;
    setRecent((r) => [{ id: "#" + nextId, d: bad ? "5,4 sek" : "6,1 sek", s: (bad ? "warn" : "good") as "good" | "warn", txt: bad ? "Duýduryş bilen" : "Kabul edildi" }, ...r].slice(0, 3));
    setPhase("ready"); setIdx((i) => i + 1); setNextId((n) => n + 1);
    if (bad) setWrn((w) => w + 1); else setAcc((a) => a + 1);
    setSec((s) => s + (bad ? 5 : 6));
    toast(`#${nextId} klip kabul edildi`, bad ? "warn" : "good");
  };
  const retry = () => { if (isReview) { setPhase("recording"); setEl(0); } };
  const skip = () => { if (isReady || isReview) { setPhase("ready"); setIdx((i) => i + 1); setSkp((s) => s + 1); } };
  const startEdit = () => { if (isReady && !editing && hasPdf) { setEditing(true); setDraft(sentence); } };
  const saveEdit = () => { setEdits((e) => ({ ...e, [k]: draft })); setEditing(false); toast("Sözlemiň teksti üýtgedildi", "good"); };

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Space") { e.preventDefault(); toggleRec(); }
      else if (e.key === "Enter") accept();
      else if (e.key.toLowerCase() === "r") retry();
      else if (e.key === "ArrowRight") skip();
      else if (e.key.toLowerCase() === "p") { if (isReview) toast("Diňlemek 4-nji ädimde hakyky ses bilen işjeňleşer", "warn"); }
      else if (e.key.toLowerCase() === "e") { e.preventDefault(); startEdit(); }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  });

  const dimNav = isRec ? 0.28 : 1;
  const prim = { v: "good" as const }, light = { v: "primary" as const };
  const accVariant = bad ? "outline" : prim.v, rtVariant = bad ? light.v : "outline";

  const kbdAcc = bad ? undefined : { background: "rgba(0,0,0,0.12)", borderColor: "rgba(0,0,0,0.25)", color: "#08180f" };
  const kbdRt = bad ? { background: "rgba(0,0,0,0.06)", borderColor: "rgba(0,0,0,0.2)", color: "var(--bg)" } : undefined;

  const shortcuts: [string, string][] = [["Space", "Başla / sakla"], ["Enter", "Kabul et"], ["R", "Täzeden ýaz"], ["→", "Indiki / geç"], ["P", "Diňle"], ["E", "Teksti üýtget"]];

  return (
    <Shell title="Sözlem ýazgysy" micOn={micOk} dimNav={dimNav} dimTop={isRec ? 0.45 : 1}>
      {!micOk ? (
        <div role="alert" style={{ margin: "16px 40px 0", padding: "14px 18px", borderRadius: "var(--r-xl)", background: "rgba(255,94,77,0.1)", border: "1px solid var(--bad-bd)", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px 16px" }}>
          <span style={{ width: 36, height: 36, borderRadius: 9, background: "var(--rec-halo)", display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Icon name="micOff" size={18} stroke={2} color="var(--rec-soft)" /></span>
          <div style={{ flex: "1 1 320px", display: "flex", flexDirection: "column", gap: 3 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: "var(--rec-soft)" }}>Mikrofon birikmesi kesildi</span>
            <span style={{ fontSize: 13, lineHeight: 1.5, color: "var(--text-3)" }}>{lostInfo?.label || "DJI Mic Mini 2"} tapylmady. Ýazgy duruzyldy: soňky kabul edilen klip (#1731) saklandy{lostInfo?.saved ? `, ýarym galan ýazgy trash/${lostInfo.saved} diýip halas edildi.` : ", ýarym galan ýazgy ýok."}</span>
          </div>
          <Button variant="primary" style={{ height: 40, padding: "0 16px", borderRadius: "var(--r-md)" }} onClick={() => { void reopenMic(); toast("Mikrofon gözlenýär…"); }}>Täzeden barla</Button>
          <Button variant="outline" style={{ height: 40, padding: "0 14px", borderRadius: "var(--r-md)", borderColor: "var(--border-5)", fontWeight: 500 }} onClick={() => useUI.getState().go("mikrofon")}>Mikrofon sazlamalary</Button>
        </div>
      ) : null}

      <div style={{ flex: 1, display: "flex", flexWrap: "wrap", minWidth: 0 }}>
        {hasPdf ? (
          <main style={{ flex: "999 1 560px", minWidth: 0, boxSizing: "border-box", padding: "24px 40px 28px", display: "flex", flexDirection: "column", gap: 22 }}>
            <div className="fade" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, opacity: isRec ? 0.35 : 1 }}>
              <Segmented label="Sözlem tertibi" value={mode} onChange={setMode} options={[{ value: "random", label: "Tötänleýin", icon: <Icon name="shuffle" size={14} stroke={2} /> }, { value: "seq", label: "Yzygiderli", icon: <Icon name="list" size={14} stroke={2} /> }]} />
              <span className="mono" style={{ fontSize: 13, color: "var(--text-4)" }}>Sözlem <span style={{ color: "var(--text)", fontWeight: 600 }}>{fmtN(418 + idx)}</span> / {fmtN(filtered)}</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted)" }}><Icon name="file" size={14} stroke={2} />saýlanan-eserler.pdf · s. 112</span>
            </div>

            <section aria-label="Okaljak sözlem" style={{ display: "flex", flexDirection: "column", gap: 18, paddingTop: 8 }}>
              <div className="fade" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, minHeight: 30, opacity: isRec ? 0.35 : 1 }}>
                <span style={{ fontSize: 13, color: "var(--muted)" }}>{words} söz · garaşylýan wagt ≈ {comma(words * 0.42, 1)} sek</span>
                {isReady && !editing ? (
                  <button type="button" onClick={startEdit} style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 30, padding: "0 8px 0 10px", borderRadius: 7, border: "1px solid var(--border-2)", background: "transparent", color: "var(--text-3)", fontSize: 12, fontWeight: 500 }}>
                    <Icon name="edit" size={13} stroke={2} />Teksti üýtget<Kbd small>E</Kbd>
                  </button>
                ) : null}
                {edits[k] !== undefined ? <span style={{ height: 22, padding: "0 8px", borderRadius: 999, background: "var(--surface-4)", color: "var(--text-3)", fontSize: 11, fontWeight: 600, display: "inline-flex", alignItems: "center" }}>Tekst üýtgedildi</span> : null}
              </div>

              {!editing ? (
                <p style={{ margin: 0, maxWidth: 920, fontSize: 42, lineHeight: 1.36, fontWeight: 500, letterSpacing: "-0.015em", color: "var(--text-hi)", textWrap: "pretty" }}>{sentence}</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 920 }}>
                  <textarea aria-label="Sözlem teksti" rows={3} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} style={{ boxSizing: "border-box", width: "100%", padding: "14px 18px", borderRadius: "var(--r-xl)", border: "1px solid var(--muted-3)", background: "var(--surface-2)", color: "var(--text-hi)", fontSize: 34, lineHeight: 1.36, fontWeight: 500, resize: "vertical", outline: "none" }} />
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                    <Button variant="primary" style={{ height: 40, padding: "0 14px", borderRadius: "var(--r-md)" }} onClick={saveEdit}>Ýatda sakla</Button>
                    <Button variant="outline" style={{ height: 40, padding: "0 14px", borderRadius: "var(--r-md)", fontWeight: 500 }} onClick={() => setEditing(false)}>Ýatyr</Button>
                    <span className="sub">Üýtgetme diňe şu ýazgynyň tekstine degişli, asyl PDF üýtgemeýär.</span>
                  </div>
                </div>
              )}

              <div className="fade" style={{ display: "flex", gap: 14, alignItems: "baseline", maxWidth: 920, paddingTop: 14, borderTop: "1px solid var(--border-soft)", opacity: isRec ? 0.4 : 1 }}>
                <span style={{ flex: "none", fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--muted-2)" }}>Indiki</span>
                <p style={{ margin: 0, fontSize: 18, lineHeight: 1.5, color: "var(--muted-2)" }}>{next}</p>
              </div>
            </section>

            <section aria-label="Ses tolkuny we dereje" className="fade" style={{ padding: "18px 20px 16px", borderRadius: "var(--r-panel)", background: "var(--surface-2)", border: `1px solid ${isRec ? "rgba(255,94,77,0.4)" : "var(--border)"}`, display: "flex", flexDirection: "column", gap: 14, transition: "border-color .3s" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <span className={`badge ${isRec || !micOk ? "rec" : "idle"}`} style={{ gap: 8, background: isRec ? "var(--rec-bg)" : !micOk ? "rgba(255,94,77,0.1)" : "#1c1e22" }}>
                  <span className="dot" style={{ background: isRec || !micOk ? "var(--rec)" : isReview ? "var(--text)" : "var(--muted-2)", opacity: isRec ? (Math.floor(t / 5) % 2 === 0 ? 1 : 0.25) : 1 }} />
                  {!micOk ? "MIKROFON ÝOK" : isRec ? "ÝAZYLÝAR" : isReview ? "BARLAG" : "TAÝÝAR"}
                </span>
                <span className="mono" style={{ fontSize: 24, fontWeight: 500, color: isRec ? "var(--rec-soft)" : isReview ? "var(--text)" : "var(--muted-2)" }}>{isRec ? fmtT(el) : isReview ? (bad ? "00:05,4" : "00:06,1") : "00:00,0"}</span>
              </div>
              <div style={{ position: "relative", height: 116, display: "flex", alignItems: "center", gap: 2 }}>
                {wave.map((b, i) => <div key={i} style={{ flex: "1 1 0", minWidth: 2, height: b.h, borderRadius: 2, background: b.c }} />)}
                {isReady && canRec ? (
                  <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px", borderRadius: 8, background: "var(--surface-2)", fontSize: 13, color: "var(--text-4)" }}>Taýýar. Başlamak üçin<Kbd>Space</Kbd> basyň</span>
                  </div>
                ) : null}
              </div>
              {isReview ? (
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 16px", fontSize: 12, color: "var(--muted)" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--muted-4)" }} />Awtomatik kesiljek ümsümlik: başy 0,32 sek · soňy {bad ? "0,40" : "0,12"} sek</span>
                  {bad ? <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--rec)" }} />Klipping nokatlary</span> : null}
                </div>
              ) : null}
              <div style={{ display: "flex", alignItems: "flex-start", gap: 14, paddingTop: 4 }}>
                <span style={{ flex: "none", width: 64, paddingTop: 1, fontSize: 12, color: "var(--muted)" }}>{isRec ? "Giriş" : isReview ? "Ortaça" : "Fon sesi"}</span>
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  <LevelMeter db={dbv} peakDb={peak} showScale idle={isReady} />
                  <span style={{ fontSize: 12, color: hintC }}>{hint}</span>
                </div>
                <span className="mono" style={{ flex: "none", width: 68, textAlign: "right", fontSize: 13, fontWeight: 500, color: lc === "var(--muted-2)" ? "var(--text-4)" : lc }}>{micOk ? fdb(dbv) : "—"} dB</span>
                <span aria-label="Klipping görkezijisi" className="mono" style={{ flex: "none", height: 22, padding: "0 8px", borderRadius: 5, display: "inline-flex", alignItems: "center", fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", background: clipOn ? "var(--rec)" : "var(--surface-3)", color: clipOn ? "#1a0705" : "var(--muted-2)", border: `1px solid ${clipOn ? "var(--rec)" : "var(--border-2)"}` }}>CLIP</span>
              </div>
            </section>

            {isReady ? (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "20px 28px", paddingTop: 4 }}>
                <button type="button" aria-label="Ýazga başla" disabled={!canRec} onClick={toggleRec} style={{ width: 88, height: 88, flex: "none", borderRadius: "50%", border: `3px solid ${canRec ? "var(--rec)" : "var(--border-5)"}`, background: "transparent", padding: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ width: 62, height: 62, borderRadius: "50%", background: canRec ? "var(--rec)" : "var(--border-2)" }} />
                </button>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 200 }}>
                  <span style={{ fontSize: 17, fontWeight: 600 }}>{micOk ? "Ýazga başla" : "Mikrofon birikdirilmedik"}</span>
                  {canRec ? <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted)" }}>ýa-da<Kbd>Space</Kbd> basyň</span> : <span style={{ fontSize: 13, color: "var(--muted)" }}>Mikrofon birikdirilenden soň ýazgy açylar</span>}
                </div>
              </div>
            ) : null}

            {isRec ? (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: "20px 28px", paddingTop: 4 }}>
                <button type="button" aria-label="Ýazgyny sakla" onClick={toggleRec} style={{ width: 88, height: 88, flex: "none", borderRadius: "50%", border: "none", background: "var(--rec)", boxShadow: `0 0 0 ${Math.round(6 + 6 * Math.abs(Math.sin(t * 0.25)))}px var(--rec-halo)`, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", transition: "box-shadow .1s linear" }}>
                  <span style={{ width: 28, height: 28, borderRadius: 6, background: "#fff" }} />
                </button>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 200 }}>
                  <span style={{ fontSize: 17, fontWeight: 600 }}>Sakla we barla</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted)" }}><Kbd>Space</Kbd> · ýazgy awtomatik barlaga geçer</span>
                </div>
              </div>
            ) : null}

            {isReview ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  <span style={{ marginRight: 4, fontSize: 13, color: "var(--text-4)" }}>Awtomatik barlag</span>
                  {qc.map((q) => (
                    <span key={q.t} style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 28, padding: "0 11px", borderRadius: 999, background: tone[q.k][0], border: `1px solid ${tone[q.k][1]}`, color: tone[q.k][2], fontSize: 12, fontWeight: 500 }}>
                      <Icon name={q.k === "good" ? "check" : q.k === "warn" ? "warn" : "x"} size={13} stroke={q.k === "warn" ? 2.2 : 2.4} />{q.t}
                    </span>
                  ))}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                  <Button variant={accVariant} size="lg" kbd="Enter" kbdStyle={kbdAcc} onClick={accept}><Icon name="check" size={16} stroke={2.4} />Kabul et</Button>
                  <Button variant={rtVariant} size="lg" kbd="R" kbdStyle={kbdRt} onClick={retry}><Icon name="retry" size={16} stroke={2.2} />Täzeden ýaz</Button>
                  <Button variant="outline" size="lg" kbd="P" style={{ fontWeight: 500, padding: "0 14px 0 16px" }} onClick={() => toast("Diňlemek 4-nji ädimde hakyky ses bilen işjeňleşer", "warn")}><Icon name="play" size={14} />Diňle</Button>
                  <span style={{ flex: "1 1 0" }} />
                  <Button variant="ghost" size="lg" kbd="→" style={{ padding: "0 14px" }} onClick={skip}>Geç</Button>
                </div>
                <span style={{ fontSize: 13, color: bad ? "var(--rec-soft)" : "var(--text-4)" }}>
                  {bad ? "Netije: täzeden ýazmak maslahat berilýär. Klipping TTS modeliniň hilini peseldýär." : "Netije: kabul edip bolýar · 1 duýduryş, ümsümlik eksportda awtomatik doldurylar."}
                </span>
              </div>
            ) : null}

            <div className="fade" style={{ marginTop: "auto", display: "flex", flexWrap: "wrap", gap: "10px 22px", paddingTop: 16, borderTop: "1px solid var(--border-soft)", fontSize: 12, color: "var(--muted)", opacity: isRec ? 0.55 : 1 }}>
              {shortcuts.map(([kk, l]) => <span key={kk} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><Kbd>{kk}</Kbd>{l}</span>)}
            </div>
          </main>
        ) : (
          <main style={{ flex: "999 1 560px", minWidth: 0, boxSizing: "border-box", padding: "32px 40px", display: "flex", flexDirection: "column" }}>
            <EmptyState icon={<Icon name="upload" size={30} color="var(--text)" />} title="PDF faýlyny şu ýere süýräp taşlaň" text="Ses Ýazgy kitapdan sözlemleri awtomatik çykarar, gaty gysga ýa-da uzyn sözlemleri süzer we olary bir-birden okamaga taýýarlar."
              hint={<span style={{ fontSize: 12, color: "var(--muted-2)" }}>Diňe tekst gatlakly PDF · iň köp 200 MB</span>}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 14 }}>
                <Button variant="primary" style={{ height: 46, padding: "0 20px", fontSize: 15, borderRadius: "var(--r-lg)" }} onClick={() => toast("PDF ýüklemek 4-nji ädimde işjeňleşer", "warn")}>Faýl saýla</Button>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--muted)" }}>ýa-da<Kbd>Ctrl</Kbd><Kbd>O</Kbd></span>
              </div>
            </EmptyState>
          </main>
        )}

        <aside aria-label="Çeşme, süzgüçler we seans" className="fade" style={{ flex: "1 1 320px", boxSizing: "border-box", padding: "24px 24px 28px", borderLeft: "1px solid var(--border-nav)", background: "var(--rail)", display: "flex", flexDirection: "column", gap: 16, opacity: isRec ? 0.28 : 1 }}>
          <section className="card" style={{ padding: 16, borderRadius: "var(--r-card)", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Çeşme</h2>
              {hasPdf ? <Button variant="outline" size="sm" style={{ height: 28, fontSize: 12, color: "var(--text-3)", borderColor: "var(--border-2)" }} onClick={() => toast("PDF çalyşmak 4-nji ädimde işjeňleşer", "warn")}>Çalyş</Button> : null}
            </div>
            {hasPdf ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                  <span style={{ width: 40, height: 40, flex: "none", borderRadius: 9, background: "var(--surface-4)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name="file" size={18} color="var(--text-3)" /></span>
                  <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>saýlanan-eserler.pdf</span>
                    <span className="sub" >212 sahypa · 3 412 sözlem çykaryldy</span>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, height: 44, borderRadius: "var(--r-lg)", border: "1px dashed var(--border-4)", fontSize: 12, color: "var(--text-4)" }}><Icon name="upload" size={14} stroke={2} />Başga PDF-i şu ýere süýräň</div>
              </>
            ) : <span style={{ fontSize: 13, lineHeight: 1.5, color: "var(--muted)" }}>Entek PDF ýüklenmedi. Ýüklenenden soň sözlem sany we süzgüçler şu ýerde görüner.</span>}
          </section>

          <section className="card" style={{ padding: 16, borderRadius: "var(--r-card)", display: "flex", flexDirection: "column", gap: 14, opacity: hasPdf ? 1 : 0.45 }}>
            <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Süzgüçler</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
              {[
                { l: "Iň az söz", v: minW, dec: () => setMinW(Math.max(1, minW - 1)), inc: () => setMinW(Math.min(maxW - 1, minW + 1)) },
                { l: "Iň köp söz", v: maxW, dec: () => setMaxW(Math.max(minW + 1, maxW - 1)), inc: () => setMaxW(Math.min(40, maxW + 1)) },
              ].map((s) => (
                <div key={s.l} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <span className="sub">{s.l}</span>
                  <div className="stepper">
                    <button type="button" aria-label={`${s.l} sanyny azalt`} onClick={s.dec}>−</button><span>{s.v}</span><button type="button" aria-label={`${s.l} sanyny köpelt`} onClick={s.inc}>+</button>
                  </div>
                </div>
              ))}
            </div>
            {[{ l: "Sanly sözlemleri aýyr", s: "1999, 3-nji, 25% ýaly", on: noNum, set: setNoNum }, { l: "Gaýtalanýanlary aýyr", s: "Öň ýazylan sözlemler", on: dedup, set: setDedup }].map((r) => (
              <div key={r.l} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 13 }}>{r.l}</span><span className="sub" >{r.s}</span></div>
                <Switch on={r.on} onChange={r.set} label={r.l} />
              </div>
            ))}
            <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                <span style={{ fontSize: 13, color: "var(--text-4)" }}>Süzgüçden soň</span>
                <span className="mono" style={{ fontSize: 14, fontWeight: 600 }}>{fmtN(filtered)} sözlem</span>
              </div>
              <div style={{ height: 6, borderRadius: 3, background: "var(--border)", overflow: "hidden" }}><div style={{ width: coverN.toFixed(1) + "%", height: "100%", background: "var(--text-3)" }} /></div>
              <span className="sub" >{comma(coverN, 1)}% saklandy · 3 412 sözlemden</span>
            </div>
          </section>

          <section className="card" style={{ padding: 16, borderRadius: "var(--r-card)", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Bu seans</h2><span className="sub" >16:09-dan bäri</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 28, fontWeight: 650, letterSpacing: "-0.02em" }}>{hasPdf ? acc + wrn : 0}</span><span className="sub" >sözlem ýazyldy</span></div>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 28, fontWeight: 650, letterSpacing: "-0.02em" }}>{hasPdf ? Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0") : "0:00"}</span><span className="sub" >min arassa ses</span></div>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", fontSize: 12, color: "var(--text-4)" }}>
              {[["var(--good)", "Kabul", acc], ["var(--warn)", "Duýduryş", wrn], ["var(--muted-2)", "Geçilen", skp]].map(([c, l, n]) => (
                <span key={String(l)} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span className="dot" style={{ width: 7, height: 7, background: String(c) }} />{l} {hasPdf ? n : 0}</span>
              ))}
            </div>
            {hasPdf ? (
              <div style={{ display: "flex", flexDirection: "column", paddingTop: 4, borderTop: "1px solid var(--border)" }}>
                {recent.map((r) => (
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
