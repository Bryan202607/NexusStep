import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri charge l'interface depuis ce serveur en développement, puis depuis dist/ en production.
export default defineConfig({ plugins: [react()], clearScreen: false, server: { port: 1420, strictPort: true }, build: { target: "es2022" } });
