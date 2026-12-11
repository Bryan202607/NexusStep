import { test } from "node:test";
import assert from "node:assert/strict";
import * as W from "../src/features/layout/floatingWindow.ts";
import { viewPose, fitDistance, sceneBounds, VIEW_IDS, opposite, orbitStep, cameraView, navKey } from "../src/features/viewport/views.ts";
import { JointSmoother, HOLD_MS, FADE_MS } from "../src/features/viewport/smoothing.ts";
import { BONES, JOINTS, boneSide, jointSide, STYLES } from "../src/features/viewport/skeleton.ts";
import { groupRows, rowStatus } from "../src/features/measures/group.ts";
import { describeAccess, opensAccess } from "../src/features/access/state.ts";
import { OverlayBuffer, scalePoints } from "../src/features/video/overlay.ts";

const bounds: W.Rect = { x: 0, y: 0, w: 1000, h: 600 };

test("fenêtre vidéo : déplacement et redimensionnement restent dans la scène", () => {
  let s = W.initialWindow();
  s = W.moveBy(s, -500, -500, bounds);
  assert.deepEqual([s.rect.x, s.rect.y], [W.MARGIN, W.MARGIN]);
  s = W.moveBy(s, 5000, 5000, bounds);
  assert.equal(s.rect.x + s.rect.w, bounds.w - W.MARGIN);
  assert.equal(s.rect.y + s.rect.h, bounds.h - W.MARGIN);
  s = W.resizeBy(s, -9999, -9999, bounds);
  assert.deepEqual([s.rect.w, s.rect.h], [W.MIN_SIZE.w, W.MIN_SIZE.h]);
  s = W.resizeBy(s, 9999, 9999, bounds);
  assert.ok(s.rect.w <= bounds.w - 2 * W.MARGIN && s.rect.x + s.rect.w <= bounds.w - W.MARGIN);
});

test("fenêtre vidéo : réduite, agrandie, masquée, restaurée", () => {
  let s = W.initialWindow();
  const r0 = { ...s.rect };
  s = W.minimize(s);
  assert.deepEqual(W.displayRect(s, bounds), { x: r0.x, y: r0.y, ...W.CHIP_SIZE });
  s = W.minimize(s);
  assert.equal(s.mode, "normal");
  s = W.toggleMaximize(s);
  assert.deepEqual(W.displayRect(s, bounds), { x: 12, y: 12, w: 976, h: 576 });
  s = W.toggleMaximize(s);
  assert.deepEqual(s.rect, r0); // l'ancienne position est conservée
  s = W.hide(s);
  assert.equal(W.displayRect(s, bounds), null);
  assert.equal(W.show(s).mode, "normal");
  assert.equal(W.moveBy(W.maximizeFor(s), 50, 50, bounds).mode, "maximized");
});

test("la fenêtre ne masque jamais durablement la brindille", () => {
  const s = W.initialWindow(); // x=12,y=12,w=360,h=250
  const onSkeleton: W.Rect = { x: 100, y: 60, w: 120, h: 300 };
  const away: W.Rect = { x: 600, y: 60, w: 120, h: 300 };
  assert.equal(W.fadePolicy(s, away, bounds, 99999).opacity, 1);
  const f1 = W.fadePolicy(s, onSkeleton, bounds, 1000);
  assert.deepEqual([f1.opacity, f1.clickThrough, f1.autoMinimize], [W.FADED_OPACITY, true, false]);
  assert.equal(W.fadePolicy(s, onSkeleton, bounds, W.AUTO_MINIMIZE_MS).autoMinimize, true);
  const pinned = W.togglePin(s);
  assert.deepEqual(W.fadePolicy(pinned, onSkeleton, bounds, 99999), { opacity: 1, clickThrough: false, autoMinimize: false });
  assert.equal(W.fadePolicy(W.minimize(s), onSkeleton, bounds, 99999).autoMinimize, false);
  assert.equal(W.fadePolicy(s, null, bounds, 99999).opacity, 1);
});

test("vues Blender : repère Z haut, la caméra regarde la cible à la bonne distance", () => {
  const t: [number, number, number] = [1, 2, 0.9];
  for (const id of VIEW_IDS) {
    const v = viewPose(id, t, 4);
    const dist = Math.hypot(v.position[0] - t[0], v.position[1] - t[1], v.position[2] - t[2]);
    if (id === "perspective" || id === "orthographic") assert.ok(Math.abs(dist - 4 * Math.hypot(0.7, 0.7, 0.45)) < 1e-9);
    else assert.ok(Math.abs(dist - 4) < 1e-9, id);
  }
  assert.deepEqual(viewPose("front", t, 4).position, [1, -2, 0.9]);
  assert.deepEqual(viewPose("top", t, 4).up, [0, 1, 0]); // jamais colinéaire à la direction de visée
  assert.equal(viewPose("orthographic", t, 4).orthographic, true);
  assert.equal(viewPose("perspective", t, 4).orthographic, false);
  assert.ok(fitDistance(1, 45) > 1);
  assert.deepEqual(sceneBounds([null]).center, [0, 0, 0.9]);
  const b = sceneBounds([[0, 0, 0], [2, 0, 0], null, [0, 0, 1.8]]);
  assert.deepEqual(b.center, [1, 0, 0.9]);
});

