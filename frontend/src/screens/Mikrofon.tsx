import { useEffect, useMemo, useRef, useState } from "react";
import { Shell } from "../components/Shell";
import { Icon } from "../components/Icon";
import { Button, LevelMeter, Segmented, Switch } from "../components/ui";
import { comma, db as fdb, khz, levelColor, neg } from "../lib/fmt";
import { useUI } from "../store";
import { useLevel, useMic, useSettings } from "../audio/mic";
import { engine } from "../audio/engine";
import { encodeWav, peaksOf, rmsDb } from "../audio/wav";
import { api } from "../lib/api";

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return <section aria-label={label} className="card card-pad" style={{ gap: 18 }}>{children}</section>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div style={{ display: "flex", flexDirection: "column", gap: 6 }}><span className="sub">{label}</span>{children}</div>;
}

const RATES: [string, number][] = [["22,05", 22050], ["44,1", 44100], ["48", 48000]];
const STATUS_TXT: Record<string, string> = {
  idle: "Garaşylýar…", opening: "Açylýar…", live: "Birikdirildi", lost: "Birikme kesildi",
  none: "Mikrofon tapylmady", denied: "Rugsat berilmedi", error: "Ýalňyşlyk",
};

/** Ümsümlik synagynyň derejesi: < −60 gowy, −60 … −50 kabul ederlik, > −50 erbet. */
export const noiseGrade = (d: number) => (d < -60 ? "good" : d <= -50 ? "ok" : "bad");
const GRADE = {
  good: { t: "Gowy", c: "ok" },
  ok: { t: "Kabul ederlik", c: "warn" },
  bad: { t: "Erbet", c: "bad" },
} as const;

