import { rnd } from "../lib/fmt";

/** Mock maglumat — 2-nji ädimden başlap hakyky API bilen çalşylýar. */
export const PANEL = {
  bins: [18, 170, 268, 270, 246, 204, 160, 120, 86, 62, 44, 32, 22, 13, 5, 12],
  labels: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15+"],
  days: [["Si", 14], ["Ça", 0], ["Pe", 19], ["An", 9], ["Şe", 26], ["Ýe", 22], ["Du", 12]] as [string, number][],
  review: [
    { id: 1730, text: "Ejem her anna güni tamdyrda çörek bişirýär, onuň ysy bütin köçä ýaýraýar.", reason: "Ses derejesi pes · −27 dB", dur: "4,1" },
    { id: 1688, text: "Ilkinji gezek görende ol tükeniksiz we jansyz ýaly bolup görünýär.", reason: "Başdaky ümsümlik gysga · 0,05 sek", dur: "3,7" },
    { id: 1652, text: "Bu žurnalyň täze sanynda gadymy Merwiň taryhy barada gyzykly makala çap edildi.", reason: "Fon sesi ýokary · −41 dB", dur: "6,2" },
  ],
};

export type ClipRow = { id: number; text: string; dur: string; db: number; st: "ok" | "warn" | "bad" | "none"; isNew?: boolean; editing?: boolean };
export const CLIPS: ClipRow[] = [
  { id: 1732, text: "Daň atanda çopan sürüsini Köpetdagyň eteklerine sürdi, ýöne howa garaşylandan has sowuk we şemally boldy.", dur: "6,1", db: -19, st: "ok", isNew: true },
  { id: 1731, text: "Mekdebiň öňündäki baglar güýzüň gelmegi bilen sary we gyzyl öwüşginlere büründi.", dur: "5,8", db: -18, st: "ok" },
  { id: 1730, text: "Ejem her anna güni tamdyrda çörek bişirýär, onuň ysy bütin köçä ýaýraýar.", dur: "4,1", db: -27, st: "warn" },
  { id: 1729, text: "Gyşda dag ýollary gar bilen örtülýär we ulaglar haýal hereket edýär.", dur: "7,3", db: -17, st: "ok" },
  { id: 1728, text: "Bu žurnalyň täze sanynda gadymy Merwiň taryhy barada gyzykly makala çap edildi.", dur: "6,2", db: -16, st: "ok" },
  { id: 1727, text: "Çagalar howluda top oýnap, gün ýaşýança öýe girmediler.", dur: "3,9", db: -21, st: "ok" },
  { id: 1726, text: "Ýaşulular çaýhanada oturyp, köne wakalary ýatlaýardylar.", dur: "4,4", db: -5, st: "bad" },
  { id: 1725, text: "Bazarda gawun, garpyz we üzüm bol bolupdyr.", dur: "3,2", db: -20, st: "ok" },
  { id: 1724, text: "Kitaphananyň täze binasy şäheriň merkezinde ýerleşýär.", dur: "4,0", db: -18, st: "ok" },
];

export const SENTENCES = [
  "Daň atanda çopan sürüsini Köpetdagyň eteklerine sürdi, ýöne howa garaşylandan has sowuk we şemally boldy.",
  "Bu žurnalyň täze sanynda gadymy Merwiň taryhy barada gyzykly makala çap edildi.",
  "Mekdebiň öňündäki baglar güýzüň gelmegi bilen sary we gyzyl öwüşginlere büründi.",
  "Ejem her anna güni tamdyrda çörek bişirýär, onuň ysy bütin köçä ýaýraýar.",
];

export const CHAPTERS = [
  { name: "I bap · Amyderýa", st: "Deňleşdirildi", stC: "var(--good-soft)", dur: "18:42", kind: "done" },
  { name: "II bap · Köpetdag", st: "Ýazyldy · deňleşdirmä garaşýar", stC: "var(--text-3)", dur: "21:05", kind: "rec" },
  { name: "III bap · Garagum", st: "Ýazylýar", stC: "var(--rec-soft)", dur: "08:14", kind: "now" },
  { name: "IV bap · Merw", st: "Ýazylmadyk", stC: "var(--muted)", dur: "—", kind: "todo" },
  { name: "V bap · Nusaý", st: "Ýazylmadyk", stC: "var(--muted)", dur: "—", kind: "todo" },
  { name: "VI bap · Hazar kenary", st: "Ýazylmadyk", stC: "var(--muted)", dur: "—", kind: "todo" },
  { name: "VII bap · Daşoguz", st: "Ýazylmadyk", stC: "var(--muted)", dur: "—", kind: "todo" },
];

export const wavBars = (n: number, seed: number, color: (i: number, edge: boolean) => string, maxH: number, edgeN = 2) =>
  Array.from({ length: n }, (_, i) => {
    const edge = i < edgeN || i > n - edgeN - 1;
    const a = edge ? 0.1 : 0.35 + 0.65 * rnd(seed * 31 + i, 12.9898, 4.1);
    return { h: Math.max(2, Math.round(a * maxH)), c: color(i, edge) };
  });
