import { useId, type ReactNode } from "react";
import { avatarIndex, initials, ringArc } from "../features/overview/stats.ts";

/** Petits éléments visuels partagés : anneau de progression, avatar, pastille d'état. Aucun n'encode une information par la couleur seule. */

export function Ring({ value, size = 168, stroke = 14, children, label }: { value: number; size?: number; stroke?: number; children?: ReactNode; label?: string }) {
  const gid = useId().replace(/:/g, "");
  const r = (size - stroke) / 2;
  const { dash, gap } = ringArc(value, r);
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <defs><linearGradient id={gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#ff4f79" /><stop offset="100%" stopColor="#ff8a4c" /></linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--ns-s2)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#${gid})`} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${dash} ${gap}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ filter: "drop-shadow(0 0 8px rgba(255,90,120,.45))" }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

const AVATARS = [
  "linear-gradient(135deg,#ff4f79,#ff8a4c)", "linear-gradient(135deg,#7c6cff,#d36bff)", "linear-gradient(135deg,#22c1a0,#3ddc97)",
  "linear-gradient(135deg,#4f8cff,#7c6cff)", "linear-gradient(135deg,#ff8a4c,#ffc24d)", "linear-gradient(135deg,#d36bff,#ff4f79)",
];

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.38, backgroundImage: AVATARS[avatarIndex(name, AVATARS.length)] }}>
      {initials(name)}
    </span>
  );
}

const CHIP = { ok: "bg-ok/15 text-ok", bad: "bg-bad/15 text-bad", warn: "bg-warn/15 text-warn", info: "bg-accent2/15 text-accent2", neutral: "bg-s2 text-mute" } as const;
export function Chip({ tone = "neutral", children }: { tone?: keyof typeof CHIP; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${CHIP[tone]}`}>{children}</span>;
}

export function Dot({ on, pulse = false }: { on: boolean; pulse?: boolean }) {
  return <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${on ? "bg-ok" : "bg-bad"} ${on && pulse ? "ns-pulse" : ""}`} />;
}

/** Logo : empreinte de pas stylisée en dégradé. */
export function Logo({ size = 36 }: { size?: number }) {
  const gid = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="NexusStep">
      <defs><linearGradient id={gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#ff4f79" /><stop offset="100%" stopColor="#ff8a4c" /></linearGradient></defs>
      <rect width="48" height="48" rx="14" fill={`url(#${gid})`} />
      <path d="M17 12c3 0 5 2.6 5 6.4 0 4.3-2.3 7.6-5.2 7.6-2.3 0-3.8-2-3.8-5C13 17 14.4 12 17 12z" fill="#fff" />
      <path d="M31 22c2.6 0 4 4.3 4 7.8 0 3-1.5 5-3.8 5-2.9 0-5.2-3.3-5.2-7.6 0-3.8 2-5.2 5-5.2z" fill="#fff" fillOpacity=".78" />
    </svg>
  );
}
