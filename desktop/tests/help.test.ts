import test from "node:test";
import assert from "node:assert/strict";
import { parse, inline } from "../src/features/help/markdown.ts";
import { searchGuide } from "../src/features/help/search.ts";
import { diagnose, report } from "../src/features/help/diagnose.ts";

test("markdown : listes, tableau, code, gras, pas de HTML brut", () => {
  const b = parse("Texte **gras** et `code`\n\n1. un\n2. deux\n\n- a\n- b\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```\nx = 1\n```\n<script>alert(1)</script>");
  assert.deepEqual(b.map((x) => x.k), ["p", "ol", "ul", "table", "code", "p"]);
  assert.deepEqual(inline("a **b** `c`").map((x) => x.t), ["text", "bold", "text", "code"]);
  const last = b[5]; assert.ok(last && last.k === "p" && last.inl[0]?.t === "text"); // le HTML reste du texte inerte
  const t = b[3]; assert.ok(t && t.k === "table" && t.rows.length === 1);
});
test("recherche : accents, casse, tous les mots, titre prioritaire", () => {
  const s = [{ id: "a", title: "Enrôlement", body: "trois marches" }, { id: "b", title: "Dépannage", body: "enrolement impossible: caméras" }];
  assert.equal(searchGuide(s, "ENROLEMENT")[0]?.id, "a");
  assert.equal(searchGuide(s, "cameras enrolement").length, 1);
  assert.equal(searchGuide(s, "zzz").length, 0);
  assert.equal(searchGuide(s, "  ").length, 2);
});
test("diagnostic : constats selon l'état observé", () => {
  assert.deepEqual(diagnose({ connected: true, decision: "PENDING", calibration: { cameras: [{ id: "cam0", calibrated: true }], balance: true }, sync: { ok: true } }), []);
  const f = diagnose({ connected: false, decision: "CAMERAS_UNAVAILABLE", calibration: { cameras: [{ id: "cam0", calibrated: false }], balance: false }, sync: { ok: false, reason: "SYNC_REJECTED" }, integrityProblems: ["x"] });
  assert.deepEqual(f.map((x) => x.fix).sort(), ["backend", "balance", "calibration", "cameras", "integrity", "sync"]);
  assert.match(report("1.0.0", { connected: true, decision: "ERROR" }, diagnose({ connected: true, decision: "ERROR" })), /constats: error/);
});
