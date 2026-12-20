import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, OrthographicCamera, PerspectiveCamera, GizmoHelper, GizmoViewport, Grid, Line, Html } from "@react-three/drei";
import * as THREE from "three";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff, Pause, Play, RotateCcw, Camera as CamIcon, Box, ChevronUp, SlidersHorizontal } from "lucide-react";
import { getState } from "../../lib/store.ts";
import type { Rect } from "../layout/floatingWindow.ts";
import { BONES, STYLES, boneSide, jointSide, confidenceColor, type StyleId } from "./skeleton.ts";
import { JointSmoother } from "./smoothing.ts";
import { AXIS_VIEWS, viewPose, fitDistance, orbitStep, cameraView, sceneBounds, navKey, type Vec3, type ViewId } from "./views.ts";
import type { CameraPose } from "./cameraPose.ts";
import { PREF_VIEWBAR, readFlag, writeFlag } from "../layout/prefs.ts";

export type DisplayMode = "skeleton" | "cameras" | "both" | "spatial" | "calibration";
export type { CameraPose } from "./cameraPose.ts";

const Z_UP = new THREE.Vector3(0, 0, 1);
const TARGET: Vec3 = [0, 0, 0.9];

/** 17 sphères + 16 os (cylindres) instanciés, lissés, côtés gauche/droite distincts. Aucun texte dans la scène. */
function Skeleton({ style, boxRef, trails, frozen }: { style: StyleId; boxRef: MutableRefObject<Rect | null>; trails: boolean; frozen: boolean }) {
  const st = STYLES[style];
  const smoother = useMemo(() => new JointSmoother(17), []);
  const joints = useRef<THREE.InstancedMesh>(null);
  const bones = useRef<THREE.InstancedMesh>(null);
  const trail = useRef<{ l: Vec3[]; r: Vec3[] }>({ l: [], r: [] });
  const [trailPts, setTrailPts] = useState<{ l: Vec3[]; r: Vec3[] }>({ l: [], r: [] });
  const { camera, size } = useThree();
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), c: new THREE.Color(), d: new THREE.Vector3(), v: new THREE.Vector3() }), []);
  const frame = useRef(0);

  useFrame(() => {
    if (frozen) return; // vue figée : le dernier état reste affiché, le flux continue d'arriver
    const pose = getState().pose;
    const J = joints.current, B = bones.current;
    if (!J || !B) return;
    const sm = pose ? smoother.update(pose.points.map((p) => (p && p[0] !== null ? (p as Vec3) : null)), pose.confidence, performance.now()) : [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < 17; i++) {
      const j = sm[i];
      const visible = !!j?.p && st.showJoints;
      tmp.m.makeScale(visible ? 1 : 0, visible ? 1 : 0, visible ? 1 : 0);
      if (j?.p) {
        tmp.p.set(...j.p); tmp.s.setScalar(st.jointRadius * (0.6 + 0.4 * j.alpha));
        tmp.m.compose(tmp.p, tmp.q.identity(), visible ? tmp.s : tmp.s.setScalar(0));
        tmp.v.copy(tmp.p).project(camera);
        const sx = (tmp.v.x * 0.5 + 0.5) * size.width, sy = (-tmp.v.y * 0.5 + 0.5) * size.height;
        minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
      }
      J.setMatrixAt(i, tmp.m);
      J.setColorAt(i, tmp.c.set(st.confidenceColors ? confidenceColor(pose?.confidence[i] ?? 0) : st.colors[jointSide(i)]));
    }
    BONES.forEach(([a, b], k) => {
      const pa = sm[a]?.p, pb = sm[b]?.p;
      if (!pa || !pb) { tmp.m.makeScale(0, 0, 0); B.setMatrixAt(k, tmp.m); return; }
      tmp.p.set(...pa); tmp.d.set(...pb).sub(tmp.p);
      const len = tmp.d.length();
      tmp.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tmp.d.normalize());
      tmp.p.addScaledVector(tmp.d, len / 2);
      tmp.m.compose(tmp.p, tmp.q, tmp.s.set(st.boneRadius, len, st.boneRadius));
      B.setMatrixAt(k, tmp.m);
      B.setColorAt(k, tmp.c.set(st.colors[boneSide([a, b])]));
    });
    J.instanceMatrix.needsUpdate = B.instanceMatrix.needsUpdate = true;
    if (J.instanceColor) J.instanceColor.needsUpdate = true;
    if (B.instanceColor) B.instanceColor.needsUpdate = true;
    boxRef.current = Number.isFinite(minX) ? { x: minX, y: minY, w: maxX - minX, h: maxY - minY } : null; // pour la fenêtre vidéo
    if (trails && sm[15]?.p && sm[16]?.p && ++frame.current % 3 === 0) {  // trajectoires des pieds (chevilles), 5 s environ
      trail.current.l = [...trail.current.l.slice(-150), sm[15].p!]; trail.current.r = [...trail.current.r.slice(-150), sm[16].p!];
      setTrailPts({ ...trail.current });
    }
  });

  return (<>
    <instancedMesh ref={joints} args={[undefined, undefined, 17]} frustumCulled={false}>
      <sphereGeometry args={[1, 16, 12]} /><meshStandardMaterial roughness={0.45} />
    </instancedMesh>
    <instancedMesh ref={bones} args={[undefined, undefined, 16]} frustumCulled={false}>
      <cylinderGeometry args={[1, 1, 1, st.wire ? 4 : 12]} /><meshStandardMaterial roughness={0.5} wireframe={st.wire} />
    </instancedMesh>
    {trails && trailPts.l.length > 1 && <Line points={trailPts.l} color={st.colors.left} lineWidth={1.5} />}
    {trails && trailPts.r.length > 1 && <Line points={trailPts.r} color={st.colors.right} lineWidth={1.5} />}
  </>);
}

