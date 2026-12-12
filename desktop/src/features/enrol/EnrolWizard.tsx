import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Footprints } from "lucide-react";
import { enrolCancel, enrolConsent, enrolIdentity, enrolReview, enrolStart, enrolStep } from "../../lib/client.ts";
import { formatValue, idIssue, isUnstable, stepStatus, walksLeft, type EnrolState, type ReviewRow } from "./steps.ts";

type Review = { rows: ReviewRow[]; unstable: string[] };
const btn = "ns-btn ns-grad";
const ghost = "ns-btn ns-btn-ghost";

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
      <section className="mx-auto max-w-3xl p-5">
        <h1 className="sr-only">{t("enrol.title")}</h1>
        <div className="ns-card relative overflow-hidden p-8">
          <div aria-hidden className="absolute -end-10 -top-16 h-56 w-56 rounded-full opacity-30 blur-3xl" style={{ backgroundImage: "var(--ns-grad)" }} />
          <span aria-hidden className="relative mb-4 grid h-14 w-14 place-items-center rounded-2xl text-white" style={{ backgroundImage: "var(--ns-grad)" }}><Footprints size={28} /></span>
          <p className="relative mb-6 text-2xl font-extrabold">{t("enrol.title")}</p>
          {error && <p role="alert" className="relative mb-3 rounded-xl bg-bad/10 px-3 py-2 text-bad">{error}</p>}
          <div className="relative flex flex-wrap gap-3">
            <button className={btn} disabled={busy} onClick={() => run(() => enrolStart(false))}>{t("enrol.start")}</button>
            <button className={ghost} disabled={busy} onClick={() => run(() => enrolStart(true))}>{t("enrol.startSim")}</button>
          </div>
        </div>
      </section>
    );
  }
  const walking = st.step.startsWith("walk");
  return (
    <section className="mx-auto flex max-w-4xl flex-col gap-4 p-5">
      <h1 className="sr-only">{t("enrol.title")}</h1>
      {st.simulated && <p className="rounded-2xl border border-warn/50 bg-warn/10 px-4 py-2 text-warn">{t("enrol.simBanner")}</p>}
      <ol className="flex flex-wrap gap-2" aria-label={t("enrol.title")}>
        {st.steps.map((id, i) => {
          const s = stepStatus(i, st.index);
          return (
            <li key={id} aria-current={s === "current" ? "step" : undefined}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${s === "current" ? "border-accent bg-accent/10 text-accent" : s === "done" ? "border-ok/50 bg-ok/10 text-ok" : "border-line text-mute"}`}>
              {s === "done" ? <Check size={14} aria-hidden /> : <span aria-hidden>{i + 1}</span>}{t(`enrol.steps.${id}`)}
            </li>
          );
        })}
      </ol>
      {error && <p role="alert" className="rounded-xl bg-bad/10 px-3 py-2 text-bad">{error}</p>}

      <div className="ns-card p-6">
      {st.step === "consent" && (
        <div className="flex max-w-2xl flex-col gap-3">
          <p className="leading-relaxed">{t("enrol.consentText")}</p>
          <label className="flex flex-col gap-1">{t("enrol.userId")}
            <input className="ns-input" value={userId} onChange={(e) => setUserId(e.target.value)} />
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
      </div>
    </section>
  );
}
