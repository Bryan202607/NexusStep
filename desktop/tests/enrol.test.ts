import test from "node:test";
import assert from "node:assert/strict";
import { idIssue, stepStatus, walksLeft, STEPS, MIN_WALKS, formatValue } from "../src/features/enrol/steps.ts";
import { filterHistory, summary, type HistoryRow } from "../src/features/history/filter.ts";

test("identifiant : vide, trop long, caractère de contrôle", () => {
  assert.equal(idIssue("  "), "empty");
  assert.equal(idIssue("a".repeat(65)), "tooLong");
  assert.equal(idIssue("a\u0007b"), "control");
  assert.equal(idIssue("Alice Dupont"), null);
});
test("étapes : 8 étapes, au moins 3 marches", () => {
  assert.equal(STEPS.length, 8);
  assert.equal(MIN_WALKS, 3);
  assert.equal(walksLeft(1), 2);
  assert.equal(walksLeft(5), 0);
  assert.deepEqual([0, 1, 2].map((i) => stepStatus(i, 1)), ["done", "current", "todo"]);
});
test("format des valeurs", () => {
  assert.equal(formatValue(412.6, "mm"), "413 mm");
  assert.equal(formatValue(1.8, "steps/s"), "1.80 steps/s");
  assert.equal(formatValue(62.04, "deg"), "62.0 deg");
});
const row = (o: Partial<HistoryRow>): HistoryRow => ({ seq: 1, ts: "t", actor: "admin", result: "vert", profile: "alice", nearest: null, rms: 1, note: null, ...o });
test("historique : filtre résultat et texte, synthèse", () => {
  const rows = [row({}), row({ seq: 2, result: "rouge", profile: null, nearest: "Bob" }), row({ seq: 3, note: "Erreur caméra", result: "rouge", profile: null })];
  assert.equal(filterHistory(rows, "granted", "").length, 1);
  assert.equal(filterHistory(rows, "denied", "").length, 2);
  assert.equal(filterHistory(rows, "all", "bob").length, 1);
  assert.equal(filterHistory(rows, "all", "CAMÉRA").length, 1);
  assert.deepEqual(summary(rows), { total: 3, granted: 1, denied: 2 });
});
import { addNotice, markAllRead, unreadCount, type Notice } from "../src/features/notifications/log.ts";
test("notifications : ordre, borne, lecture", () => {
  let l: Notice[] = [];
  for (let i = 0; i < 5; i++) l = addNotice(l, { at: "t", level: "info", code: `c${i}`, message: `m${i}` }, 3);
  assert.equal(l.length, 3);
  assert.equal(l[0]!.code, "c4");
  assert.equal(unreadCount(l), 3);
  assert.equal(unreadCount(markAllRead(l)), 0);
});
