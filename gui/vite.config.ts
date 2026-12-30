import { defineConfig } from "vite";

export default defineConfig({
  clearScreen: false,
  // Tauri expects this port, see devUrl in tauri.conf.json.
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
});
