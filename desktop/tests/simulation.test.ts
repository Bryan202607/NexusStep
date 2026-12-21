import { test } from "node:test";
import assert from "node:assert/strict";
import { groupScenarios, tally, latest, gapHint, GROUPS, type SimEntry, type SimScenario } from "../src/features/simulation/model.ts";

const sc = (id: string, expected: SimScenario["expected"] = "refused"): SimScenario => ({ id, expected });
const entry = (n: number, ok: boolean, over: Partial<SimEntry> = {}): SimEntry => ({
  n, scenario: "alice", expected: "granted", outcome: ok ? "granted" : "refused", ok, state: null, rms: null, nearest: null, reason: null, noise_px: 1, at: "10:00:00", ...over });

test("regroupement : ordre fixe, groupes vides omis, inconnus dans « other »", () => {
  const list = [sc("nobody", "none"), sc("alice", "granted"), sc("stranger"), sc("nouveau"), sc("cameras")];
  const g = groupScenarios(list);
  assert.deepEqual(g.map((x) => x.key), ["people", "faults", "other"]);
  assert.deepEqual(g[0].items.map((s) => s.id), ["alice", "stranger"]);
  assert.deepEqual(g[1].items.map((s) => s.id), ["cameras", "nobody"]);
  assert.deepEqual(g[2].items.map((s) => s.id), ["nouveau"]);
  assert.deepEqual(groupScenarios([]), []);
});

test("les groupes ne se recoupent pas", () => {
  const all = GROUPS.flatMap((g) => g.ids);
  assert.equal(new Set(all).size, all.length);
});

test("bilan et derniers passages", () => {
  const h = [entry(1, true), entry(2, false), entry(3, true), entry(4, true)];
  assert.deepEqual(tally(h), { total: 4, ok: 3, gaps: 1 });
  assert.deepEqual(tally([]), { total: 0, ok: 0, gaps: 0 });
  assert.deepEqual(latest(h, 2).map((e) => e.n), [4, 3]);
  assert.equal(latest(h).length, 4);
});

test("indice d'écart : seulement un refus inattendu d'une personne enrôlée avec beaucoup de bruit", () => {
  assert.equal(gapHint(entry(1, false, { noise_px: 6 })), "noise");
  assert.equal(gapHint(entry(1, false, { noise_px: 1 })), null);
  assert.equal(gapHint(entry(1, true, { noise_px: 6 })), null);
  assert.equal(gapHint(entry(1, false, { expected: "refused", outcome: "granted", noise_px: 8 })), null);
});
