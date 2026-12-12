import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "rgb(var(--ns-bg-rgb) / <alpha-value>)",
        s1: "rgb(var(--ns-s1-rgb) / <alpha-value>)",
        s2: "rgb(var(--ns-s2-rgb) / <alpha-value>)",
        line: "rgb(var(--ns-line-rgb) / <alpha-value>)",
        fg: "rgb(var(--ns-fg-rgb) / <alpha-value>)",
        mute: "rgb(var(--ns-mute-rgb) / <alpha-value>)",
        accent: "rgb(var(--ns-accent-rgb) / <alpha-value>)",
        accent2: "rgb(var(--ns-accent2-rgb) / <alpha-value>)",
        accent3: "rgb(var(--ns-accent3-rgb) / <alpha-value>)",
        ok: "rgb(var(--ns-ok-rgb) / <alpha-value>)",
        bad: "rgb(var(--ns-bad-rgb) / <alpha-value>)",
        warn: "rgb(var(--ns-warn-rgb) / <alpha-value>)",
      },
      fontFamily: { sans: ["Inter", "Segoe UI", "system-ui", "sans-serif"], mono: ["JetBrains Mono", "Consolas", "monospace"] },
      borderRadius: { ctl: "12px", panel: "20px" },
    },
  },
  plugins: [],
} satisfies Config;
