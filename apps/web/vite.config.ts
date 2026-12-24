import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "credentialless",
    },
    proxy: {
      "/emulator": {
        target: "http://localhost:8080",
        rewrite: (path) => path.replace(/^\/emulator/, ""),
      },
      "/cores": {
        target: "http://localhost:8080",
      },
      "/build/core-candidates/": {
        target: "http://localhost:8080",
      },
    },
  },
});