/** Caméra calibrée : corps, champ de vision (pyramide) ; non calibrée : état explicite, pas de pyramide inventée. */
function CameraRig({ cam, frustum }: { cam: CameraPose; frustum: boolean }) {
  const { t } = useTranslation();
  const geo = useMemo(() => {
    const d = 1.2, h = Math.tan((cam.fovDeg * Math.PI) / 360) * d, w = h * cam.aspect;
    const f = new THREE.Vector3(...cam.forward).normalize();
    const r = new THREE.Vector3().crossVectors(f, Z_UP).normalize(), u = new THREE.Vector3().crossVectors(r, f).normalize();
    const o = new THREE.Vector3(...cam.center), c = o.clone().addScaledVector(f, d);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => c.clone().addScaledVector(r, a * w).addScaledVector(u, b * h));
    const lines: Vec3[][] = corners.map((p) => [o.toArray() as Vec3, p.toArray() as Vec3]);
    lines.push([...corners, corners[0]].map((p) => p.toArray() as Vec3));
    return lines;
  }, [cam]);
  const color = cam.calibrated ? "#a78bfa" : "#ff8a4c";
  return (
    <group>
      <mesh position={cam.center}><boxGeometry args={[0.14, 0.1, 0.1]} /><meshStandardMaterial color={color} /></mesh>
      {frustum && cam.calibrated && geo.map((pts, i) => <Line key={i} points={pts} color={color} lineWidth={1} transparent opacity={0.6} />)}
      <Html position={cam.center} center distanceFactor={9} zIndexRange={[5, 0]}>
        <span className={`whitespace-nowrap rounded px-1 text-[10px] ${cam.calibrated ? "bg-s1/80 text-fg" : "bg-warn/20 text-warn"}`}>
          {cam.id}{cam.calibrated ? "" : ` · ${t("viewport.notCalibrated")}`}
        </span>
      </Html>
    </group>
  );
}

