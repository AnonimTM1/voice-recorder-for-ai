import { useEffect } from "react";
import { useUI } from "./store";
import { useMic } from "./audio/mic";
import { startLive, useProject } from "./lib/live";
import { useClips } from "./lib/clipsStore";
import { DevBar } from "./components/Shell";
import { ModalHost, ToastHost, Kbd } from "./components/ui";
import { Panel } from "./screens/Panel";
import { SozlemYazgysy } from "./screens/SozlemYazgysy";
import { UzynOkamak } from "./screens/UzynOkamak";
import { VeriSeti } from "./screens/VeriSeti";
import { Denlesdirme } from "./screens/Denlesdirme";
import { Mikrofon } from "./screens/Mikrofon";
import { Sazlamalar } from "./screens/Sazlamalar";
import { MicTest } from "./dev/mictest";

const SHORTCUTS: [string, string][] = [
  ["Space", "Гќazgyny baЕџla / sakla (SГ¶zlem), arakesme (Uzyn okamak)"],
  ["Enter", "Kabul et / bГ¶lГјmi tamamla"],
  ["R", "TГ¤zeden ГЅaz / soЕ€ky sГ¶zlemi tГ¤zeden oka"],
  ["в†’", "Indiki sГ¶zlem / geГ§"],
  ["P", "DiЕ€le"],
  ["E", "Teksti ГјГЅtget"],
  ["M", "Marker goЕџ (Uzyn okamak)"],
  ["J / S / Del", "BirleЕџdir / bГ¶l / poz (DeЕ€leЕџdirme)"],
  ["?", "Gysga ГЅollar sanawy"],
];

export default function App() {
  const route = useUI((s) => s.route);
  const openModal = useUI((s) => s.openModal);
  useEffect(() => { startLive(); }, []);
  const hasProject = useProject((p) => !!p.project);
  useEffect(() => { if (hasProject) void useClips.getState().fetch(); }, [hasProject]);
  useEffect(() => { if (!window.location.hash.startsWith("#/__mictest")) void useMic.getState().init(); }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "?") {
        openModal({
          title: "Gysga ГЅollar",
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