export function Mikrofon() {
  const toast = useUI((s) => s.toast);
  const s = useSettings((x) => x.s);
  const patch = useSettings((x) => x.patch);
  const { status, devices, label, rate, processing, reopen } = useMic();
  const lvl = useLevel();
  const live = status === "live";

  const [devOpen, setDevOpen] = useState(false);
  const [test, setTest] = useState<"idle" | "running">("idle");
  const [testT, setTestT] = useState(0);
  const [autoGainBusy, setAutoGainBusy] = useState(false);

  // synag ýazgysy
  const [rec, setRec] = useState(false);
  const [recT, setRecT] = useState(0);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [clipPeaks, setClipPeaks] = useState<number[]>([]);
  const [clipDur, setClipDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // iň ýokary nokady 1,5 sek saklamak
  const hold = useRef({ v: -120, at: 0 });
  const now = performance.now();
  if (lvl.peakDb >= hold.current.v || now - hold.current.at > 1500) hold.current = { v: lvl.peakDb, at: now };
  const peakHold = hold.current.v;

  // ---- ümsümlik synagy (5 sek) ----
  useEffect(() => {
    if (test !== "running") return;
    if (testT >= 50) {
      const cap = engine.stopCapture();
      setTest("idle");
      const skip = Math.round(cap.sampleRate * 0.3);
      const d = rmsDb(cap.channels, skip);
      api.post<{ grade: string }>("/api/mic/noise-floor", { db: d, note: "" })
        .then(() => { void useSettings.getState().load(); toast(`Ümsümlik synagy: ${neg(comma(d, 1))} dB · ${GRADE[noiseGrade(d)].t}`, noiseGrade(d) === "bad" ? "bad" : noiseGrade(d) === "ok" ? "warn" : "good"); })
        .catch((e) => toast("Netije saklanmady: " + e.message, "bad"));
      return;
    }
    const id = setTimeout(() => setTestT((x) => x + 1), 100);
    return () => clearTimeout(id);
  }, [test, testT, toast]);

  const runTest = () => {
    if (!live) return toast("Mikrofon birikdirilmedik", "bad");
    engine.startCapture();
    setTestT(0);
    setTest("running");
  };

  // ---- awtomatik gazanç: 4 sek gürläň, RMS ≈ −15 dB ----
  const autoGain = () => {
    if (!live || !s) return toast("Mikrofon birikdirilmedik", "bad");
    setAutoGainBusy(true);
    toast("4 sekunt adaty gürleýşiňiz ýaly gürläň…");
    const vals: number[] = [];
    const off = engine.onBlock((r) => { if (r > -70) vals.push(r); });
    setTimeout(() => {
      off();
      setAutoGainBusy(false);
      if (vals.length < 20) return toast("Ses eşidilmedi, gaýtadan synanyşyň", "warn");
      vals.sort((a, b) => a - b);
      const p90 = vals[Math.floor(vals.length * 0.9)];
      const g = Math.max(0, Math.min(40, Math.round(s.input_gain_db + (-15 - p90))));
      patch({ input_gain_db: g });
      toast(`Gazanç +${g} dB edilip sazlandy`, "good");
    }, 4000);
  };

  // ---- synag ýazgysy ----
  useEffect(() => {
    if (!rec) return;
    const id = setInterval(() => setRecT((x) => x + 0.1), 100);
    return () => clearInterval(id);
  }, [rec]);
  const startRec = () => {
    if (!live) return toast("Mikrofon birikdirilmedik", "bad");
    audioRef.current?.pause();
    setPlaying(false);
    setRecT(0);
    engine.startCapture();
    setRec(true);
  };
  const stopRec = () => {
    const cap = engine.stopCapture();
    setRec(false);
    if (!cap.channels[0].length) return;
    const wav = encodeWav(cap.channels, cap.sampleRate, s?.bit_depth ?? "16");
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    setClipUrl(URL.createObjectURL(new Blob([wav], { type: "audio/wav" })));
    setClipPeaks(peaksOf(cap.channels[0], 60));
    setClipDur(cap.channels[0].length / cap.sampleRate);
  };
  const play = () => {
    if (!clipUrl) return toast("Ilki synag ýazgysyny ýazyň", "warn");
    if (playing) { audioRef.current?.pause(); setPlaying(false); return; }
    const a = new Audio(clipUrl);
    audioRef.current = a;
    a.onended = () => setPlaying(false);
    void a.play();
    setPlaying(true);
  };
  useEffect(() => { if (rec && recT >= 60) stopRec(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [recT, rec]);
  useEffect(() => () => { audioRef.current?.pause(); engine.isCapturing && engine.stopCapture(); }, []);

  const wave = useMemo(() => (clipPeaks.length ? clipPeaks.map((p) => Math.max(3, Math.round(Math.sqrt(p) * 38))) : Array.from({ length: 60 }, () => 3)), [clipPeaks]);

  if (!s) {
    return (
      <Shell>
        <main style={{ padding: 40, color: "var(--muted)", fontSize: 14 }}>Taslama açylýar… Backend (127.0.0.1:8000) işleýärmi barlaň.</main>
      </Shell>
    );
  }

  // ---- netijeler ----
  const silent = test === "running";
  const rms = live ? lvl.rmsDb : -120;
  const lvlDb = live ? Math.max(-60, Math.min(-0.2, rms)) : -60;
  const clipping = live && peakHold >= -0.5;
  let statusTxt = "Dereje kadaly", statusC = "var(--good-soft)";
  if (!live) { statusTxt = STATUS_TXT[status]; statusC = "var(--rec-soft)"; }
  else if (silent) { statusTxt = "Ümsümlik ölçelýär"; statusC = "var(--text-4)"; }
  else if (clipping) { statusTxt = "Klipping howpy: gazanjy azaldyň"; statusC = "var(--rec-soft)"; }
  else if (rms < -24) { statusTxt = "Ses pes: gazanjy artdyryň"; statusC = "var(--warn)"; }
  const lc = levelColor(lvlDb, silent || !live);

  const nf = s.noise_floor_db;
  const grade = nf == null ? null : GRADE[noiseGrade(nf)];
  const nfPos = nf == null ? 0 : Math.max(0, Math.min(100, ((nf + 80) / 50) * 100));
  const nfAt = s.noise_floor_at ? new Date(s.noise_floor_at) : null;
  const sameDay = nfAt && nfAt.toDateString() === new Date().toDateString();
  const when = nfAt ? `${sameDay ? "şu gün" : nfAt.toLocaleDateString("tk")} ${nfAt.toTimeString().slice(0, 5)}` : "";

  const rateKey = RATES.find(([, v]) => v === s.sample_rate)?.[0] ?? "44,1";
  const mmss = (t: number) => "00:" + t.toFixed(1).padStart(4, "0").replace(".", ",");

  return (
    <Shell>
      <main style={{ boxSizing: "border-box", width: "100%", maxWidth: 1240, padding: "24px 28px 32px", display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <Section label="Giriş enjamy">
            <h2 className="h-card">Giriş enjamy</h2>
            <div style={{ position: "relative" }}>
              <button type="button" aria-expanded={devOpen} onClick={() => setDevOpen((v) => !v)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: "var(--r-xl)", border: "1px solid var(--border-3)", background: "var(--surface-2)", color: "var(--text)", textAlign: "left" }}>
                <span style={{ width: 38, height: 38, flex: "none", borderRadius: 9, background: "var(--surface-4)", display: "inline-flex", alignItems: "center", justifyContent: "center" }}><Icon name={live ? "mic" : "micOff"} size={18} stroke={1.8} color={live ? "var(--text)" : "var(--rec-soft)"} /></span>
                <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                  <span style={{ fontSize: 15, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{live ? label || "Mikrofon" : "Mikrofon birikdirilmedik"}</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: live ? "var(--good-soft)" : "var(--rec-soft)" }}>
                    <span className="dot" style={{ width: 6, height: 6, background: live ? "var(--good)" : "var(--rec)" }} />{STATUS_TXT[status]}{live && rate ? ` · ${khz(rate)} kHz` : ""}
                  </span>
                </span>
                <Icon name="chevDown" size={16} color="var(--muted)" stroke={2} />
              </button>
              {devOpen ? (
                <div role="listbox" aria-label="Enjamlar" style={{ position: "absolute", zIndex: 5, top: 66, left: 0, right: 0, padding: 6, borderRadius: "var(--r-xl)", background: "var(--surface-3)", border: "1px solid var(--border-3)", boxShadow: "var(--shadow-menu)", display: "flex", flexDirection: "column" }}>
                  {devices.length === 0 ? <span style={{ padding: "10px 12px", fontSize: 13, color: "var(--muted)" }}>Giriş enjamy tapylmady</span> : null}
                  {devices.map((d, i) => {
                    const on = d.deviceId === s.device_id || (!s.device_id && d.deviceId === "default");
                    return (
                      <button key={d.deviceId} type="button" role="option" aria-selected={on} onClick={() => { patch({ device_id: d.deviceId }); setDevOpen(false); }} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 8, border: "none", background: on ? "var(--border)" : "transparent", color: "var(--text)", fontSize: 14, textAlign: "left" }}>
                        <span style={{ flex: 1 }}>{d.label || `Mikrofon ${i + 1}`}</span>
                        {on ? <Icon name="check" size={14} stroke={2.4} color="var(--good-soft)" /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
            {!live ? (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                <Button variant="primary" size="md" onClick={() => void reopen()}>Täzeden barla</Button>
                <span className="sub">{status === "denied" ? "Brauzer saýlawlarynda mikrofon rugsadyny beriň." : "Mikrofony birikdiriň; enjam peýda bolanda özi birikýär."}</span>
              </div>
            ) : null}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14 }}>
              <Field label="Nusga ýygylygy"><Segmented full mono label="Nusga ýygylygy" value={rateKey} onChange={(v) => patch({ sample_rate: RATES.find(([k]) => k === v)![1] })} options={RATES.map(([k]) => ({ value: k, label: k }))} /></Field>
              <Field label="Bit çuňlugy"><Segmented full mono label="Bit çuňlugy" value={s.bit_depth} onChange={(v) => patch({ bit_depth: v })} options={(["16", "24", "32f"] as const).map((v) => ({ value: v, label: v }))} /></Field>
              <Field label="Kanal"><Segmented full label="Kanal" value={s.channels === 2 ? "Stereo" : "Mono"} onChange={(v) => patch({ channels: v === "Stereo" ? 2 : 1 })} options={["Mono", "Stereo"].map((v) => ({ value: v, label: v }))} /></Field>
            </div>
            <span className="sub lh">Eksportda Piper üçin 22,05 kHz-e, wav2vec2 üçin 16 kHz-e awtomatik öwrülýär. Asyl ýazgy üýtgemeýär.</span>
            {live ? (
              <span className="sub" style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px" }}>
                <span>Echo ýok edijisi: <b style={{ color: processing.echoCancellation ? "var(--rec-soft)" : "var(--good-soft)", fontWeight: 500 }}>{processing.echoCancellation ? "ÖÇ" : "öçük"}</b></span>
                <span>Şuw ýatyryjy: <b style={{ color: processing.noiseSuppression ? "var(--rec-soft)" : "var(--good-soft)", fontWeight: 500 }}>{processing.noiseSuppression ? "ÖÇ" : "öçük"}</b></span>
                <span>Awto gazanç (AGC): <b style={{ color: processing.autoGainControl ? "var(--rec-soft)" : "var(--good-soft)", fontWeight: 500 }}>{processing.autoGainControl ? "ÖÇ" : "öçük"}</b></span>
              </span>
            ) : null}
          </Section>

          <Section label="Giriş derejesi we gazanç">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <h2 className="h-card">Giriş derejesi</h2>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, color: statusC }}><span className="dot" style={{ width: 7, height: 7, background: statusC }} />{statusTxt}</span>
            </div>
            <LevelMeter large showScale db={lvlDb} peakDb={live ? peakHold : null} idle={silent || !live} zeroLabel="0 dB" zoneAlpha={0.2} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 1, borderRadius: "var(--r-lg)", overflow: "hidden", background: "var(--border)", border: "1px solid var(--border)" }}>
              {[
                { l: "RMS", v: live ? `${fdb(rms)} dB` : "—", c: lc === "var(--muted-2)" ? "var(--text)" : lc },
                { l: "Iň ýokary", v: live ? `${fdb(peakHold)} dB` : "—", c: undefined },
                { l: "Klipping", v: lvl.clipEvents ? String(lvl.clipEvents) : "0", c: lvl.clipEvents ? "var(--rec-soft)" : undefined },
              ].map((m) => (
                <div key={m.l} style={{ display: "flex", flexDirection: "column", gap: 2, padding: "12px 14px", background: "var(--surface)" }}>
                  <span style={{ fontSize: 11, color: "var(--muted)" }}>{m.l}</span>
                  <span className="mono" style={{ fontSize: 18, fontWeight: 500, color: m.c }}>{m.v}</span>
                </div>
              ))}
            </div>
            <label style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span style={{ fontSize: 13 }}>Giriş gazanjy</span><span className="mono" style={{ fontSize: 13, fontWeight: 500 }}>+{s.input_gain_db} dB</span></span>
              <input type="range" min={0} max={40} step={1} value={s.input_gain_db} onChange={(e) => patch({ input_gain_db: parseInt(e.target.value, 10) })} style={{ width: "100%" }} />
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
              <Button variant="outline" size="md" disabled={autoGainBusy} onClick={autoGain}>{autoGainBusy ? "Gürläň…" : "Awtomatik sazla"}</Button>
              <Button variant="ghost" size="md" onClick={() => { engine.resetClip(); useLevel.setState({ clipEvents: 0 }); }}>Klipping sanawjyny nollat</Button>
              <span className="sub">Adaty gürleýşiňizde RMS −18 … −12 dB aralygynda bolsun.</span>
            </div>
          </Section>

          <Section label="Gulaklyk arkaly diňlemek">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <h2 className="h-card">Gulaklyk arkaly diňlemek</h2>
                <span className="sub">Öz sesiňizi ýazgy wagtynda eşidiň · gijikme ≈ {engine.ctx ? Math.round((engine.ctx.baseLatency + (engine.ctx.outputLatency || 0)) * 1000) || 12 : 12} ms</span>
              </div>
              <Switch large on={s.monitor} onChange={(v) => { patch({ monitor: v }); if (v) toast("Gulaklyk dakyň: dinamikde ulanmak jaňlama (feedback) döredýär", "warn"); }} label="Gulaklyk arkaly diňlemek" />
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 14, opacity: s.monitor ? 1 : 0.4 }}>
              <span style={{ fontSize: 13, width: 90 }}>Ses güýji</span>
              <input type="range" min={0} max={100} value={s.monitor_vol} disabled={!s.monitor} onChange={(e) => patch({ monitor_vol: parseInt(e.target.value, 10) })} style={{ flex: 1 }} />
              <span className="mono" style={{ fontSize: 12, width: 40, textAlign: "right" }}>{s.monitor_vol}%</span>
            </label>
          </Section>
        </div>

        <div style={{ flex: "1 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <Section label="Otagyň ümsümlik synagy">
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <h2 className="h-card">Otagyň ümsümlik synagy</h2>
              <span className="sub lh">5 sekunt dymyň: fon sesi (noise floor) ölçeler.</span>
            </div>
            {silent ? (
              <div style={{ display: "flex", alignItems: "center", gap: 16, padding: 16, borderRadius: "var(--r-xl)", background: "var(--surface-2)", border: "1px solid rgba(255,94,77,0.35)" }}>
                <span className="mono" style={{ fontSize: 34, fontWeight: 500, color: "var(--rec-soft)" }}>{Math.max(0, Math.ceil((50 - testT) / 10))}</span>
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
                  <span style={{ fontSize: 13, color: "var(--text-3)" }}>Dymyň… ölçelýär</span>
                  <div style={{ height: 6, borderRadius: 3, background: "var(--border)", overflow: "hidden" }}><div style={{ width: `${(testT / 50) * 100}%`, height: "100%", background: "var(--rec)" }} /></div>
                </div>
              </div>
            ) : nf != null && grade ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
                  <span className="mono" style={{ fontSize: 40, fontWeight: 500, letterSpacing: "-0.02em" }}>{fdb(nf, 0)} dB</span>
                  <span className={`badge ${grade.c}`} style={{ height: 26, fontWeight: 600, fontSize: 13 }}>{grade.t}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ position: "relative", display: "flex", height: 10, borderRadius: 5, overflow: "hidden" }}>
                    <span style={{ width: "40%", background: "rgba(61,214,140,0.55)" }} /><span style={{ width: "20%", background: "rgba(245,192,74,0.55)" }} /><span style={{ width: "40%", background: "rgba(255,94,77,0.55)" }} />
                  </div>
                  <div style={{ position: "relative", height: 0 }}>
                    <span style={{ position: "absolute", top: -18, left: nfPos + "%", width: 3, height: 16, marginLeft: -1, borderRadius: 1, background: "var(--text)", boxShadow: "0 0 0 2px var(--surface)" }} />
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)" }}>
                    <span>−80 dB</span><span style={{ color: "var(--good-soft)" }}>Gowy &lt; −60</span><span style={{ color: "var(--warn)" }}>Kabul ederlik</span><span style={{ color: "var(--rec-soft)" }}>Erbet &gt; −50</span><span>−30</span>
                  </div>
                </div>
                <span className="sub">Soňky synag: {when}</span>
              </div>
            ) : <span style={{ fontSize: 13, color: "var(--muted)" }}>Entek synag geçirilmedi. Düwmä basyp otagyň fon sesini ölçäň.</span>}
            <Button variant="primary" size="md" disabled={silent || !live} style={{ alignSelf: "flex-start", height: 40, padding: "0 16px", fontSize: 14 }} onClick={runTest}>
              {silent ? "Ölçelýär…" : nf != null ? "Synagy täzeden geçir (5 sek)" : "Synagy başla (5 sek)"}
            </Button>
          </Section>

          <Section label="Synag ýazgysy">
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <h2 className="h-card">Synag ýazgysy</h2>
              <span className="sub">Bir sözlem okaň, soňra diňläp sesiň arassalygyny barlaň.</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <button type="button" aria-label={rec ? "Synag ýazgysyny sakla" : "Synag ýazgysyny başla"} onClick={rec ? stopRec : startRec} style={{ width: 44, height: 44, flex: "none", borderRadius: "50%", border: rec ? "none" : "2px solid var(--rec)", background: rec ? "var(--rec)" : "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>
                {rec ? <span style={{ width: 16, height: 16, borderRadius: 3, background: "#fff" }} /> : <span style={{ width: 28, height: 28, borderRadius: "50%", background: "var(--rec)" }} />}
              </button>
              <button type="button" aria-label={playing ? "Duruz" : "Synag ýazgysyny diňle"} className="icon-btn" disabled={!clipUrl || rec} onClick={play} style={{ width: 44, height: 44, borderRadius: "50%", borderColor: "var(--border-4)", opacity: clipUrl && !rec ? 1 : 0.4 }}><Icon name={playing ? "pause" : "play"} size={14} /></button>
              <div aria-hidden="true" style={{ flex: 1, minWidth: 0, height: 40, display: "flex", alignItems: "center", gap: 1 }}>
                {wave.map((h, i) => <span key={i} style={{ flex: "1 1 0", height: h, borderRadius: 1, background: "var(--wave)" }} />)}
              </div>
              <span className="mono" style={{ fontSize: 12, color: rec ? "var(--rec-soft)" : "var(--text-4)" }}>{mmss(rec ? recT : clipDur)}</span>
            </div>
          </Section>

          <Section label="Awtomatik duruzmak">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                <h2 className="h-card">Awtomatik duruzmak</h2>
                <span className="sub">Sözlem ýazgysynda ümsümlik başlanda ýazgy özi saklanýar</span>
              </div>
              <Switch large on={s.auto_stop} onChange={(v) => patch({ auto_stop: v })} label="Awtomatik duruzmak" />
            </div>
            <label style={{ display: "flex", flexDirection: "column", gap: 8, opacity: s.auto_stop ? 1 : 0.4 }}>
              <span style={{ display: "flex", justifyContent: "space-between" }}><span style={{ fontSize: 13 }}>Ümsümlik çägi</span><span className="mono" style={{ fontSize: 13 }}>{neg(String(s.silence_threshold_db))} dB</span></span>
              <input type="range" min={-60} max={-20} value={s.silence_threshold_db} disabled={!s.auto_stop} onChange={(e) => patch({ silence_threshold_db: parseInt(e.target.value, 10) })} style={{ width: "100%" }} />
            </label>
            <label style={{ display: "flex", flexDirection: "column", gap: 8, opacity: s.auto_stop ? 1 : 0.4 }}>
              <span style={{ display: "flex", justifyContent: "space-between" }}><span style={{ fontSize: 13 }}>Ümsümlikden soň duruzmak</span><span className="mono" style={{ fontSize: 13 }}>{comma(s.silence_hold_s, 1)} sek</span></span>
              <input type="range" min={5} max={30} value={Math.round(s.silence_hold_s * 10)} disabled={!s.auto_stop} onChange={(e) => patch({ silence_hold_s: parseInt(e.target.value, 10) / 10 })} style={{ width: "100%" }} />
            </label>
          </Section>
        </div>
      </main>
    </Shell>
  );
}
