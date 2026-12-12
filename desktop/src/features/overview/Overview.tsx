import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Activity, ArrowRight, Bot, Camera, Check, FlaskConical, Footprints, Play, Scale, Server, ShieldAlert, ShieldCheck, Sparkles, Users, X } from "lucide-react";
import { getCalibration, getHistory, getNetwork, getProfiles, type MachineState, type ProfileRow } from "../../lib/client.ts";
import { useApp } from "../../lib/store.ts";
import { describeAccess } from "../access/state.ts";
import type { HistoryRow } from "../history/filter.ts";
import { isGranted } from "../history/filter.ts";
import type { Session } from "../auth/Login.tsx";
import type { PageId } from "../../app/Shell.tsx";
import { Avatar, Chip, Dot, Ring } from "../../design/ui.tsx";
import { barHeights, clock, compareDays, greetingKey, recent } from "./stats.ts";

type Cal = Awaited<ReturnType<typeof getCalibration>>;
type Net = Awaited<ReturnType<typeof getNetwork>>;

function Tile({ icon, label, value, hint, tint }: { icon: ReactNode; label: string; value: number | string; hint: string; tint: string }) {
  return (
    <div className="ns-card flex items-center gap-4 p-5">
      <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white" style={{ backgroundImage: tint }}>{icon}</span>
      <div className="min-w-0">
        <p className="truncate text-sm text-mute">{label}</p>
        <p className="text-3xl font-bold leading-tight tabular-nums">{value}</p>
        <p className="truncate text-xs text-mute">{hint}</p>
      </div>
    </div>
  );
}

/** Figure de marche stylisée, purement décorative. */
function GaitArt() {
  return (
    <svg aria-hidden viewBox="0 0 220 180" className="pointer-events-none absolute -bottom-2 end-4 hidden h-44 opacity-90 lg:block">
      <defs><linearGradient id="gaitg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#ff4f79" /><stop offset="100%" stopColor="#ff8a4c" /></linearGradient></defs>
      <g stroke="url(#gaitg)" strokeWidth="5" strokeLinecap="round" fill="none" style={{ filter: "drop-shadow(0 0 10px rgba(255,90,120,.5))" }}>
        <path d="M110 40 L110 90" /><path d="M110 55 L84 78 L70 100" /><path d="M110 55 L136 74 L150 92" />
        <path d="M110 90 L92 130 L66 166" /><path d="M110 90 L132 128 L162 150" />
      </g>
      <g fill="#fff"><circle cx="110" cy="26" r="13" fillOpacity=".95" />
        {[[110, 55], [84, 78], [136, 74], [110, 90], [92, 130], [132, 128], [66, 166], [162, 150]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="4.5" fill="#a78bfa" />)}</g>
      <ellipse cx="110" cy="172" rx="70" ry="5" fill="#ff5a78" fillOpacity=".18" />
    </svg>
  );
}

function HourBars({ total, granted }: { total: number[]; granted: number[] }) {
  const h = barHeights(total);
  const now = new Date().getHours();
  return (
    <svg viewBox="0 0 480 150" className="h-44 w-full" role="img" aria-label={`${total.reduce((a, b) => a + b, 0)}`}>
      {[0, 6, 12, 18, 24].map((x) => <text key={x} x={x === 24 ? 474 : 10 + x * 19.2} y="146" textAnchor={x === 24 ? "end" : "start"} className="fill-mute" fontSize="10">{String(x).padStart(2, "0")}:00</text>)}
      {total.map((n, i) => {
        const bh = Math.max(n > 0 ? 8 : 3, h[i] * 112);
        const gh = n > 0 ? (granted[i] / n) * bh : 0;
        const x = 10 + i * 19.2;
        return (
          <g key={i}>
            <rect x={x} y={124 - bh} width="12" height={bh} rx="5" fill={n > 0 ? "var(--ns-bad)" : "var(--ns-s2)"} fillOpacity={n > 0 ? 0.55 : 1} />
            {gh > 0 && <rect x={x} y={124 - gh} width="12" height={gh} rx="5" fill="url(#barg)" />}
            {i === now && <circle cx={x + 6} cy="136" r="2.5" fill="var(--ns-accent)" className="ns-pulse" />}
          </g>
        );
      })}
      <defs><linearGradient id="barg" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stopColor="#ff4f79" /><stop offset="100%" stopColor="#ff8a4c" /></linearGradient></defs>
    </svg>
  );
}

