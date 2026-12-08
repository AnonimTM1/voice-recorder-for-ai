import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// @types/node gerekmez ýaly diňe gerek bolan bölegi yglan edilýär
declare const process: { env: Record<string, string | undefined> };

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // LAN erişimi isteğe bağlı: dev.ps1 -Lan (SES_LAN=1). Varsayılan: diňe şu kompýuter.
    host: process.env.SES_LAN === "1" ? true : "localhost",
    proxy: {
      "/api": "http://127.0.0.1:8000",
      "/audio": "http://127.0.0.1:8000",
      "/ws": { target: "ws://127.0.0.1:8000", ws: true },
    },
  },
});
