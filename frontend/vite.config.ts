import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

declare const process: { env: Record<string, string | undefined> };

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const backendPort = /^backend-(\d+)$/.exec(mode)?.[1];
  const modeTarget = backendPort ? `http://127.0.0.1:${backendPort}` : undefined;
  return {
    plugins: [react()],
    server: {
      host: "127.0.0.1",
      port: 5173,
      proxy: { "/api": modeTarget || process.env.VITE_API_TARGET || env.VITE_API_TARGET || "http://127.0.0.1:8000" },
    },
  };
});
