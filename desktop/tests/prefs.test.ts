import { test } from "node:test";
import assert from "node:assert/strict";
import { readFlag, writeFlag, type Store } from "../src/features/layout/prefs.ts";

const memory = (): Store & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

test("préférence : valeur par défaut, écriture, relecture", () => {
  const s = memory();
  assert.equal(readFlag("a", true, s), true);
  writeFlag("a", false, s); assert.equal(readFlag("a", true, s), false);
  writeFlag("a", true, s); assert.equal(readFlag("a", false, s), true);
  s.data.set("a", "n'importe quoi"); assert.equal(readFlag("a", true, s), true);  // valeur illisible : défaut
});

test("stockage absent ou qui lève : jamais d'erreur, valeur par défaut", () => {
  const broken: Store = { getItem: () => { throw new Error("bloqué"); }, setItem: () => { throw new Error("bloqué"); } };
  assert.equal(readFlag("a", true, broken), true);
  assert.doesNotThrow(() => writeFlag("a", false, broken));
  assert.equal(readFlag("a", false, undefined), false);
  assert.doesNotThrow(() => writeFlag("a", true, undefined));
});
