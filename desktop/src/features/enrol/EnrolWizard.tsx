import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Footprints } from "lucide-react";
import { enrolCancel, enrolConsent, enrolIdentity, enrolReview, enrolStart, enrolStep } from "../../lib/client.ts";
import { formatValue, idIssue, isUnstable, stepStatus, walksLeft, type EnrolState, type ReviewRow } from "./steps.ts";

type Review = { rows: ReviewRow[]; unstable: string[] };
const btn = "rounded-ctl bg-accent px-4 py-2 font-semibold text-bg disabled:opacity-40";
const ghost = "rounded-ctl border border-line px-4 py-2";

/** Assistant d'enrôlement en 8 étapes. L'ordre est imposé par le serveur (409 sinon) ; l'interface ne fait que le suivre. */
export function EnrolWizard() {
  const { t } = useTranslation();
  const [st, setSt] = useState<EnrolState | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [userId, setUserId] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<EnrolState>) => {
    setBusy(true); setError(null);
    try { setSt(await fn()); } catch (e) { setError(t("enrol.error", { msg: (e as Error).message })); } finally { setBusy(false); }
  };
  const reset = async () => { await enrolCancel().catch(() => undefined); setSt(null); setReview(null); setUserId(""); setAgreed(false); setError(null); };
  const loadReview = async () => {
    setBusy(true); setError(null);
    try { const r = await enrolReview(); setReview({ rows: r.rows, unstable: r.unstable }); setSt(r); } catch (e) { setError(t("enrol.error", { msg: (e as Error).message })); } finally { setBusy(false); }
  };
  const issue = idIssue(userId);

  if (!st) {
    return (
      <section className="p-4">
        <h1 className="mb-3 text-lg font-semibold">{t("enrol.title")}</h1>
        {error && <p role="alert" className="mb-2 text-bad">{error}</p>}
        <div className="flex gap-2">
          <button className={btn} disabled={busy} onClick={() => run(() => enrolStart(false))}>{t("enrol.start")}</button>
          <button className={ghost} disabled={busy} onClick={() => run(() => enrolStart(true))}>{t("enrol.startSim")}</button>
        </div>
      </section>
    );
  }
  const walking = st.step.startsWith("walk");
  return (
    <section className="flex flex-col gap-4 p-4">
      <h1 className="text-lg font-semibold">{t("enrol.title")}</h1>
      {st.simulated && <p className="rounded-ctl border border-warn px-3 py-2 text-warn">{t("enrol.simBanner")}</p>}
      <ol className="flex flex-wrap gap-2" aria-label={t("enrol.title")}>
        {st.steps.map((id, i) => {
          const s = stepStatus(i, st.index);
          return (
            <li key={id} aria-current={s === "current" ? "step" : undefined}
              className={`flex items-center gap-1 rounded-ctl border px-2 py-1 text-sm ${s === "current" ? "border-accent text-accent" : s === "done" ? "border-ok text-ok" : "border-line text-mute"}`}>
              {s === "done" ? <Check size={14} aria-hidden /> : <span aria-hidden>{i + 1}</span>}{t(`enrol.steps.${id}`)}
            </li>
          );
        })}
      </ol>
      {error && <p role="alert" className="text-bad">{error}</p>}

      {st.step === "consent" && (
        <div className="flex max-w-2xl flex-col gap-3">
          <p className="leading-relaxed">{t("enrol.consentText")}</p>
          <label className="flex flex-col gap-1">{t("enrol.userId")}
            <input className="rounded-ctl border border-line bg-s1 px-2 py-1" value={userId} onChange={(e) => setUserId(e.target.value)} />
          </label>
          {userId !== "" && issue && <p className="text-sm text-bad">{t(`enrol.idIssue.${issue}`)}</p>}
          <label className="flex items-start gap-2"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />{t("enrol.consentCheck")}</label>
          <div className="flex gap-2">
            <button className={btn} disabled={busy || !agreed || issue !== null} onClick={() => run(() => enrolConsent(userId.trim(), st.notice_version))}>{t("enrol.next")}</button>
            <button className={ghost} onClick={reset}>{t("enrol.cancel")}</button>
          </div>
        </div>
      )}
      {st.step === "identity" && (
        <div className="flex max-w-xl flex-col gap-3">
          <p className="font-medium">{st.user_id}</p>
          <div className="flex gap-2"><button className={btn} disabled={busy} onClick={() => run(() => enrolIdentity(st.user_id ?? ""))}>{t("enrol.next")}</button><button className={ghost} onClick={reset}>{t("enrol.cancel")}</button></div>
        </div>
      )}
      {st.step === "prerequisites" && (
        <div className="flex max-w-xl flex-col gap-3"><p>{t("enrol.prereqText")}</p>
          <div className="flex gap-2"><button className={btn} disabled={busy} onClick={() => run(() => enrolStep("prerequisites"))}>{t("enrol.next")}</button><button className={ghost} onClick={reset}>{t("enrol.cancel")}</button></div>
        </div>
      )}
      {st.step === "instructions" && (
        <div className="flex max-w-xl flex-col gap-3"><p>{t("enrol.instr")}</p>
          <div className="flex gap-2"><button className={btn} disabled={busy} onClick={() => run(() => enrolStep("instructions"))}>{t("enrol.next")}</button><button className={ghost} onClick={reset}>{t("enrol.cancel")}</button></div>
        </div>
      )}
      {walking && (
        <div className="flex max-w-xl flex-col gap-3">
          <p>{t("enrol.walkCount", { n: st.walks })}</p>
          <div className="flex gap-2">
            <button className={`${btn} flex items-center gap-2`} disabled={busy} onClick={() => run(() => enrolStep("walk"))}><Footprints size={16} aria-hidden />{t("enrol.walk")}</button>
            <button className={ghost} onClick={reset}>{t("enrol.cancel")}</button>
          </div>
        </div>
      )}
      {st.step === "review" && !st.saved && (
        <div className="flex flex-col gap-3">
          <p>{t("enrol.walkCount", { n: st.walks })}{walksLeft(st.walks, st.min_walks) > 0 && ` · ${t("enrol.walksLeft", { n: walksLeft(st.walks, st.min_walks) })}`}</p>
          {review ? (
            <table className="max-w-3xl text-sm">
              <thead><tr className="text-left"><th>{t("enrol.measure")}</th><th>{t("enrol.mean")}</th><th>{t("enrol.std")}</th><th>{t("enrol.tol")}</th></tr></thead>
              <tbody>{review.rows.map((r) => (
                <tr key={r.name} className={isUnstable(r.name, review.unstable) ? "text-warn" : ""}>
                  <td className="pe-4">{r.name}</td><td>{formatValue(r.mean, r.unit)}</td><td>{formatValue(r.std, r.unit)}</td><td>± {formatValue(r.tolerance, r.unit)}</td>
                </tr>))}</tbody>
            </table>
          ) : null}
          {review && review.unstable.length > 0 && <p className="text-warn">{t("enrol.unstable")}</p>}
          <div className="flex flex-wrap gap-2">
            <button className={ghost} disabled={busy} onClick={() => { void run(() => enrolStep("walk")).then(() => setReview(null)); }}>{t("enrol.extraWalk")}</button>
            <button className={ghost} disabled={busy || walksLeft(st.walks, st.min_walks) > 0} onClick={loadReview}>{t("enrol.measure")}</button>
            <button className={btn} disabled={busy || !review} onClick={() => run(() => enrolStep("commit"))}>{t("enrol.save")}</button>
            <button className={ghost} onClick={reset}>{t("enrol.cancel")}</button>
          </div>
        </div>
      )}
      {st.saved && (
        <div className="flex max-w-xl flex-col gap-3"><p className="text-ok">{t("enrol.saved")}</p><button className={btn} onClick={reset}>{t("enrol.again")}</button></div>
      )}
    </section>
  );
}
