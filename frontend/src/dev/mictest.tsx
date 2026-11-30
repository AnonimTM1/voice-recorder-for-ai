import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { engine } from "../audio/engine";
import { encodeWav, rmsDb } from "../audio/wav";

/**
 * Diňe ösüş wagtynda (#/__mictest): sahte mikrofon bilen motory barlaýar.
 * Chrome: --use-fake-device-for-media-stream --use-fake-ui-for-media-stream
 * Netije backend-e ýazylýar (WAV -> trash/recovered_*.wav, hasabat -> noise_floor_note).
 */
let started = false;
export function MicTest() {
  const [log, setLog] = useState<string[]>([]);
  useEffect(() => {
    if (started) return; // StrictMode çift effect-den gorag
    started = true;
    (async () => {
      const report: Record<string, unknown>[] = [];
      for (const [rate, bits, ch] of [[44100, "16", 1], [48000, "16", 1], [48000, "24", 2]] as const) {
        try {
          await api.post("/api/project/ensure-default");
          await engine.open({ sampleRate: rate, channels: ch, gainDb: 0 });
          engine.startCapture();
          await new Promise((r) => setTimeout(r, 2000));
          const cap = engine.stopCapture();
          const wav = encodeWav(cap.channels, cap.sampleRate, bits);
          const saved = await api.postBytes<{ file: string; bytes: number }>("/api/recordings/recover", wav);
          report.push({ rate, bits, ch, ctxRate: cap.sampleRate, ctxState: engine.ctx?.state, frames: cap.channels[0].length, nch: cap.channels.length, rmsDb: rmsDb(cap.channels), trackSettings: engine.trackSettings, saved });
          setLog((l) => [...l, `ok ${rate}/${bits}/${ch}`]);
          engine.close();
        } catch (e) {
          report.push({ rate, bits, ch, error: String(e) });
          setLog((l) => [...l, `FAIL ${rate}: ${e}`]);
        }
      }
      await api.post("/api/mic/noise-floor", { db: -99, note: JSON.stringify(report) });
      setLog((l) => [...l, "DONE"]);
    })();
  }, []);
  return <pre id="out" style={{ padding: 20, color: "#ddd" }}>{log.join("\n")}</pre>;
}
