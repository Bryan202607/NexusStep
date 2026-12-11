import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getCalibration } from "../../lib/client.ts";

type Cal = Awaited<ReturnType<typeof getCalibration>>;

/** État de calibration (lecture seule) : une caméra n'est « calibrée » que si intrinsèques et pose existent. */
export function Cameras() {
  const { t } = useTranslation();
  const [cal, setCal] = useState<Cal | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { getCalibration().then(setCal).catch((e: Error) => setError(e.message)); }, []);
  return (
    <section className="flex flex-col gap-3 p-4">
      <h1 className="text-lg font-semibold">{t("nav.cameras")}</h1>
      {error && <p role="alert" className="text-bad">{error}</p>}
      {cal && (
        <>
          <ul className="grid max-w-3xl gap-2 sm:grid-cols-2">
            {cal.cameras.map((c) => (
              <li key={c.id} className="rounded-panel border border-line p-3">
                <p className="font-medium">{c.id}</p>
                <p className={c.calibrated ? "text-ok" : "text-warn"}>{c.calibrated ? t("cameras.calibrated") : t("viewport.notCalibrated")}</p>
              </li>
            ))}
          </ul>
          <p className={cal.balance ? "text-ok" : "text-warn"}>{cal.balance ? t("cameras.balanceOk") : t("cameras.balanceMissing")}</p>
          <p className="max-w-2xl text-sm text-mute">{t("cameras.howto")}</p>
        </>
      )}
    </section>
  );
}