test("lissage : maintien, fondu puis disparition d'une articulation perdue", () => {
  const sm = new JointSmoother(2);
  const seen = (x: number): [number, number, number] => [x, 0, 1];
  let out = sm.update([seen(0), seen(5)], [0.9, 0.9], 0);
  out = sm.update([seen(0.01), null], [0.9, 0], 40);
  assert.ok(out[1].p && out[1].alpha === 0.6, "maintenue à la dernière position");
  assert.deepEqual(out[1].p, sm.update([seen(0.01), null], [0.9, 0], 80)[1].p);
  const mid = sm.update([seen(0.01), null], [0.9, 0], 40 + HOLD_MS + FADE_MS / 2)[1];
  assert.ok(mid.p && mid.alpha > 0 && mid.alpha < 0.6);
  const gone = sm.update([seen(0.01), null], [0.9, 0], 40 + HOLD_MS + FADE_MS + 1)[1];
  assert.deepEqual([gone.p, gone.alpha], [null, 0]);
  const back = sm.update([seen(0), seen(9)], [0.9, 0.9], 2000)[1];
  assert.equal(back.p![0], 9); // reprise sans traîne
  const lowConf = sm.update([seen(0), seen(9)], [0.9, 0.1], 2040)[1];
  assert.ok(lowConf.alpha <= 0.6); // confiance trop faible : traitée comme perdue
});

test("lissage : réduit le bruit sans retard excessif", () => {
  const sm = new JointSmoother(1);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.05;
  let raw = 0, sm2 = 0, n = 0;
  for (let i = 0; i < 200; i++) {
    const truth = 1 + 0.5 * Math.sin(i / 80);
    const noisy = truth + rnd();
    const o = sm.update([[noisy, 0, 1]], [1], i * 33)[0].p!;
    if (i > 20) { raw += (noisy - truth) ** 2; sm2 += (o[0] - truth) ** 2; n++; }
  }
  assert.ok(Math.sqrt(sm2 / n) < Math.sqrt(raw / n), "erreur lissée < erreur brute");
});

test("brindille : 17 articulations, 16 os, côtés distincts", () => {
  assert.equal(JOINTS.length, 17);
  assert.equal(BONES.length, 16);
  assert.equal(jointSide(15), "left");
  assert.equal(jointSide(16), "right");
  assert.equal(boneSide([13, 15]), "left");
  assert.equal(boneSide([14, 16]), "right");
  assert.equal(boneSide([11, 12]), "center");
  for (const s of Object.values(STYLES)) assert.ok(s.colors.left && s.colors.right);
  assert.notEqual(STYLES.classic.colors.left, STYLES.classic.colors.right);
  assert.equal(Object.keys(STYLES).length, 4);
});

test("mesures : regroupement par catégorie et statut par ligne", () => {
  const row = (name: string, category: string, dev: number | null) => ({ name, category, raw: 1, corrected: 1, profile: 1, deviation: dev, unit: "mm" as const });
  const g = groupRows([row("a", "Rythme", 0.1), row("b", "Segments", 0.5), row("c", "Segments", 1.4), row("d", "Appuis", 0.9)]);
  assert.deepEqual(g.map((x) => x.category), ["Segments", "Appuis", "Rythme"]);
  assert.deepEqual(g.map((x) => x.worst), ["out", "near", "ok"]);
  assert.deepEqual([0.5, 0.9, 1, 1.01, null].map(rowStatus), ["ok", "near", "near", "out", "unknown"]);
});

test("accès : 9 états décrits, seul ACCESS_GRANTED ouvre", () => {
  const all = ["ACCESS_GRANTED", "ACCESS_DENIED", "PENDING", "ANALYSING", "CAMERAS_UNAVAILABLE", "CALIBRATION_REQUIRED",
    "INSUFFICIENT_DATA", "ERROR", "SESSION_INTERRUPTED"] as const;
  assert.equal(new Set(all.map((s) => describeAccess(s).labelKey)).size, 9);
  assert.deepEqual(all.filter(opensAccess), ["ACCESS_GRANTED"]);
  assert.equal(opensAccess("access_granted"), false);
  assert.equal(opensAccess(""), false);
  assert.equal(describeAccess("ACCESS_DENIED").tone, "bad");
});

test("overlay 2D : pose de la même trame uniquement, mise à l'échelle", () => {
  const buf = new OverlayBuffer(3);
  for (let i = 1; i <= 5; i++) buf.push({ camId: "cam0", frameId: i, points: [[640, 360, 1]] });
  assert.equal(buf.get("cam0", 5)?.frameId, 5);
  assert.equal(buf.get("cam0", 4)?.frameId, 4);
  assert.equal(buf.get("cam0", 1), null); // sorti du tampon
  assert.equal(buf.get("cam0", 6), null); // jamais la pose d'une autre trame
  assert.equal(buf.get("cam1", 5), null);
  assert.deepEqual(scalePoints([[640, 360, 0.9]], { w: 1280, h: 720 }, { w: 320, h: 180 }), [[160, 90, 0.9]]);
});