export interface NavApi {
  view(id: ViewId): void; orbit(az: number, el: number): void; zoom(factor: number): void; frame(): void; home(): void; fromCamera(cam: CameraPose): void;
}
type Ctl = { target: THREE.Vector3; update(): void };

/** Pont entre l'interface (clavier, boutons) et la caméra de la scène : toutes les manipulations passent ici. */
function NavBridge({ api, ortho }: { api: MutableRefObject<NavApi | null>; ortho: boolean }) {
  const { camera, controls, size } = useThree() as unknown as { camera: THREE.PerspectiveCamera & THREE.OrthographicCamera; controls: Ctl | null; size: { width: number; height: number } };
  useEffect(() => {
    const look = (pos: Vec3, target: Vec3, up: Vec3) => {
      camera.position.set(...pos); camera.up.set(...up);
      if (controls) { controls.target.set(...target); controls.update(); }
      camera.lookAt(...target);
    };
    const fit = (radius: number) => { // orthographique : le zoom remplace la distance
      if (ortho) { camera.zoom = Math.min(size.width, size.height) / (radius * 2.4); camera.updateProjectionMatrix(); }
      return fitDistance(radius, 45, size.width / size.height);
    };
    const tgt = (): Vec3 => (controls ? (controls.target.toArray() as Vec3) : TARGET);
    api.current = {
      view: (id) => look(viewPose(id, TARGET, fit(1.6)).position, TARGET, viewPose(id, TARGET, 1).up),
      home: () => api.current?.view("perspective"),
      orbit: (az, el) => { const t = tgt(); look(orbitStep(camera.position.toArray() as Vec3, t, az, el), t, [0, 0, 1]); },
      zoom: (f) => {
        if (ortho) { camera.zoom = Math.max(5, camera.zoom / f); camera.updateProjectionMatrix(); return; }
        const t = tgt(); const d = camera.position.clone().sub(new THREE.Vector3(...t)).multiplyScalar(f);
        camera.position.copy(new THREE.Vector3(...t).add(d)); controls?.update();
      },
      frame: () => { // cadrer la brindille (pavé « . »)
        const pose = getState().pose;
        const sb = sceneBounds(pose ? pose.points.map((q) => (q && q[0] !== null ? (q as Vec3) : null)) : []);
        const dir = camera.position.clone().sub(new THREE.Vector3(...tgt())).normalize();
        const d = fit(sb.radius);
        look([sb.center[0] + dir.x * d, sb.center[1] + dir.y * d, sb.center[2] + dir.z * d], sb.center, [0, 0, 1]);
      },
      fromCamera: (cam) => { const v = cameraView(cam); if (v) look(v.position, v.target, v.up); },
    };
    if (!controls) return;
    api.current.home();
    return () => { api.current = null; };
  }, [api, camera, controls, ortho, size.width, size.height]);
  return null;
}

/** Zone bleue : scène plein cadre. Les contrôles vivent sur les bords (barre du haut, repère en bas à droite) ; aucun texte
 *  ne se superpose à la brindille au centre. Repère monde : Z vers le haut, grille métrique de 1 m. */
