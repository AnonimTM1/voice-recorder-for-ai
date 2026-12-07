import { create } from "zustand";

export type Route = "panel" | "sozlem" | "uzyn" | "kitap" | "toplum" | "denles" | "mikrofon" | "sazlama";
export const ROUTES: Route[] = ["panel", "sozlem", "uzyn", "kitap", "toplum", "denles", "mikrofon", "sazlama"];

export const TITLES: Record<Route, string> = {
  panel: "Panel",
  sozlem: "Sözlem ýazgysy",
  uzyn: "Uzyn okamak",
  kitap: "Sesli kitap",
  toplum: "Maglumat toplumy",
  denles: "Deňleşdirme",
  mikrofon: "Mikrofon",
  sazlama: "Sazlamalar",
};

/** Hash: #/sozlem?durum=review&hil=erbet — dizaýn ýagdaýlaryny göz öňüne getirmek üçin. */
function parseHash(): { route: Route; variant: Record<string, string> } {
  const h = window.location.hash.replace(/^#\/?/, "");
  const [path, q] = h.split("?");
  const route = (ROUTES as string[]).includes(path) ? (path as Route) : "panel";
  const variant: Record<string, string> = {};
  new URLSearchParams(q ?? "").forEach((v, k) => (variant[k] = v));
  return { route, variant };
}

export interface Toast {
  id: number;
  kind: "good" | "warn" | "bad" | "info";
  text: string;
}

interface UI {
  route: Route;
  variant: Record<string, string>;
  go: (r: Route, variant?: Record<string, string>) => void;
  setVariant: (k: string, v: string | null) => void;
  toasts: Toast[];
  toast: (text: string, kind?: Toast["kind"]) => void;
  dismiss: (id: number) => void;
  modal: null | { title: string; body: React.ReactNode; actions?: React.ReactNode };
  openModal: (m: UI["modal"]) => void;
  closeModal: () => void;
  helpOpen: boolean;
  setHelp: (v: boolean) => void;
}

const init = parseHash();
let tid = 1;

function writeHash(route: Route, variant: Record<string, string>) {
  const q = new URLSearchParams(variant).toString();
  window.location.hash = `/${route}${q ? "?" + q : ""}`;
}

export const useUI = create<UI>((set, get) => ({
  route: init.route,
  variant: init.variant,
  go: (route, variant = {}) => {
    writeHash(route, variant);
    set({ route, variant });
  },
  setVariant: (k, v) => {
    const variant = { ...get().variant };
    if (v === null) delete variant[k];
    else variant[k] = v;
    writeHash(get().route, variant);
    set({ variant });
  },
  toasts: [],
  toast: (text, kind = "info") => {
    const id = tid++;
    set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }));
    setTimeout(() => get().dismiss(id), 4500);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  modal: null,
  openModal: (modal) => set({ modal }),
  closeModal: () => set({ modal: null }),
  helpOpen: false,
  setHelp: (helpOpen) => set({ helpOpen }),
}));

window.addEventListener("hashchange", () => {
  const p = parseHash();
  useUI.setState({ route: p.route, variant: p.variant });
});
