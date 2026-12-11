import { useTranslation } from "react-i18next";
import { Check, X, AlertTriangle, Clock, Loader2, VideoOff, Ruler, Pause } from "lucide-react";
import { describeAccess, type AccessState, type Tone } from "./state.ts";

const ICONS = { check: Check, x: X, alert: AlertTriangle, clock: Clock, loader: Loader2, "camera-off": VideoOff, ruler: Ruler, pause: Pause };
const TONE: Record<Tone, string> = {
  ok: "border-ok text-ok bg-ok/10", bad: "border-bad text-bad bg-bad/10", warn: "border-warn text-warn bg-warn/10",
  neutral: "border-line text-fg bg-s2", info: "border-accent text-accent bg-accent/10",
};

/** Le statut n'est jamais porté par la couleur seule : icône + libellé. role="status" : annoncé aux lecteurs d'écran. */
export function DecisionBanner({ state, reason, nearest }: { state: AccessState; reason?: string | null; nearest?: string | null }) {
  const { t } = useTranslation();
  const v = describeAccess(state);
  const Icon = ICONS[v.icon];
  return (
    <div role="status" aria-live="polite" className={`rounded-ctl border px-4 py-3 ${TONE[v.tone]}`}>
      <div className="flex items-center gap-3 text-lg font-bold">
        <Icon className={v.icon === "loader" ? "animate-spin" : ""} size={22} aria-hidden />
        <span>{t(v.labelKey)}</span>
      </div>
      {(reason || nearest) && (
        <div className="mt-1 text-sm text-mute">
          {nearest && <span>{t("access.nearest")} : <b className="text-fg">{nearest}</b></span>}
          {nearest && reason && " · "}
          {reason}
        </div>
      )}
    </div>
  );
}
