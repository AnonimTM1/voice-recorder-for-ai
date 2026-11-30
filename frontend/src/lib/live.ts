import { create } from "zustand";
import { api } from "./api";

export interface ProjectInfo { path: string; name: string; language: string }

/** Taslama maglumaty + WebSocket (/ws): backend-den gelýän janly wakalar. */
export const useProject = create<{ project: ProjectInfo | null; connected: boolean }>(() => ({ project: null, connected: false }));

type Handler = (data: any) => void;
const handlers = new Map<string, Set<Handler>>();

export function onEvent(event: string, h: Handler) {
  if (!handlers.has(event)) handlers.set(event, new Set());
  handlers.get(event)!.add(h);
  return () => { handlers.get(event)?.delete(h); };
}

let started = false;
export function startLive() {
  if (started) return;
  started = true;
  void api.get<{ project: ProjectInfo | null }>("/api/project").then((r) => useProject.setState({ project: r.project })).catch(() => {});
  const connect = () => {
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    ws.onopen = () => useProject.setState({ connected: true });
    ws.onclose = () => { useProject.setState({ connected: false }); setTimeout(connect, 1500); };
    ws.onmessage = (m) => {
      try {
        const { event, data } = JSON.parse(m.data);
        if (event === "project.changed") useProject.setState({ project: data });
        if (event === "hello" && data.project) useProject.setState({ project: data.project });
        handlers.get(event)?.forEach((h) => h(data));
      } catch { /* */ }
    };
  };
  connect();
}
