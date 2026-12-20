import { useTranslation } from "react-i18next";
import { Check, X, AlertTriangle, Clock, Loader2, VideoOff, Ruler, Pause } from "lucide-react";
import { describeAccess, type AccessState, type Tone } from "./state.ts";

const ICONS = { check: Check, x: X, alert: AlertTriangle, clock: Clock, loader: Loader2, "camera-off": VideoOff, ruler: Ruler, pause: Pause };
const TONE: Record<Tone, { card: string; badge: string; label: string }> = {
  ok: { card: "ns-glow-ok bg-ok/10", badge: "bg-ok text-bg", label: "text-ok" },
  bad: { card: "ns-glow-bad bg-bad/10", badge: "bg-bad text-white", label: "text-bad" },
  warn: { card: "border-warn/50 bg-warn/10", badge: "bg-warn text-bg", label: "text-warn" },
  neutral: { card: "bg-s1", badge: "bg-s2 text-mute", label: "text-fg" },
  info: { card: "border-accent2/50 bg-accent2/10", badge: "bg-accent2 text-bg", label: "text-accent2" },
};

/** Le statut n'est jamais porté par la couleur seule : icône + libellé. role="status" : annoncé aux lecteurs d'écran. */
export function DecisionBanner({ state, reason, nearest }: { state: AccessState; reason?: string | null; nearest?: string | null }) {
  const { t } = useTranslation();
  const v = describeAccess(state);
  const Icon = ICONS[v.icon];
  const tone = TONE[v.tone];
  return (
    <div role="status" aria-live="polite" className={`ns-card flex items-center gap-4 p-5 transition-shadow ${tone.card}`}>
      <span aria-hidden className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl ${tone.badge}`}>
        <Icon className={v.icon === "loader" ? "animate-spin" : ""} size={28} />
      </span>
      <div className="min-w-0">
        <p className={`text-2xl font-extrabold leading-tight ${tone.label}`}>{t(v.labelKey)}</p>
        {(reason || nearest) && (
          <p className="mt-1 text-sm text-mute">
            {nearest && <span>{t("access.nearest")} : <b className="text-fg">{nearest}</b></span>}
            {nearest && reason && " · "}
            {reason}
          </p>
        )}
      </div>
    </div>
  );
}

/** Version compacte (panneau replié) : icône + couleur, et le libellé en texte caché et en infobulle (jamais la couleur seule). */
export function DecisionBadge({ state }: { state: AccessState }) {
  const { t } = useTranslation();
  const v = describeAccess(state);
  const Icon = ICONS[v.icon];
  const label = t(v.labelKey);
  return (
    <span role="status" aria-live="polite" title={label} className={`grid h-11 w-11 place-items-center rounded-2xl ${TONE[v.tone].badge}`}>
      <Icon className={v.icon === "loader" ? "animate-spin" : ""} size={22} aria-hidden /><span className="sr-only">{label}</span>
    </span>
  );
}
