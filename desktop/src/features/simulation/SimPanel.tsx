import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { UserCheck, UserX, Zap, Gauge, Timer, VideoOff, Ruler, Ban, Check, X, Repeat } from "lucide-react";
import { getSimulation, simPass, simSettings, type SimState } from "../../lib/client.ts";
import { groupScenarios, tally, latest, gapHint, SPEEDS, NOISE_MAX, type Expected } from "./model.ts";
import { Chip } from "../../design/ui.tsx";

const ICON: Record<string, ReactElement> = {
  alice: <UserCheck size={18} aria-hidden />, bruno: <UserCheck size={18} aria-hidden />, stranger: <UserX size={18} aria-hidden />,
  fast: <Zap size={18} aria-hidden />, slow: <Gauge size={18} aria-hidden />, short: <Timer size={18} aria-hidden />,
  cameras: <VideoOff size={18} aria-hidden />, calibration: <Ruler size={18} aria-hidden />, nobody: <Ban size={18} aria-hidden />,
};
const EXPECT_TONE: Record<Expected, "ok" | "bad" | "neutral"> = { granted: "ok", refused: "bad", none: "neutral" };

/** Banc d'essai : on choisit le prochain passage simulé, on règle bruit et vitesse, et chaque résultat est comparé à l'attendu. */
export function SimPanel() {
  const { t } = useTranslation();
  const [sim, setSim] = useState<SimState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noise, setNoise] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(() => {
    getSimulation().then((s) => { setSim(s); setError(null); }).catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 800);
    return () => { clearInterval(id); if (timer.current) clearTimeout(timer.current); };
  }, [refresh]);
  useEffect(() => { if (sim && sim.active && noise === null) setNoise(sim.noise_px); }, [sim, noise]);

  const fail = (e: Error) => setError(e.message);
  const pass = (id: string) => { simPass(id).then(refresh).catch(fail); };
  const setAuto = (auto: boolean) => { simSettings({ auto }).then(setSim).catch(fail); };
  const setSpeed = (speed: number) => { simSettings({ speed }).then(setSim).catch(fail); };
  const changeNoise = (v: number) => {
    setNoise(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { simSettings({ noise_px: v }).then(setSim).catch(fail); }, 250); // pas une requête par pixel de curseur
  };

  if (error && !sim) return <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">{t("sim.error", { msg: error })}</p>;
  if (!sim || !sim.active) return <p className="text-sm text-mute">{t("sim.busy")}</p>;

  const groups = groupScenarios(sim.scenarios);
  const score = tally(sim.history);
  const rows = latest(sim.history);
  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-2xl bg-accent2/10 px-3 py-2 text-xs text-accent2">{t("sim.banner")}</p>
      {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-sm text-bad">{t("sim.error", { msg: error })}</p>}

      <button type="button" role="switch" aria-checked={sim.auto} onClick={() => setAuto(!sim.auto)}
        className="flex items-center gap-3 rounded-2xl bg-s2 px-3 py-2.5 text-start">
        <Repeat size={16} className={sim.auto ? "text-accent" : "text-mute"} aria-hidden />
        <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{t("sim.auto")}</span><span className="block text-xs text-mute">{t("sim.autoHint")}</span></span>
        <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition ${sim.auto ? "bg-accent" : "bg-line"}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${sim.auto ? "start-[22px]" : "start-0.5"}`} />
        </span>
      </button>

      <section aria-label={t("sim.pick")} className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-mute">{t("sim.pick")}</h3>
        {groups.map((g) => (
          <div key={g.key}>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-mute">{t(`sim.group.${g.key}`)}</p>
            <div className="grid grid-cols-2 gap-2">
              {g.items.map((s) => (
                <button key={s.id} type="button" onClick={() => pass(s.id)}
                  className="flex flex-col items-start gap-1 rounded-2xl border border-line bg-s2 p-3 text-start transition hover:border-accent hover:bg-s2/70">
                  <span className="flex items-center gap-2 text-sm font-semibold text-accent2">{ICON[s.id] ?? <Ban size={18} aria-hidden />}<span className="text-fg">{t(`sim.scenario.${s.id}.title`, { defaultValue: s.id })}</span></span>
                  <span className="line-clamp-2 text-xs text-mute">{t(`sim.scenario.${s.id}.hint`, { defaultValue: "" })}</span>
                  <Chip tone={EXPECT_TONE[s.expected]}>{t(`sim.expect.${s.expected}`)}</Chip>
                </button>
              ))}
            </div>
          </div>
        ))}
        {(sim.busy || sim.queued > 0) && (
          <p role="status" className="text-sm text-accent3">{t("sim.busy")}{sim.queued > 0 ? ` · ${t("sim.queued", { n: sim.queued })}` : ""}</p>
        )}
      </section>

      <div className="grid gap-3 rounded-2xl bg-s2 p-3">
        <label className="block text-sm">
          <span className="flex items-baseline justify-between"><span className="font-semibold">{t("sim.noise")}</span><span className="tabular-nums text-mute">{t("sim.noiseValue", { v: (noise ?? sim.noise_px).toFixed(1) })}</span></span>
          <input type="range" min={0} max={NOISE_MAX} step={0.5} value={noise ?? sim.noise_px} onChange={(e) => changeNoise(Number(e.target.value))} className="mt-1 w-full accent-[var(--ns-accent)]" />
          <span className="text-xs text-mute">{t("sim.noiseHint")}</span>
        </label>
        <div role="group" aria-label={t("sim.speed")} className="flex items-center gap-2">
          <span className="me-auto text-sm font-semibold">{t("sim.speed")}</span>
          {SPEEDS.map((v) => (
            <button key={v} type="button" aria-pressed={sim.speed === v} onClick={() => setSpeed(v)}
              className={`rounded-xl px-3 py-1 text-sm font-semibold tabular-nums ${sim.speed === v ? "ns-grad-violet" : "bg-bg text-mute hover:text-fg"}`}>×{v}</button>
          ))}
        </div>
      </div>

      <section aria-label={t("sim.history")}>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-mute">{t("sim.history")}</h3>
          {score.total > 0 && <span className="text-xs tabular-nums text-mute">{t("sim.tally", { ok: score.ok, total: score.total })}{score.gaps > 0 ? ` · ${t("sim.gaps", { n: score.gaps })}` : ""}</span>}
        </div>
        {rows.length === 0 ? <p className="rounded-2xl bg-s2/60 p-3 text-sm text-mute">{t("sim.historyEmpty")}</p> : (
          <ul className="flex flex-col gap-2">
            {rows.map((e) => (
              <li key={e.n} className="rounded-2xl bg-s2 p-3 text-sm">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-semibold">{t(`sim.scenario.${e.scenario}.title`, { defaultValue: e.scenario })}</span>
                  <span className="text-xs tabular-nums text-mute">{e.at}</span>
                  <Chip tone={e.ok ? "ok" : "warn"}>{e.ok ? <Check size={12} aria-hidden /> : <X size={12} aria-hidden />}{e.ok ? t("sim.ok") : t("sim.gap")}</Chip>
                </div>
                <p className="mt-1 text-xs text-mute">
                  {t("sim.expected")} : {t(`sim.outcome.${e.expected}`)} · {t("sim.obtained")} : <b className="text-fg">{t(`sim.outcome.${e.outcome}`)}</b>
                  {e.nearest ? ` · ${e.nearest}` : ""}{e.rms !== null ? ` · rms ${e.rms.toFixed(2)}` : ""}
                </p>
                {gapHint(e) === "noise" && <p className="mt-1 text-xs text-warn">{t("sim.gapNoise", { v: e.noise_px.toFixed(1) })}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