export function Viewport3D({ cameras, boxRef }: { cameras: CameraPose[]; boxRef: MutableRefObject<Rect | null> }) {
  const { t } = useTranslation();
  const [view, setView] = useState<ViewId>("perspective");
  const [ortho, setOrtho] = useState(false);
  const [visible, setVisible] = useState(true); // masquer la vue 3D libère le processeur graphique
  const [live, setLive] = useState(true); // « Direct » : la brindille suit le flux ; « Figé » : dernière image conservée
  const nav = useRef<NavApi | null>(null);
  const camIdx = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<StyleId>("classic");
  const [mode, setMode] = useState<DisplayMode>("both");
  const [trails, setTrails] = useState(true);
  const [bar, setBar] = useState(() => readFlag(PREF_VIEWBAR, true));  // barre reculable : repliée, elle ne laisse qu'un bouton et la scène est dégagée
  const toggleBar = () => setBar((b) => { writeFlag(PREF_VIEWBAR, !b); return !b; });
  const go = (id: ViewId) => { setView(id); nav.current?.view(id); };
  const nextCamera = () => { // pavé 0 : passe de caméra calibrée en caméra calibrée
    const cal = cameras.filter((c) => c.calibrated);
    if (!cal.length) return;
    nav.current?.fromCamera(cal[camIdx.current++ % cal.length]!);
  };
  const onKey = (e: ReactKeyboardEvent) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const a = navKey(e.code, e.ctrlKey);
    if (!a) return;
    e.preventDefault();
    if (a.type === "view") go(a.id);
    else if (a.type === "ortho") setOrtho((o) => !o);
    else if (a.type === "orbit") nav.current?.orbit(a.az, a.el);
    else if (a.type === "zoom") nav.current?.zoom(a.factor);
    else if (a.type === "frame") nav.current?.frame();
    else if (a.type === "home") go("perspective");
    else nextCamera();
  };
  const showSkeleton = mode !== "cameras" && mode !== "calibration";
  const showCams = mode !== "skeleton";
  return (
    <div ref={box} tabIndex={0} onKeyDown={onKey} onMouseEnter={() => box.current?.focus({ preventScroll: true })} aria-label={t("viewport.shortcuts")} className="relative h-full w-full overflow-hidden bg-[#0b0b10] outline-none">
      {!visible ? (
        <div className="flex h-full items-center justify-center"><button className="flex items-center gap-2 rounded-ctl border border-line px-4 py-2" onClick={() => setVisible(true)}><Eye size={16} aria-hidden />{t("viewport.show")}</button></div>
      ) : (
      <Canvas frameloop={live ? "always" : "demand"} dpr={[1, 2]}>
        {ortho
          ? <OrthographicCamera key="o" makeDefault near={0.05} far={100} zoom={140} up={[0, 0, 1]} position={[3, -3, 2.6]} />
          : <PerspectiveCamera key="p" makeDefault fov={45} near={0.05} far={100} up={[0, 0, 1]} position={[3, -3, 2.6]} />}
        <color attach="background" args={["#0b0b10"]} />
        <ambientLight intensity={0.7} /><directionalLight position={[3, -2, 5]} intensity={1.1} />
        <Grid args={[12, 12]} cellSize={1} cellThickness={0.6} sectionSize={5} sectionThickness={1} cellColor="#262632" sectionColor="#6d5bd0"
          rotation={[Math.PI / 2, 0, 0]} fadeDistance={14} infiniteGrid />
        <axesHelper args={[1]} />
        {showSkeleton && <Skeleton style={style} boxRef={boxRef} trails={trails} frozen={!live} />}
        {showCams && cameras.map((c) => <CameraRig key={c.id} cam={c} frustum />)}
        <OrbitControls key={ortho ? "oc" : "pc"} makeDefault target={TARGET} enableDamping mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN }} maxPolarAngle={Math.PI} />
        <NavBridge api={nav} ortho={ortho} />
        <GizmoHelper alignment="bottom-right" margin={[72, 72]}><GizmoViewport axisColors={["#ff5a78", "#3ddc97", "#a78bfa"]} labelColor="#0d0d11" /></GizmoHelper>
      </Canvas>
      )}

      {/* Barre du haut : vues, modes, styles. Alignée à droite avec 400 px réservés à gauche : le coin haut-gauche appartient à la fenêtre vidéo. */}
      <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-end pe-3 ps-[400px]">
        {!bar ? (
          <button type="button" aria-expanded={false} aria-label={t("viewport.barShow")} title={t("viewport.barShow")} onClick={toggleBar}
            className="pointer-events-auto flex items-center gap-1.5 rounded-2xl border border-line bg-s1/85 px-3 py-2 text-xs text-mute backdrop-blur hover:text-fg"><SlidersHorizontal size={14} aria-hidden />{t("viewport.barShort")}</button>
        ) : (
        <div role="toolbar" aria-label="viewport" className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-2xl border border-line bg-s1/85 p-1 text-xs backdrop-blur">
          <button aria-label={live ? t("viewport.freeze") : t("viewport.resume")} title={live ? t("viewport.freeze") : t("viewport.resume")} aria-pressed={!live} onClick={() => setLive((l) => !l)} className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 ${live ? "text-ok" : "bg-warn text-bg"}`}>{live ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}{live ? t("viewport.live") : t("viewport.frozen")}</button>
          <button aria-label={t("viewport.hide")} title={t("viewport.hide")} onClick={() => setVisible(false)} className="rounded-xl px-2.5 py-1.5 text-mute hover:text-fg"><EyeOff size={14} aria-hidden /></button>
          <span className="mx-1 h-4 w-px bg-line" />
          {AXIS_VIEWS.map((v) => <button key={v} aria-pressed={view === v} onClick={() => go(v)} className={`rounded-xl px-2.5 py-1.5 ${view === v ? "bg-accent text-bg" : "text-mute hover:text-fg"}`}>{t(`viewport.views.${v}`)}</button>)}
          <button aria-pressed={ortho} title={t("viewport.ortho")} onClick={() => setOrtho((o) => !o)} className={`flex items-center gap-1 rounded-xl px-2.5 py-1.5 ${ortho ? "bg-accent text-bg" : "text-mute hover:text-fg"}`}><Box size={14} aria-hidden />{ortho ? t("viewport.views.orthographic") : t("viewport.views.perspective")}</button>
          <button aria-label={t("viewport.fromCamera")} title={t("viewport.fromCamera")} onClick={nextCamera} className="rounded-xl px-2.5 py-1.5 text-mute hover:text-fg"><CamIcon size={14} aria-hidden /></button>
          <button aria-label={t("viewport.reset")} title={t("viewport.reset")} onClick={() => go("perspective")} className="rounded-xl px-2.5 py-1.5 text-mute hover:text-fg"><RotateCcw size={14} aria-hidden /></button>
          <span className="mx-1 h-4 w-px bg-line" />
          <select aria-label="mode" value={mode} onChange={(e) => setMode(e.target.value as DisplayMode)} className="rounded-xl bg-s2 px-2 py-1.5">
            {(["skeleton", "cameras", "both", "spatial", "calibration"] as DisplayMode[]).map((m) => <option key={m} value={m}>{t(`viewport.modes.${m}`)}</option>)}
          </select>
          <select aria-label="style" value={style} onChange={(e) => setStyle(e.target.value as StyleId)} className="rounded-xl bg-s2 px-2 py-1.5">
            {(Object.keys(STYLES) as StyleId[]).map((s) => <option key={s} value={s}>{t(`viewport.styles.${s}`)}</option>)}
          </select>
          <label className="flex items-center gap-1 px-1 text-mute"><input type="checkbox" checked={trails} onChange={(e) => setTrails(e.target.checked)} />{t("viewport.trails")}</label>
          <span className="mx-1 h-4 w-px bg-line" />
          <button type="button" aria-expanded aria-label={t("viewport.barHide")} title={t("viewport.barHide")} onClick={toggleBar} className="rounded-xl px-2.5 py-1.5 text-mute hover:text-fg"><ChevronUp size={14} aria-hidden /></button>
        </div>
        )}
      </div>
      {/* Légende gauche/droite : coin bas-gauche, hors de la zone centrale de la brindille. */}
      <div className="pointer-events-none absolute bottom-3 start-3 flex gap-3 rounded-xl bg-s1/80 px-3 py-1.5 text-[11px] backdrop-blur">
        <span><i className="me-1 inline-block h-2 w-2 rounded-full" style={{ background: STYLES[style].colors.left }} />{t("viewport.left")}</span>
        <span><i className="me-1 inline-block h-2 w-2 rounded-full" style={{ background: STYLES[style].colors.right }} />{t("viewport.right")}</span>
      </div>
    </div>
  );
}
