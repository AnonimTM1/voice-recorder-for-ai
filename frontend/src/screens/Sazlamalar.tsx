import { useEffect, useState } from "react";
import { useSettings } from "../audio/mic";
import { Shell } from "../components/Shell";
import { Button, Segmented, Stepper } from "../components/ui";
import { useUI } from "../store";

const BASE = { goal: 5, fmt: "WAV · 44,1 kHz", minS: 1, maxS: 15, tpl: "tk_{nomer:06}.wav" };
type S = typeof BASE;

function Row({ title, sub, children, top }: { title: string; sub: string; children: React.ReactNode; top?: boolean }) {
  return (
    <div className="setting-row" style={top ? { alignItems: "flex-start" } : undefined}>
      <div style={{ flex: "1 1 220px", display: "flex", flexDirection: "column", gap: 3 }}>
        <span style={{ fontSize: 14, fontWeight: 500 }}>{title}</span>
        <span className="sub" >{sub}</span>
      </div>
      <div style={{ flex: "1 1 360px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>{children}</div>
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section aria-label={label} className="card">
      <h2 className="section-head">{label}</h2>
      {children}
    </section>
  );
}

export function Sazlamalar() {
  const toast = useUI((s) => s.toast);
  const live = useSettings((x) => x.s);
  const patch = useSettings((x) => x.patch);
  const fromLive = (): S => live ? { goal: live.goal_hours, fmt: live.sample_rate === 22050 ? "WAV · 22,05 kHz" : "WAV · 44,1 kHz", minS: live.min_clip_s, maxS: live.max_clip_s, tpl: live.name_template } : BASE;
  const [base, setBase] = useState<S>(fromLive);
  const [st, setSt] = useState<S>(fromLive);
  useEffect(() => { const v = fromLive(); setBase(v); setSt(v); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [live === null]);
  const dirty = (Object.keys(base) as (keyof S)[]).some((k) => st[k] !== base[k]);
  const set = <K extends keyof S>(k: K, v: S[K]) => setSt((s) => ({ ...s, [k]: v }));
  const preview = st.tpl
    .replace(/\{nomer:0?(\d+)\}/g, (_m, n) => String(1733).padStart(parseInt(n, 10), "0"))
    .replace(/\{nomer\}/g, "1733")
    .replace(/\{bap\}/g, "03")
    .replace(/\{sene\}/g, "20261130");
  return (
    <Shell>
      <main style={{ boxSizing: "border-box", width: "100%", maxWidth: 920, padding: "28px 32px 32px", display: "flex", flexDirection: "column", gap: 20 }}>
        <Group label="Taslama">
          <Row title="Taslama papkasy" sub="Ýazgylar we metadata.csv şu ýerde saklanýar">
            <input className="input mono" aria-label="Taslama papkasy" value="~/ses-yazgy/türkmen-ses-v1" readOnly style={{ flex: 1, minWidth: 0, color: "var(--text-2)", fontSize: 12, padding: "0 12px" }} />
            <Button variant="outline" size="md" style={{ fontWeight: 500 }} onClick={() => toast("Papka saýlamak 2-nji ädimde işjeňleşer", "warn")}>Üýtget</Button>
          </Row>
          <Row title="Maksat umumy wagt" sub="Paneldäki ösüş görkezijisi üçin">
            <Stepper width={70} value={st.goal} suffix=" sag" decLabel="Maksady azalt" incLabel="Maksady köpelt" onDec={() => set("goal", Math.max(1, st.goal - 1))} onInc={() => set("goal", Math.min(50, st.goal + 1))} />
            <span className="sub">Piper üçin azyndan 1–2 sag maslahat berilýär</span>
          </Row>
        </Group>

        <Group label="Ýazgy">
          <Row title="Ýazgy formaty" sub="16 bit · mono WAV">
            <Segmented mono label="Ýazgy formaty" value={st.fmt} onChange={(v) => set("fmt", v)} options={[{ value: "WAV · 44,1 kHz", label: "WAV · 44,1 kHz" }, { value: "WAV · 22,05 kHz", label: "WAV · 22,05 kHz" }]} />
          </Row>
          <Row title="Klip uzynlygynyň çäkleri" sub="Çäkden daşdaky kliplar duýduryş alýar">
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--muted)" }}>Iň az
              <input className="input mono" type="number" min={0} max={10} step={0.5} value={st.minS} onChange={(e) => set("minS", parseFloat(e.target.value) || 0)} style={{ width: 72 }} /></label>
            <span style={{ color: "var(--muted-3)" }}>—</span>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--muted)" }}>Iň köp
              <input className="input mono" type="number" min={5} max={30} step={0.5} value={st.maxS} onChange={(e) => set("maxS", parseFloat(e.target.value) || 0)} style={{ width: 72 }} /></label>
            <span className="sub">sek</span>
          </Row>
        </Group>

        <Group label="Dil we faýl atlary">
          <Row title="Dil kody" sub="metadata we eksport faýllarynda ulanylýar">
            <input className="input mono" aria-label="Dil kody" value="tk" readOnly style={{ width: 72 }} />
            <span style={{ fontSize: 13, color: "var(--text-4)" }}>Türkmen dili (latyn elipbiýi)</span>
          </Row>
          <Row top title="Faýl adlandyrma şablony" sub="{nomer:06}, {bap}, {sene} ulanyp bilersiňiz">
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
              <input className="input mono" aria-label="Faýl adlandyrma şablony" value={st.tpl} onChange={(e) => set("tpl", e.target.value)} style={{ width: "100%" }} />
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--muted)" }}>Mysal:<span className="mono" style={{ color: "var(--good-soft)" }}>{preview}</span></span>
            </div>
          </Row>
        </Group>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 12, paddingTop: 4 }}>
          {dirty ? <span style={{ marginRight: "auto", display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--warn)" }}><span className="dot" style={{ width: 7, height: 7, background: "var(--warn)" }} />Ýatda saklanmadyk üýtgeşmeler bar</span> : null}
          <Button variant="outline" style={{ height: 42, padding: "0 16px", fontWeight: 500 }} onClick={() => setSt(base)}>Ýatyr</Button>
          <Button variant="primary" style={{ height: 42, padding: "0 18px" }} onClick={() => { setBase(st); patch({ goal_hours: st.goal, sample_rate: st.fmt.includes("22,05") ? 22050 : 44100, min_clip_s: st.minS, max_clip_s: st.maxS, name_template: st.tpl }); toast("Sazlamalar ýatda saklandy", "good"); }}>Ýatda sakla</Button>
        </div>
      </main>
    </Shell>
  );
}
