import { test } from "node:test";
import assert from "node:assert/strict";
import { dayStats, compareDays, greetingKey, initials, avatarIndex, recent, clock, ringArc, barHeights } from "../src/features/overview/stats.ts";
import type { HistoryRow } from "../src/features/history/filter.ts";

const row = (seq: number, ts: string, result: string): HistoryRow => ({ seq, ts, actor: "x", result, profile: null, nearest: null, rms: null, note: null });
const at = (d: Date) => d.toISOString();

test("bilan du jour : autorisés, refusés, heures, dates illisibles ignorées", () => {
  const now = new Date(2026, 11, 12, 14, 30);
  const rows = [row(1, at(new Date(2026, 11, 12, 9, 5)), "vert"), row(2, at(new Date(2026, 11, 12, 9, 40)), "rouge"),
    row(3, at(new Date(2026, 11, 12, 13, 0)), "vert"), row(4, at(new Date(2026, 11, 11, 10, 0)), "vert"), row(5, "pas une date", "vert")];
  const d = dayStats(rows, now);
  assert.deepEqual([d.total, d.granted, d.denied], [3, 2, 1]);
  assert.equal(d.hourly[9], 2); assert.equal(d.hourlyGranted[9], 1); assert.equal(d.hourly[13], 1);
  assert.ok(Math.abs(d.ratio - 2 / 3) < 1e-9);
  assert.equal(dayStats([], now).ratio, 0);
  const c = compareDays(rows, now);
  assert.deepEqual([c.today.total, c.yesterday.total, c.delta], [3, 1, 2]);
});

test("salutation selon l'heure", () => {
  assert.deepEqual([5, 11, 12, 17, 18, 21, 22, 3].map(greetingKey), ["morning", "morning", "afternoon", "afternoon", "evening", "evening", "night", "night"]);
});

test("avatars : initiales et couleur stables", () => {
  assert.equal(initials("alice"), "AL"); assert.equal(initials("jean-paul martin"), "JP"); assert.equal(initials("  "), "?"); assert.equal(initials("é"), "É");
  assert.equal(avatarIndex("alice", 6), avatarIndex("alice", 6));
  assert.ok(avatarIndex("bob", 6) >= 0 && avatarIndex("bob", 6) < 6); assert.equal(avatarIndex("x", 0), 0);
});

test("récents : du plus récent au plus ancien, bornés", () => {
  const rows = [row(1, "2026-12-12T08:00:00.000Z", "vert"), row(2, "2026-12-12T10:00:00.000Z", "rouge"), row(3, "2026-12-12T09:00:00.000Z", "vert")];
  assert.deepEqual(recent(rows, 2).map((r) => r.seq), [2, 3]);
  assert.equal(clock("pas une date"), "–");
});

test("anneau et histogramme : valeurs bornées", () => {
  const full = ringArc(1, 10), over = ringArc(5, 10), bad = ringArc(NaN, 10);
  assert.ok(Math.abs(full.dash - full.gap) < 1e-9 && over.dash === full.dash && bad.dash === 0);
  assert.deepEqual(barHeights([0, 2, 4]), [0, 0.5, 1]); assert.deepEqual(barHeights([0, 0]), [0, 0]);
});
