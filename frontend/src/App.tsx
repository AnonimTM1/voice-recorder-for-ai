import { useEffect } from "react";
import { useUI } from "./store";
import { useMic, useSettings } from "./audio/mic";
import { startLive, useProject } from "./lib/live";
import { useClips } from "./lib/clipsStore";
import { useLong } from "./lib/longStore";
import { DevBar } from "./components/Shell";
import { ModalHost, ToastHost, Kbd } from "./components/ui";
import { Panel } from "./screens/Panel";
import { SozlemYazgysy } from "./screens/SozlemYazgysy";
import { UzynOkamak } from "./screens/UzynOkamak";
import { SesliKitap } from "./screens/SesliKitap";
import { VeriSeti } from "./screens/VeriSeti";
import { Denlesdirme } from "./screens/Denlesdirme";
import { Mikrofon } from "./screens/Mikrofon";
import { Sazlamalar } from "./screens/Sazlamalar";
import { MicTest } from "./dev/mictest";

const SHORTCUTS: [string, string][] = [
  ["Space", "Ýazgyny başla / sakla (Sözlem ýazgysy) · arakesme / dowam (Uzyn okamak)"],
  ["Enter", "Kabul et (Sözlem) · bölümi tamamla (Uzyn okamak)"],
  ["R", "Täzeden ýaz (Sözlem) · soňky sözlemi täzeden okadym (Uzyn okamak)"],
  ["→", "Indiki sözlem / geç (Sözlem ýazgysy)"],
  ["P", "Diňle"],
  ["E", "Teksti üýtget (Sözlem ýazgysy, Uzyn okamak)"],
  ["↓ / ↑", "Indiki / öňki sözlem (Uzyn okamak)"],
  ["M", "Marker goş (Uzyn okamak)"],
  ["J / S / Del", "Birleşdir / böl / poz (Deňleşdirme)"],
  ["← / →", "Öňki / indiki segment (Deňleşdirme)"],
  ["?", "Gysga ýollar sanawy"],
];

export default function App() {
  const route = useUI((s) => s.route);
  const openModal = useUI((s) => s.openModal);
  useEffect(() => { startLive(); }, []);
  // Panel «Ýazga dowam et» soňky ulanylan režime barsyn
  const lastMode = useSettings((x) => x.s?.last_mode);
  useEffect(() => {
    if ((route === "sozlem" || route === "uzyn") && lastMode && lastMode !== route) useSettings.getState().patch({ last_mode: route });
  }, [route, lastMode]);
  const hasProject = useProject((p) => !!p.project);
  useEffect(() => { if (hasProject) { void useClips.getState().fetch(); void useLong.getState().fetch(); } }, [hasProject]);
  useEffect(() => { if (!window.location.hash.startsWith("#/__mictest")) void useMic.getState().init(); }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "?") {
        openModal({
          title: "Gysga ýollar",
          body: (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {SHORTCUTS.map(([k, l]) => (
                <div key={k} style={{ display: "flex", alignItems: "center", gap: 14 }}><span style={{ width: 110, flex: "none" }}><Kbd>{k}</Kbd></span><span style={{ fontSize: 13 }}>{l}</span></div>
              ))}
            </div>
          ),
        });
      }
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [openModal]);
  if (import.meta.env.DEV && window.location.hash.startsWith("#/__mictest")) return <MicTest />;
  return (
    <>
      {route === "panel" && <Panel />}
      {route === "sozlem" && <SozlemYazgysy />}
      {route === "uzyn" && <UzynOkamak />}
      {route === "kitap" && <SesliKitap />}
      {route === "toplum" && <VeriSeti />}
      {route === "denles" && <Denlesdirme />}
      {route === "mikrofon" && <Mikrofon />}
      {route === "sazlama" && <Sazlamalar />}
      <DevBar />
      <ModalHost />
      <ToastHost />
    </>
  );
}

