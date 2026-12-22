import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanPath, filled, formIssue, hasVideoExtension, describeProbe } from "../src/features/videotest/model.ts";

test("cleanPath retire guillemets et espaces", () => {
  assert.equal(cleanPath('  "C:\\Vidéos\\a b.mp4"  '), "C:\\Vidéos\\a b.mp4");
  assert.equal(cleanPath("/home/x.mp4"), "/home/x.mp4");
});
test("extensions acceptées", () => {
  assert.ok(hasVideoExtension('"D:\\x\\Cam0.MP4"'));
  assert.ok(!hasVideoExtension("notes.txt"));
});
test("formulaire : au moins deux vidéos au bon format", () => {
  assert.equal(formIssue({ cam0: "a.mp4", cam1: "" }), "few");
  assert.equal(formIssue({ cam0: "a.mp4", cam1: "b.txt" }), "format");
  assert.equal(formIssue({ cam0: "a.mp4", cam1: " b.avi ", cam2: "" }), null);
  assert.deepEqual(filled({ cam0: " a.mp4", cam1: "" }), { cam0: "a.mp4" });
});
test("description d'une sonde", () => {
  assert.equal(describeProbe({ name: "a", width: 1280, height: 720, fps: 29.97, frames: 300, seconds: 65 }), "1280×720 · 30 i/s · 1:05");
});
