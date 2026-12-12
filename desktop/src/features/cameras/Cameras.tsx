import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, Scale, Info as InfoIcon, Network } from "lucide-react";
import { getCalibration } from "../../lib/client.ts";
import { Chip } from "../../design/ui.tsx";

type Cal = Awaited<ReturnType<typeof getCalibration>>;

/** État de calibration (lecture seule) : une caméra n'est « calibrée » que si intrinsèques et pose existent. */
export function Cameras() {
  const { t } = useTranslation();
  const [cal, setCal] = useState<Cal | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { getCalibration().then(setCal).catch((e: Error) => setError(e.message)); }, []);
  return (
    <section className="mx-auto flex max-w-[1100px] flex-col gap-4 p-5">
      <h1 className="sr-only">{t("nav.cameras")}</h1>
      {error && <p role="alert" className="rounded-xl bg-bad/10 px-4 py-2 text-bad">{error}</p>}
      {cal && (
        <>
          {cal.remote && <div className="ns-card flex items-center gap-3 p-4 text-mute"><Network size={20} className="text-accent2" aria-hidden />{t("overview.remoteCalib")}</div>}
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {cal.cameras.map((c) => (
              <li key={c.id} className="ns-card flex flex-col gap-3 p-5">
                <span aria-hidden className={`grid h-12 w-12 place-items-center rounded-2xl text-white ${c.calibrated ? "" : "bg-s2 text-mute"}`} style={c.calibrated ? { backgroundImage: "var(--ns-grad)" } : undefined}><Camera size={22} /></span>
                <p className="text-lg font-bold">{c.id}</p>
                <Chip tone={c.calibrated ? "ok" : "warn"}>{c.calibrated ? t("cameras.calibrated") : t("viewport.notCalibrated")}</Chip>
              </li>
            ))}
          </ul>
          <div className="ns-card flex items-center gap-4 p-5">
            <span aria-hidden className="grid h-12 w-12 place-items-center rounded-2xl text-white" style={{ backgroundImage: "var(--ns-grad-violet)" }}><Scale size={22} /></span>
            <p className="flex-1 font-semibold">{t("overview.balance")}</p>
            <Chip tone={cal.balance ? "ok" : "warn"}>{cal.balance ? t("cameras.balanceOk") : t("cameras.balanceMissing")}</Chip>
          </div>
          <p className="flex max-w-2xl items-start gap-2 text-sm text-mute"><InfoIcon size={16} className="mt-0.5 shrink-0" aria-hidden />{t("cameras.howto")}</p>
        </>
      )}
    </section>
  );
}
