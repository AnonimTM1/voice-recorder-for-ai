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
  postBytes: <T>(url: string, data: ArrayBuffer) => req<T>("POST", url, undefined, data, { "Content-Type": "application/octet-stream" }),
};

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
}