import { parseVideoHeader } from "../src/features/video/frame.ts";
test("en-tête vidéo : relit exactement ce que produit le backend Python", () => {
  // pack_video_header(7, 123456789, 1280, 720).hex() côté Python, suivi de 3 octets de JPEG
  const hex = "4e585631" + "00000007" + "00000000075bcd15" + "00000500" + "000002d0" + "ffd8ff";
  const bytes = Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)));
  const f = parseVideoHeader(bytes.buffer);
  assert.deepEqual(f && { id: f.frameId, ns: f.captureNs, w: f.width, h: f.height, off: f.jpegOffset }, { id: 7, ns: 123456789n, w: 1280, h: 720, off: 24 });
  bytes[0] = 0x58;
  assert.equal(parseVideoHeader(bytes.buffer), null); // magic invalide
  assert.equal(parseVideoHeader(new ArrayBuffer(24)), null); // trame vide
});

import { toCameraPoses } from "../src/features/viewport/cameraPose.ts";
import { passwordIssue } from "../src/features/auth/passwordPolicy.ts";
test("calibration : jamais de pose inventée pour une caméra incomplète", () => {
  const [ok, no, bad, nan] = toCameraPoses([
    { id: "a", calibrated: true, center: [1, 2, 3], forward: [0, 1, 0], fov_deg: 55, aspect: 1.77 },
    { id: "b", calibrated: false },
    { id: "c", calibrated: true, center: [1, 2], forward: [0, 1, 0], fov_deg: 55, aspect: 1.77 },
    { id: "d", calibrated: true, center: [1, 2, 3], forward: [0, 1, 0], fov_deg: Number.NaN, aspect: 1.77 },
  ]);
  assert.deepEqual([ok.calibrated, ok.fovDeg, ok.center], [true, 55, [1, 2, 3]]);
  assert.deepEqual([no.calibrated, bad.calibrated, nan.calibrated], [false, false, false]);
});
test("mot de passe : mêmes règles que le serveur, plus la confirmation", () => {
  assert.equal(passwordIssue("admin", "court", "court"), "tooShort");
  assert.equal(passwordIssue("x", "ADMIN", "ADMIN"), "tooShort");
  assert.equal(passwordIssue("x", "administrateur", "administrateur"), null);
  assert.equal(passwordIssue("MotDePasse1", "MotDePasse1", "MotDePasse1"), "sameAsOld");
  assert.equal(passwordIssue("a", "NouveauMdp#1", "NouveauMdp#2"), "mismatch");
  assert.equal(passwordIssue("admin", "NouveauMdp#1", "NouveauMdp#1"), null);
});

test("navigation Blender : vues opposées, orbite bornée, vue caméra, raccourcis", () => {
  assert.equal(opposite("front"), "back"); assert.equal(opposite("side"), "left"); assert.equal(opposite("top"), "bottom");
  assert.equal(opposite("perspective"), "perspective");
  const t: [number, number, number] = [0, 0, 0.9];
  const p = orbitStep([0, -4, 0.9], t, 90, 0);
  assert.ok(Math.abs(p[0] - 4) < 1e-9 && Math.abs(p[1]) < 1e-9, "90° d'azimut : de la face vers le côté +X");
  const r = (v: number[]) => Math.hypot(v[0]! - t[0], v[1]! - t[1], v[2]! - t[2]);
  assert.ok(Math.abs(r(orbitStep([0, -4, 0.9], t, 37, 20)) - 4) < 1e-9, "la distance à la cible est conservée");
  const hi = orbitStep([0, -4, 0.9], t, 0, 500);
  assert.ok(hi[2]! < 0.9 + 4 && Math.abs(hi[2]! - 0.9 - 4 * Math.sin((89 * Math.PI) / 180)) < 1e-9, "élévation bornée à 89°");
  assert.equal(cameraView({ center: [0, 0, 2], forward: [0, 2, 0], calibrated: false }), null);
  const cv = cameraView({ center: [1, 0, 2], forward: [0, 2, 0], calibrated: true }, 3)!;
  assert.deepEqual(cv.target, [1, 3, 2]); assert.deepEqual(cv.position, [1, 0, 2]);
  assert.deepEqual(navKey("Numpad1"), { type: "view", id: "front" });
  assert.deepEqual(navKey("Numpad1", true), { type: "view", id: "back" });
  assert.deepEqual(navKey("Numpad7", true), { type: "view", id: "bottom" });
  assert.deepEqual(navKey("Digit3"), { type: "view", id: "side" });
  assert.deepEqual(navKey("Numpad5"), { type: "ortho" });
  assert.deepEqual(navKey("Numpad4"), { type: "orbit", az: -15, el: 0 });
  assert.deepEqual(navKey("NumpadDecimal"), { type: "frame" });
  assert.equal(navKey("KeyA"), null);
});
