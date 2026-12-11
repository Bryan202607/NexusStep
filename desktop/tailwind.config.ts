import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "var(--ns-bg)", s1: "var(--ns-s1)", s2: "var(--ns-s2)", line: "var(--ns-line)", fg: "var(--ns-fg)", mute: "var(--ns-mute)",
        accent: "var(--ns-accent)", accent2: "var(--ns-accent2)", ok: "var(--ns-ok)", bad: "var(--ns-bad)", warn: "var(--ns-warn)",
      },
      fontFamily: { sans: ["Inter", "Segoe UI", "system-ui", "sans-serif"], mono: ["JetBrains Mono", "Consolas", "monospace"] },
      borderRadius: { ctl: "6px", panel: "10px" },
    },
  },
  plugins: [],
} satisfies Config;
