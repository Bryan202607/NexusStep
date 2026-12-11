import React from "react";
import { createRoot } from "react-dom/client";
import "./design/tokens.css";
import "./i18n/index.ts";
import { App } from "./app/App.tsx";
import { configure, connectEvents } from "./lib/client.ts";

// L'application de bureau (Tauri) injecte l'adresse et le jeton du backend au lancement ; rien n'est stocké dans le frontend.
declare global { interface Window { __NEXUSSTEP__?: { base: string; token: string } } }
const boot = window.__NEXUSSTEP__;
if (boot) { configure(boot); connectEvents(); }

createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
