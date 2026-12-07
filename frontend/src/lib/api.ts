export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function req<T>(method: string, url: string, body?: unknown, raw?: BodyInit, headers?: Record<string, string>): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: raw ? headers : body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  if (!r.ok) {
    let msg = r.statusText;
    try { msg = (await r.json()).detail ?? msg; } catch { /* */ }
    throw new ApiError(r.status, msg);
  }
  return r.json() as Promise<T>;
}

export const api = {
  get: <T>(url: string) => req<T>("GET", url),
  post: <T>(url: string, body?: unknown) => req<T>("POST", url, body ?? {}),
  put: <T>(url: string, body: unknown) => req<T>("PUT", url, body),
  patch: <T>(url: string, body: unknown) => req<T>("PATCH", url, body),
  del: <T>(url: string) => req<T>("DELETE", url),
  postBytes: <T>(url: string, data: ArrayBuffer) => req<T>("POST", url, undefined, data, { "Content-Type": "application/octet-stream" }),
};

export interface LongMarker { id: number; t: number; kind: "m" | "again"; label: string }
export interface LongChapter {
  id: number; idx: number; name: string; title: string; status: "todo" | "recording" | "recorded" | "aligned";
  duration: number; page_from: number; page_to: number; paragraphs: number; words: number; markers: number; low: number;
  sample_rate: number; channels: number; bit_depth: string; origin?: string;
  align: { state: "idle" | "queued" | "running" | "done" | "error" | "cancelled"; progress: number; step: number; detail: string; error: string };
}
export interface LongDetail extends LongChapter {
  paragraphs_list: string[]; paragraph_pages: number[]; marker_list: LongMarker[]; para_marks: { p: number; t: number }[]; text: string;
}

export interface AppSettings {
  goal_hours: number;
  sample_rate: number;
  min_clip_s: number;
  max_clip_s: number;
  language: string;
  name_template: string;
  align_conf_threshold: number;
  abbreviations: string[];
  silence_threshold_db: number;
  silence_hold_s: number;
  auto_stop: boolean;
  device_id: string;
  bit_depth: "16" | "24" | "32f";
  channels: number;
  input_gain_db: number;
  monitor: boolean;
  monitor_vol: number;
  noise_floor_db: number | null;
  noise_floor_at: string | null;
  noise_floor_note: string;
  filter_min_words: number;
  filter_max_words: number;
  filter_no_numbers: boolean;
  filter_dedup: boolean;
  sentence_mode: "random" | "seq";
  last_mode: "sozlem" | "uzyn";
}

export type AlignWord = [string, number | null, number | null, number | null, string, number | null];
export interface AlignSegment {
  id: number; n: number; start: number; end: number; duration: number; text: string; heard: string; confidence: number;
  flagged: boolean; flag_reason: string; accepted: boolean; clip_id: number | null; words: AlignWord[];
}
export interface AlignPayload {
  recording: LongChapter; segments: AlignSegment[]; threshold: number;
  summary: { count: number; low: number; accepted: number; added: number };
}

export interface PanelStats {
  total: number; total_seconds: number; goal_hours: number; goal_pct: number; remaining_seconds: number; eta_days: number | null;
  counts: Record<"ok" | "warn" | "bad" | "none", number>; avg: number; median: number;
  sources: { sentences: number; long: number }; today: { clips: number; seconds: number };
  hist: number[]; in_range: number; short: number; long_count: number; min_s: number; max_s: number;
  days: { label: string; minutes: number; date: string }[]; week_minutes: number; best_day: { label: string; minutes: number; date: string } | null; avg_day_minutes: number;
  review: { id: number; text: string; reason: string; duration: number; status: string }[];
  last_at: string | null; noise_floor_db: number | null; last_mode: "sozlem" | "uzyn";
}
