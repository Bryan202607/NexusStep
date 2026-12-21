import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestIps, badRoles, duplicateIps, copyPlan, parseIpv4, ROLES } from "../src/features/auth/certs.ts";

test("adresses proposées à partir de la machine 1", () => {
  assert.deepEqual(suggestIps("192.168.1.11"), { db: "192.168.1.11", fusion: "192.168.1.12", skeleton: "192.168.1.13", orchestrator: "192.168.1.14" });
  assert.deepEqual(suggestIps(" 10.0.0.5 "), { db: "10.0.0.5", fusion: "10.0.0.6", skeleton: "10.0.0.7", orchestrator: "10.0.0.8" });
  assert.deepEqual(suggestIps("mon-serveur"), { db: "", fusion: "", skeleton: "", orchestrator: "" });
  assert.equal(suggestIps("192.168.1.253").skeleton, "");  // jamais d'adresse hors plage (.254 maximum)
  assert.equal(suggestIps("192.168.1.253").fusion, "192.168.1.254");
});

test("validation des adresses", () => {
  assert.equal(parseIpv4("256.1.1.1"), null); assert.equal(parseIpv4("1.2.3"), null); assert.deepEqual(parseIpv4("1.2.3.4"), [1, 2, 3, 4]);
  const ok = suggestIps("192.168.1.11");
  assert.deepEqual(badRoles(ok), []);
  assert.deepEqual(badRoles({ ...ok, skeleton: "abc" }), ["skeleton"]);
  assert.deepEqual(badRoles({ ...ok, db: "0.0.0.0" }), ["db"]);
  assert.equal(duplicateIps(ok), false);
  assert.equal(duplicateIps({ ...ok, fusion: ok.db }), true);
});

test("plan de copie : trois dossiers à distribuer, l'orchestrateur reste ici, jamais l'autorité", () => {
  const plan = copyPlan();
  assert.deepEqual(plan.map((p) => [p.role, p.machine]), [["db", 1], ["fusion", 2], ["skeleton", 3]]);
  assert.ok(!plan.some((p) => (p.role as string) === "orchestrator" || (p.role as string) === "ca"));
  assert.equal(ROLES.length, 4);
});

import { certsMissing, isMissingCertsMessage } from "../src/features/auth/certs.ts";

test("détection des certificats manquants", () => {
  const pki = { roles: { orchestrator: false }, folders: { orchestrator: "C:\\d\\pki\\orchestrator" } };
  const base = { certs: "pki/orchestrator", applyFailedMissing: false };
  assert.equal(certsMissing({ ...base, pki }), true);                              // dossier par défaut, rien généré
  assert.equal(certsMissing({ ...base, pki: { ...pki, roles: { orchestrator: true } } }), false);
  assert.equal(certsMissing({ ...base, certs: "D:\\autre", pki }), false);          // dossier extérieur : inconnu tant qu'on n'a pas testé
  assert.equal(certsMissing({ ...base, certs: "D:\\autre", pki, probeMissing: ["ca.crt"] }), true);
  assert.equal(certsMissing({ ...base, certs: "D:\\autre", applyFailedMissing: true }), true);
  assert.equal(certsMissing({ ...base, certs: "D:\\autre", savedCerts: "D:\\autre", savedMissing: ["node.key"] }), true);
  assert.equal(certsMissing({ ...base, certs: "D:\\autre", savedCerts: "D:\\x", savedMissing: ["node.key"] }), false);  // champ modifié depuis
  assert.equal(certsMissing({ ...base, certs: "x", probeMissing: [] }), false);
  assert.ok(isMissingCertsMessage("Certificats manquants : node.crt") && !isMissingCertsMessage("Autre"));
});
