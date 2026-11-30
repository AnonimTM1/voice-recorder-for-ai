export const comma = (n: number, d = 1) => n.toFixed(d).replace(".", ",");
export const neg = (s: string) => s.replace("-", "−");
export const fmtN = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
export const db = (n: number, d = 1) => neg(comma(n, d));
export const rnd = (i: number, seed = 12.9898, off = 78.233) => {
  const x = Math.sin(i * seed + off) * 43758.5453;
  return x - Math.floor(x);
};
export const fmtT = (s: number) => {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return String(m).padStart(2, "0") + ":" + r.toFixed(1).padStart(4, "0").replace(".", ",");
};
export const levelColor = (d: number, idle = false) => {
  if (d > -1.5) return "var(--rec)";
  if (d > -6) return "var(--warn)";
  if (d >= -18) return "var(--good)";
  if (!idle && d < -24) return "var(--warn)";
  return "var(--muted-2)";
};

/** 44100 -> "44,1", 22050 -> "22,05", 48000 -> "48" */
export const khz = (hz: number) => String(hz / 1000).replace(".", ",");