/** Accueil : bilan du jour en un coup d'œil, activité, derniers passages, état du système, accès rapide à l'assistant. */
export function Overview({ session, onNavigate }: { session: Session; onNavigate: (p: PageId) => void }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [cal, setCal] = useState<Cal | null>(null);
  const [net, setNet] = useState<Net | null>(null);
  const [restricted, setRestricted] = useState(false);
  const decision = useApp((s) => s.decision);
  const connected = useApp((s) => s.connected);

  useEffect(() => {
    let alive = true;
    const load = () => {
      getHistory(500).then((r) => { if (alive) { setRows(r); setRestricted(false); } }).catch(() => { if (alive) setRestricted(true); });
      getProfiles().then((r) => { if (alive) setProfiles(r); }).catch(() => undefined);
      getCalibration().then((r) => { if (alive) setCal(r); }).catch(() => undefined);
      getNetwork().then((r) => { if (alive) setNet(r); }).catch(() => undefined);
    };
    load();
    const id = setInterval(load, 15000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const now = new Date();
  const { today, delta } = useMemo(() => compareDays(rows, new Date()), [rows]);
  const last = useMemo(() => recent(rows, 6), [rows]);
  const active = profiles.filter((p) => p.active);
  const calibrated = cal ? cal.cameras.filter((c) => c.calibrated).length : 0;
  const acc = describeAccess(decision.state);
  const deltaText = delta === 0 ? t("overview.same") : t("overview.vsYesterday", { n: `${delta > 0 ? "+" : ""}${delta}` });
  const pct = Math.round(today.ratio * 100);

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-12 gap-4 p-5">
      <section className="ns-card relative col-span-12 overflow-hidden p-7 lg:col-span-8" aria-label={t("nav.overview")}>
        <div aria-hidden className="absolute -end-16 -top-24 h-72 w-72 rounded-full opacity-40 blur-3xl" style={{ backgroundImage: "var(--ns-grad)" }} />
        <div className="relative max-w-[26rem]">
          <div className="mb-4 flex flex-wrap gap-2">
            <Chip tone={connected ? "ok" : "bad"}><Dot on={connected} pulse />{connected ? t("header.online") : t("header.offline")}</Chip>
            <Chip tone="info">{session.mode === "GROUPÉ" ? t("mode.group") : t("mode.individual")}</Chip>
            <Chip tone={acc.tone === "neutral" ? "neutral" : acc.tone}>{t(acc.labelKey)}</Chip>
          </div>
          <h1 className="text-4xl font-extrabold leading-tight">{t(`overview.greeting.${greetingKey(now.getHours())}`)},<br /><span className="ns-grad-text">{session.username}</span> 👋</h1>
          <p className="mt-2 text-mute">{t("overview.subtitle")}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button className="ns-btn ns-grad" onClick={() => onNavigate("live")}><Play size={16} aria-hidden />{t("overview.start")}</button>
            <button className="ns-btn ns-btn-ghost" onClick={() => onNavigate("live")}><FlaskConical size={16} aria-hidden />{t("overview.simulate")}</button>
          </div>
        </div>
        <GaitArt />
      </section>

      <section className="ns-card col-span-12 flex flex-col items-center justify-center gap-3 p-6 sm:col-span-6 lg:col-span-4" aria-label={t("overview.ringTitle")}>
        <h2 className="self-start text-sm font-semibold text-mute">{t("overview.ringTitle")}</h2>
        <Ring value={today.ratio} size={150} stroke={13} label={`${pct}%`}>
          <div><p className="text-4xl font-extrabold tabular-nums">{today.total === 0 ? "–" : `${pct}%`}</p><p className="text-xs text-mute">{today.total === 0 ? t("overview.ringEmpty") : t("overview.ringCaption", { granted: today.granted, total: today.total })}</p></div>
        </Ring>
        <div className="flex gap-4 text-sm"><span className="flex items-center gap-1.5"><Check size={14} className="text-ok" aria-hidden />{today.granted}</span><span className="flex items-center gap-1.5"><X size={14} className="text-bad" aria-hidden />{today.denied}</span></div>
      </section>

      <div className="col-span-12 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile icon={<Footprints size={22} />} label={t("overview.tile.passes")} value={today.total} hint={deltaText} tint="var(--ns-grad)" />
        <Tile icon={<ShieldCheck size={22} />} label={t("overview.tile.granted")} value={today.granted} hint={today.total ? `${pct}%` : "–"} tint="linear-gradient(135deg,#22c1a0,#3ddc97)" />
        <Tile icon={<ShieldAlert size={22} />} label={t("overview.tile.denied")} value={today.denied} hint={today.total ? `${100 - pct}%` : "–"} tint="linear-gradient(135deg,#ff5a5f,#ff8a4c)" />
        <Tile icon={<Users size={22} />} label={t("overview.tile.profiles")} value={active.length} hint={`${profiles.length} ${t("overview.profiles").toLowerCase()}`} tint="var(--ns-grad-violet)" />
      </div>

      <section className="ns-card col-span-12 p-6 lg:col-span-7">
        <div className="mb-2 flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold"><Activity size={18} className="text-accent" aria-hidden />{t("overview.activity")}</h2><Chip tone="ok"><Dot on pulse />{t("overview.live")}</Chip></div>
        {today.total === 0 && <p className="mb-1 text-sm text-mute">{t("overview.activityEmpty")}</p>}
        <HourBars total={today.hourly} granted={today.hourlyGranted} />
      </section>

      <section className="ns-card col-span-12 p-6 lg:col-span-5" aria-label={t("overview.system")}>
        <h2 className="mb-4 flex items-center gap-2 font-semibold"><Server size={18} className="text-accent2" aria-hidden />{t("overview.system")}</h2>
        <ul className="space-y-4 text-sm">
          <li className="flex items-center justify-between"><span className="flex items-center gap-2 text-mute"><Camera size={16} aria-hidden />{t("overview.camerasOk")}</span>
            {cal?.remote ? <span className="text-mute">{t("overview.remoteCalib")}</span> : <span className="font-semibold tabular-nums">{calibrated}/{cal?.cameras.length ?? 0}</span>}</li>
          {!cal?.remote && <li aria-hidden><div className="h-2 overflow-hidden rounded-full bg-s2"><div className="ns-grad h-full rounded-full" style={{ width: `${cal && cal.cameras.length ? (calibrated / cal.cameras.length) * 100 : 0}%` }} /></div></li>}
          <li className="flex items-center justify-between"><span className="flex items-center gap-2 text-mute"><Scale size={16} aria-hidden />{t("overview.balance")}</span>
            <Chip tone={cal?.balance ? "ok" : "warn"}>{cal?.balance ? t("overview.balanceOk") : t("overview.balanceMissing")}</Chip></li>
          {net && net.mode === "group" && (
            <li><p className="mb-2 text-mute">{t("overview.machines")}</p>
              <ul className="space-y-2">{net.machines.map((m: MachineState) => (
                <li key={m.role} className="flex items-center justify-between rounded-xl bg-s2 px-3 py-2"><span className="flex items-center gap-2"><Dot on={m.up} />{t(`overview.machine.${m.role}`)}</span>
                  <span className="text-xs text-mute">{m.up ? (m.role === "orchestrator" ? t("overview.thisMachine") : `${m.ms ?? "–"} ms`) : t("overview.offline")}</span></li>
              ))}</ul>
            </li>
          )}
        </ul>
      </section>

      <section className="ns-card col-span-12 p-6 lg:col-span-7">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{t("overview.recent")}</h2>
          {!restricted && <button className="flex items-center gap-1 text-sm text-accent hover:underline" onClick={() => onNavigate("history")}>{t("overview.seeAll")}<ArrowRight size={14} aria-hidden /></button>}</div>
        {restricted ? <p className="text-sm text-mute">{t("overview.restricted")}</p>
          : last.length === 0 ? <div className="grid place-items-center gap-2 py-8 text-center text-mute"><Footprints size={30} aria-hidden /><p className="max-w-xs text-sm">{t("overview.recentEmpty")}</p></div>
          : <ul className="space-y-2">{last.map((r) => {
              const who = r.profile ?? r.nearest ?? "";
              return (
                <li key={r.seq} className="flex items-center gap-3 rounded-2xl bg-s2 px-3 py-2.5">
                  <Avatar name={who || "?"} />
                  <div className="min-w-0 flex-1"><p className="truncate font-medium">{who || t("overview.unknown")}</p><p className="text-xs text-mute">{clock(r.ts)}{typeof r.rms === "number" ? ` · ${r.rms.toFixed(2)}` : ""}</p></div>
                  <Chip tone={isGranted(r) ? "ok" : "bad"}>{isGranted(r) ? <Check size={12} aria-hidden /> : <X size={12} aria-hidden />}{isGranted(r) ? t("history.green") : t("history.red")}</Chip>
                </li>
              );
            })}</ul>}
      </section>

      <div className="col-span-12 flex flex-col gap-4 lg:col-span-5">
        <section className="ns-card p-6" aria-label={t("overview.profiles")}>
          <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{t("overview.profiles")}</h2>
            {session.admin && <button className="flex items-center gap-1 text-sm text-accent hover:underline" onClick={() => onNavigate("profiles")}>{t("overview.seeAll")}<ArrowRight size={14} aria-hidden /></button>}</div>
          {profiles.length === 0 ? <p className="mb-3 text-sm text-mute">{t("overview.profilesEmpty")}</p>
            : <ul className="mb-4 flex flex-wrap gap-3">{profiles.slice(0, 8).map((p) => (
                <li key={p.user_id} className="flex w-16 flex-col items-center gap-1 text-center" title={p.user_id}><Avatar name={p.user_id} size={44} /><span className={`w-full truncate text-xs ${p.active ? "" : "text-mute line-through"}`}>{p.user_id}</span></li>
              ))}</ul>}
          {session.admin && <button className="ns-btn ns-grad-violet w-full" onClick={() => onNavigate("enrol")}><Users size={16} aria-hidden />{t("overview.enrolCta")}</button>}
        </section>
        <button className="ns-grad relative overflow-hidden rounded-[22px] p-5 text-start shadow-lg transition hover:brightness-110" onClick={() => onNavigate("help")}>
          <Sparkles aria-hidden className="absolute -end-2 -top-2 opacity-20" size={86} />
          <span className="flex items-center gap-3"><Bot size={30} aria-hidden /><span><span className="block text-lg font-bold">{t("overview.assistant.title")}</span><span className="block text-sm opacity-90">{t("overview.assistant.text")}</span></span></span>
          <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold">{t("overview.assistant.cta")}<ArrowRight size={14} aria-hidden /></span>
        </button>
      </div>
    </div>
  );
}
