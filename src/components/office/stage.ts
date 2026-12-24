// The 3D office. It draws the people it is given and decides nothing about the run: who works, waits or
// carries what comes from src/lib/runs/office.ts, and where things stand from src/lib/runs/floor.ts.
// Loaded only when someone opens the office.

import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import {
  ALL_SEATS,
  BOARD,
  BOARD_AT,
  BREAK_SPOTS,
  deskAt,
  FLOOR,
  GARDEN,
  isGarden,
  KITCHEN,
  KITCHEN_TABLES,
  placesFor,
  route,
  RUGS,
  visitSpot,
  WALLS,
  type Point,
  type Spot,
} from "@/lib/runs/floor";
import type { Handover, Mood, Office } from "@/lib/runs/office";
import { BODIES, lookOf } from "./cast";

type Clip = "Idle" | "Walk" | "Wave" | "Sit" | "Type" | "Coffee" | "Talk" | "Carry";
type Model = { scene: T.Object3D; clips: Map<string, T.AnimationClip> };
type Task = { spot: Spot; carry: boolean; pause: number; delay: number };

const SPEED = 2.4; // metres a second, a brisk walk
const LATE = 5; // seconds behind the run after which a person jumps to where they should be
const PAUSE = 0.9; // at someone's desk

export type StageOptions = {
  canvas: HTMLCanvasElement;
  /** Where the names are written; the stage only moves them. */
  labelOf: (id: string) => HTMLElement | null;
  onPick: (id: string) => void;
  /** The device cannot keep up, even with the simplest drawing. */
  onSlow: () => void;
};

const paint = (geometry: T.BufferGeometry, color: string) => {
  const c = new T.Color(color);
  const n = geometry.attributes.position.count;
  const data = new Uint16Array(n * 4);
  for (let i = 0; i < n; i++) data.set([c.r * 65535, c.g * 65535, c.b * 65535, 65535], i * 4);
  geometry.setAttribute("color", new T.BufferAttribute(data, 4, true));
  geometry.deleteAttribute("uv");
  geometry.deleteAttribute("normal");
  return geometry;
};
const box = (color: string, w: number, h: number, d: number, x: number, y: number, z: number, turn = 0) =>
  paint(new T.BoxGeometry(w, h, d), color).applyMatrix4(new T.Matrix4().makeRotationX(turn)).translate(x, y, z);

class Actor {
  readonly group = new T.Group();
  readonly page: T.Mesh;
  readonly cup: T.Mesh;
  at: Spot;
  home: Spot;
  mood: Mood = "break";
  queue: Task[] = [];
  private task: Task | null = null;
  private path: Point[] = [];
  private speed = SPEED;
  private wait = 0;
  private carryHome = false;
  private clip: Clip | null = null;
  private readonly mixer: T.AnimationMixer;
  private readonly actions = new Map<string, T.AnimationAction>();
  private readonly hand: T.Object3D | undefined;
  private readonly geometry: T.BufferGeometry;
  private clock: number;

  constructor(
    readonly id: string,
    model: Model,
    material: T.Material,
    props: { page: T.BufferGeometry; cup: T.BufferGeometry; pick: T.BufferGeometry; blob: T.Mesh | null },
    spot: Spot,
    private readonly seed: number,
  ) {
    this.at = this.home = spot;
    this.clock = seed * 1.7;
    const body = clone(model.scene);
    const mesh = body.getObjectByProperty("isSkinnedMesh", true) as T.SkinnedMesh;
    // The same shape for everyone with this body; only the colours are each person's own.
    const { paint: colors } = lookOf(id);
    const names = mesh.userData.materials as string[];
    const palette = names.map((n) => new T.Color(colors[n] ?? DEFAULTS[n] ?? "#888888"));
    this.geometry = new T.BufferGeometry();
    for (const k of ["position", "skinIndex", "skinWeight"]) this.geometry.setAttribute(k, mesh.geometry.attributes[k]);
    this.geometry.setIndex(mesh.geometry.index);
    const mat = mesh.geometry.attributes._mat;
    const data = new Float32Array(mat.count * 3);
    for (let i = 0; i < mat.count; i++) palette[mat.getX(i)].toArray(data, i * 3);
    this.geometry.setAttribute("color", new T.BufferAttribute(data, 3));
    mesh.geometry = this.geometry;
    mesh.material = material;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    this.group.add(body);
    this.hand = body.getObjectByName("Middle1R");

    this.page = new T.Mesh(props.page, material);
    this.page.position.set(0, 1.09, 0.44);
    this.page.rotation.x = 0.35;
    this.cup = new T.Mesh(props.cup, material);
    const pick = new T.Mesh(props.pick);
    pick.position.y = 0.9;
    pick.visible = false;
    pick.userData.pick = id;
    this.group.add(this.page, this.cup, pick);
    if (props.blob) this.group.add(props.blob);

    this.mixer = new T.AnimationMixer(body);
    for (const [name, clip] of model.clips) this.actions.set(name, this.mixer.clipAction(clip));
    this.jump();
  }

  get busy(): boolean {
    return this.path.length > 0 || this.wait > 0 || this.queue.length > 0 || this.at !== this.home;
  }

  // Seconds until this person is where the run says.
  get behind(): number {
    let left = this.wait;
    let from = this.task && this.path.length ? this.task.spot : this.at;
    if (this.path.length) left += length(this.group.position, this.path) / this.speed;
    for (const t of this.queue) {
      left += length(from, route(from, t.spot)) / SPEED + t.pause;
      from = t.spot;
    }
    return left;
  }

  // Straight to where they should be, with nothing left to do on the way.
  jump() {
    this.queue = [];
    this.path = [];
    this.task = null;
    this.wait = 0;
    this.carryHome = false;
    this.at = this.home;
    this.group.position.set(this.at.x, 0, this.at.z);
    this.group.rotation.y = this.at.face;
    this.rest(true);
  }

  visit(spot: Spot, fetch: boolean, delay: number) {
    this.queue.push({ spot, carry: !fetch, pause: PAUSE, delay });
    this.carryHome = fetch;
  }

  private go(task: Task) {
    this.task = task;
    this.path = route(this.at, task.spot);
    // A long way is walked faster, so that nobody is late for work.
    this.speed = Math.min(4.2, Math.max(SPEED, length(this.group.position, this.path) / 4));
    this.play(task.carry ? "Carry" : "Walk", this.speed / 1.45);
    this.page.visible = task.carry;
    this.cup.visible = false;
  }

  private rest(now = false) {
    const { act } = this.at;
    let clip: Clip = "Idle";
    if (this.mood === "asking") clip = "Wave";
    else if (act === "desk") clip = this.mood === "working" ? "Type" : "Sit";
    else if (act === "coffee") clip = "Coffee";
    // Two people talking take turns.
    else if (act === "talk") clip = Math.floor(this.clock / 5 + (this.at.face > 0 ? 0 : 1)) % 2 ? "Talk" : "Idle";
    this.play(clip, 1, now);
    this.page.visible = false;
    this.cup.visible = clip === "Coffee";
  }

  private play(name: Clip, scale: number, now = false) {
    const next = this.actions.get(name)!;
    next.timeScale = scale;
    if (this.clip === name) return;
    const prev = this.clip && this.actions.get(this.clip);
    next.reset().play();
    // Not everyone types or drinks in the same rhythm.
    next.time = (this.seed * 0.37 * next.getClip().duration) % next.getClip().duration;
    if (prev && !now) prev.crossFadeTo(next, 0.3, false);
    else prev?.stop();
    this.clip = name;
  }

  update(dt: number) {
    this.clock += dt;
    if (this.path.length) {
      let step = this.speed * dt;
      const p = this.group.position;
      while (step > 0 && this.path.length) {
        const to = this.path[0];
        const dx = to.x - p.x;
        const dz = to.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.01) this.turn(Math.atan2(dx, dz), dt);
        if (d <= step) {
          p.set(to.x, 0, to.z);
          this.path.shift();
        } else p.set(p.x + (dx / d) * step, 0, p.z + (dz / d) * step);
        step -= d;
      }
      if (!this.path.length) {
        this.at = this.task!.spot;
        this.wait = this.task!.pause;
        this.task = null;
        this.play(this.wait ? "Talk" : "Idle", 1);
      }
    } else if (this.wait > 0) {
      this.wait -= dt;
      this.turn(this.at.face, dt);
    } else if (this.queue.length) {
      const next = this.queue[0];
      if (next.delay > 0) {
        next.delay -= dt;
        this.rest();
      } else this.go(this.queue.shift()!);
    } else if (this.at !== this.home) {
      this.go({ spot: this.home, carry: this.carryHome, pause: 0, delay: 0 });
      this.carryHome = false;
    } else {
      this.turn(this.at.face, dt);
      this.rest();
    }
    this.mixer.update(dt);
    if (this.cup.visible && this.hand) {
      this.group.updateMatrixWorld(true);
      this.hand.getWorldPosition(this.cup.position);
      this.group.worldToLocal(this.cup.position);
    }
  }

  private turn(to: number, dt: number) {
    const now = this.group.rotation.y;
    const d = Math.atan2(Math.sin(to - now), Math.cos(to - now));
    this.group.rotation.y = now + d * Math.min(1, dt * 10);
  }

  // How high the name is written.
  get top(): number {
    return this.at.act === "desk" && !this.path.length && this.mood !== "asking" && this.at === this.home ? 1.62 : 2.02;
  }

  dispose() {
    this.mixer.stopAllAction();
    this.geometry.dispose();
  }
}

// Colours of the small parts no role changes.
const DEFAULTS: Record<string, string> = { White: "#f3f1ec", Black: "#20242c", Grey: "#5d6470", Eye: "#1c1a1a", Brown: "#3a2418", Eyebrows: "#3a2a22" };

function length(from: Point, path: Point[]): number {
  let n = 0;
  let at = from;
  for (const p of path) {
    n += Math.hypot(p.x - at.x, p.z - at.z);
    at = p;
  }
  return n;
}

export class Stage {
  private speed = 1;
  private readonly renderer: T.WebGLRenderer;
  private readonly scene = new T.Scene();
  private readonly camera = new T.PerspectiveCamera(26, 1, 1, 120);
  private readonly controls: OrbitControls;
  private readonly sun = new T.DirectionalLight("#fff3df", 2.7);
  private readonly actors = new Map<string, Actor>();
  private readonly material = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private readonly props = {
    page: box("#ffffff", 0.3, 0.015, 0.4, 0, 0, 0),
    cup: paint(new T.CylinderGeometry(0.05, 0.04, 0.1, 10), "#ffffff").translate(0, 0.03, 0.02),
    pick: new T.CapsuleGeometry(0.42, 1.1, 2, 8),
  };
  private readonly blobGeometry = new T.CircleGeometry(0.4, 20);
  private readonly blobMaterial = new T.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.16, depthWrite: false });
  private readonly report = new T.Group();
  private readonly marker: T.Mesh;
  private readonly watcher: IntersectionObserver;
  private readonly sizer: ResizeObserver;
  private readonly simple = window.matchMedia("(pointer: coarse)").matches;
  private readonly abort = new AbortController();
  private frame = 0;
  private last = 0;
  private visible = false;
  private stroll = 6;
  private slow = { frames: 0, time: 0, level: 0 };
  private selected: string | null = null;
  private labelled = 0;
  private readonly raised = new Map<string, number>();

  static async create(options: StageOptions): Promise<Stage> {
    const loader = new GLTFLoader();
    const [furniture, ...bodies] = await Promise.all(["furniture", ...BODIES].map((n) => loader.loadAsync(`/office/${n}.glb`)));
    const models = new Map<string, Model>(BODIES.map((n, i) => [n, { scene: bodies[i].scene, clips: new Map(bodies[i].animations.map((a) => [a.name, a])) }]));
    return new Stage(options, furniture.scene, models);
  }

  private constructor(
    private readonly options: StageOptions,
    furniture: T.Object3D,
    private readonly models: Map<string, Model>,
  ) {
    const { canvas } = options;
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.simple ? 1.5 : 2));
    this.renderer.shadowMap.enabled = !this.simple;
    this.renderer.shadowMap.type = T.PCFShadowMap;

    this.scene.add(new T.HemisphereLight("#ffffff", "#b8a990", 2.2));
    this.sun.position.set(6, 13, 8);
    this.sun.castShadow = !this.simple;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -11, right: 11, top: 10, bottom: -10, near: 1, far: 32 });
    this.sun.shadow.bias = -0.0008;
    this.scene.add(this.sun);
    this.build(furniture);

    this.marker = new T.Mesh(new T.RingGeometry(0.42, 0.52, 32), new T.MeshBasicMaterial({ color: "#f5ef42", side: T.DoubleSide }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.visible = false;
    this.scene.add(this.marker);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.minPolarAngle = 0.35;
    this.controls.maxPolarAngle = 1.25;
    this.controls.enableZoom = false;
    // The page keeps scrolling over the office: a swipe up or down is the page's, and the wheel zooms only
    // after a click in the office.
    canvas.style.touchAction = "pan-y";
    const on = <K extends keyof HTMLElementEventMap>(type: K, f: (e: HTMLElementEventMap[K]) => void) => canvas.addEventListener(type, f, { signal: this.abort.signal });
    let down = { x: 0, y: 0 };
    on("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY };
      this.controls.enableZoom = true;
    });
    on("pointerleave", (e) => {
      if (e.pointerType === "mouse") this.controls.enableZoom = false;
    });
    on("pointerup", (e) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) this.pick(e);
    });
    document.addEventListener("visibilitychange", () => this.wake(), { signal: this.abort.signal });
    this.watcher = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      this.wake();
    });
    this.watcher.observe(canvas);
    this.sizer = new ResizeObserver(() => this.resize());
    this.sizer.observe(canvas.parentElement!);
    this.resize();
    this.resetView();
  }

  // Everything that never moves is one shape, drawn in one go.
  private build(furniture: T.Object3D) {
    const parts: T.BufferGeometry[] = [];
    const put = (name: string, x: number, z: number, turn = 0, y = 0) => {
      const g = (furniture.getObjectByName(name) as T.Mesh).geometry.clone();
      for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "color") g.deleteAttribute(k);
      parts.push(g.applyMatrix4(new T.Matrix4().makeRotationY(turn)).translate(x, y, z));
    };
    parts.push(box("#cbb492", FLOOR.w, 0.2, FLOOR.d, FLOOR.x, -0.1, FLOOR.z));
    const colors = { marketing: "#7fb0aa", sales: "#c99a97", bizdev: "#8d9cc4", front: "#d8c49b" };
    for (const [k, r] of Object.entries(RUGS)) parts.push(box(colors[k as keyof typeof colors], r.w, 0.02, r.d, r.x, 0.005, r.z));
    parts.push(box("#e6e1d6", KITCHEN.w - 0.1, 0.02, KITCHEN.d, KITCHEN.x, 0.004, KITCHEN.z));
    parts.push(box("#86a86a", GARDEN.w, 0.04, GARDEN.d, GARDEN.x, 0.004, GARDEN.z));
    for (const w of WALLS) parts.push(w.glass ? box("#a9c7c9", w.w, 0.5, w.d, w.x, 0.25, w.z) : box("#fbfaf7", w.w, w.w > 10 || w.d > 10 ? 1.25 : 0.95, w.d, w.x, w.w > 10 || w.d > 10 ? 0.625 : 0.475, w.z));

    for (const s of ALL_SEATS) {
      const d = deskAt(s);
      put("desk", d.x, d.z, Math.PI);
      // The model shows its display on the side the person sits, so it is not turned.
      put("computerScreen", d.x, d.z + 0.14, 0, 0.77);
      put("computerKeyboard", d.x, d.z - 0.17, 0, 0.77);
      put("chairDesk", s.x, s.z, Math.PI);
    }
    for (const t of KITCHEN_TABLES) put("tableRound", t.x, t.z);
    // Along the kitchen wall, facing the room.
    const side = Math.PI / 2;
    put("kitchenFridge", -8.62, 1.0, side);
    put("kitchenCabinetDrawer", -8.62, 1.87, side);
    put("kitchenSink", -8.55, 2.74, side);
    put("kitchenCabinet", -8.55, 3.6, side);
    put("kitchenCoffeeMachine", -8.6, 3.1, side, 0.92);
    put("loungeSofa", -7.9, 5.35, Math.PI * 0.75);
    put("lampRoundFloor", -8.6, 4.6);
    put("trashcan", -4.0, 5.6);
    put("bookcaseOpen", -8.3, -6.35);
    put("bookcaseOpen", 5.3, -6.35);
    put("pottedPlant", -8.6, -1.6);
    put("pottedPlant", 8.6, -1.65);
    put("pottedPlant", -3.1, 5.5);
    put("pottedPlant", 3.7, 5.5);
    put("bench", 9.0 - 0.3, 2.45, -Math.PI / 2);
    put("bench", 7.2, 5.75, Math.PI);

    for (const [x, z, h] of [[4.75, 5.6, 1], [8.55, 0.75, 1.15], [8.6, 5.7, 0.85]]) {
      parts.push(paint(new T.CylinderGeometry(0.07, 0.1, 0.9 * h, 6), "#8a6242").translate(x, 0.45 * h, z));
      for (const [dx, y, r] of [[0, 1.25, 0.55], [0.2, 1.65, 0.4], [-0.18, 1.6, 0.36]])
        parts.push(this.ball(r * h, "#5f9a5c").translate(x + dx, y * h, z));
    }

    // The report board, and the sheet that appears on it.
    const b = BOARD_AT;
    parts.push(box("#ffffff", b.w, 0.9, 0.05, b.x, 1.25, b.z), box("#4a4f57", b.w + 0.08, 0.98, 0.04, b.x, 1.25, b.z - 0.02));
    for (const dx of [-0.6, 0.6]) parts.push(box("#4a4f57", 0.05, 0.85, 0.05, b.x + dx, 0.4, b.z - 0.02));
    const sheet = [box("#f5ef42", 0.5, 0.66, 0.02, b.x, 1.26, b.z + 0.04), box("#26282c", 0.36, 0.05, 0.01, b.x, 1.48, b.z + 0.056)];
    for (const [i, w] of [0.36, 0.28, 0.34, 0.2].entries()) sheet.push(box("#7c7830", w, 0.025, 0.01, b.x - (0.36 - w) / 2, 1.38 - i * 0.08, b.z + 0.056));
    const page = new T.Mesh(merge(sheet), this.material);
    page.userData.pick = "board";
    this.report.add(page);
    this.report.visible = false;
    this.scene.add(this.report);

    const all = new T.Mesh(merge(parts), this.material);
    all.castShadow = all.receiveShadow = true;
    this.scene.add(all);
  }

  private ball(r: number, color: string): T.BufferGeometry {
    const g = new T.IcosahedronGeometry(r, 1);
    g.setIndex([...Array(g.attributes.position.count).keys()]);
    return paint(g, color);
  }

  // Puts the office in the state given. People walk there, carrying what was passed on, unless `jump` is
  // set or they are too far behind.
  show(office: Office, o: { walks?: Handover[]; jump?: boolean; fromBreak?: boolean } = {}) {
    const desks = placesFor(office.people.map((p) => p.id));
    const jump = o.jump || !this.frame;
    const here = new Set(office.people.map((p) => p.id));
    for (const [id, a] of this.actors)
      if (!here.has(id)) {
        this.scene.remove(a.group);
        a.dispose();
        this.actors.delete(id);
      }
    const taken = new Set([...this.actors.values()].map((a) => a.home));
    // From the start of the list with a jump of seven, so that a small team is in both places.
    let next = 0;
    const freeSpot = () => {
      for (let n = 0; n < BREAK_SPOTS.length; n++) {
        const s = BREAK_SPOTS[(next = (next + 7) % BREAK_SPOTS.length)];
        if (!taken.has(s)) {
          taken.add(s);
          return s;
        }
      }
      return BREAK_SPOTS[0];
    };
    for (const [i, p] of office.people.entries()) {
      const desk = desks.get(p.id)!;
      let actor = this.actors.get(p.id);
      const known = actor;
      const spot = p.place === "desk" ? desk : p.place === "front" ? { ...visitSpot(desk), face: 0.5 } : known && BREAK_SPOTS.includes(known.home) ? known.home : freeSpot();
      if (!actor) {
        const blob = this.simple ? new T.Mesh(this.blobGeometry, this.blobMaterial) : null;
        blob?.rotation.set(-Math.PI / 2, 0, 0);
        blob?.position.set(0, 0.03, 0);
        const start = o.fromBreak && p.place !== "break" ? freeSpot() : spot;
        actor = new Actor(p.id, this.models.get(lookOf(p.id).body)!, this.material, { ...this.props, blob }, start, i);
        this.actors.set(p.id, actor);
        this.scene.add(actor.group);
      }
      const asked = (o.walks ?? []).some((w) => w.who === p.id);
      if (known && !jump && (asked || known.home !== spot) && known.behind > LATE) known.jump();
      // The same place is the same object, or the person would walk to where they already are.
      if (!(p.place === "front" && known?.mood === "asking")) actor.home = spot;
      actor.mood = p.mood;
      if (jump && known) actor.jump();
    }
    const visitors = new Map<string, number>();
    if (!jump)
      for (const w of o.walks ?? []) {
        const actor = this.actors.get(w.who);
        const target = this.actors.get(w.to);
        if (!actor || (w.to !== "board" && !target)) continue;
        const n = visitors.get(w.to) ?? 0;
        visitors.set(w.to, n + 1);
        const spot = target ? visitSpot(BREAK_SPOTS.includes(target.home) ? target.home : desks.get(w.to)!) : BOARD;
        // Several visitors come one after another and stand side by side.
        actor.visit({ ...spot, z: spot.z + (n % 3) * 0.5 }, w.fetch, n * 0.5);
      }
    this.report.visible = office.report;
    if (!this.running) this.render(0);
  }

  /** 1 is real time, 0 stands still; a replay can run faster. */
  setSpeed(speed: number) {
    this.speed = speed;
  }

  select(id: string | null) {
    this.selected = id;
  }

  resetView() {
    const aspect = Math.max(0.6, this.camera.aspect);
    const far = 30.5 * Math.max(1, 1.75 / aspect);
    this.controls.target.set(0.25, 0, 0.35);
    this.camera.position.set(0.42, 0.72, 0.9).normalize().multiplyScalar(far).add(this.controls.target);
    this.controls.minDistance = 9;
    this.controls.maxDistance = far * 1.25;
    this.controls.update();
    this.render(0);
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement.parentElement!;
    if (!w || !h) return;
    const before = this.camera.aspect;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (Math.abs(before - this.camera.aspect) > 0.2) this.resetView();
    this.render(0);
  }

  private get running(): boolean {
    return this.visible && document.visibilityState === "visible";
  }

  private wake() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (!this.running) return;
    // Whatever happened meanwhile is in the past: everyone is where they should be now.
    for (const a of this.actors.values()) if (this.last && performance.now() - this.last > LATE * 1000) a.jump();
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const gone = now - this.last;
    if (this.simple && gone < 30) return;
    this.last = now;
    this.measure(gone);
    const dt = Math.min(0.1, gone / 1000) * this.speed;
    for (const a of this.actors.values()) a.update(dt);
    this.wander(dt);
    this.render(gone);
  };

  // Now and then someone goes from the kitchen to the garden, and someone else the other way.
  private wander(dt: number) {
    this.stroll -= dt;
    if (this.stroll > 0) return;
    this.stroll = 5 + Math.random() * 5;
    const idle = [...this.actors.values()].filter((a) => !a.busy && BREAK_SPOTS.includes(a.home));
    const one = idle[Math.floor(Math.random() * idle.length)];
    if (!one) return;
    const taken = new Set([...this.actors.values()].map((a) => a.home));
    const other = idle.filter((a) => isGarden(a.home) !== isGarden(one.home));
    const free = BREAK_SPOTS.filter((s) => !taken.has(s) && isGarden(s) !== isGarden(one.home));
    if (free.length && (Math.random() < 0.5 || !other.length)) one.home = free[Math.floor(Math.random() * free.length)];
    else if (other.length) {
      const two = other[Math.floor(Math.random() * other.length)];
      [one.home, two.home] = [two.home, one.home];
    }
  }

  // Draws less when the device cannot keep up: first without shadows and with fewer pixels, then it says so.
  private measure(ms: number) {
    const s = this.slow;
    s.frames++;
    s.time += ms;
    if (s.time < 3000) return;
    const average = s.time / s.frames;
    s.frames = s.time = 0;
    if (average < 45 || s.level > 1) return;
    s.level++;
    if (s.level === 1) {
      this.renderer.setPixelRatio(1);
      this.sun.castShadow = false;
      this.resize();
    } else this.options.onSlow();
  }

  private render(ms: number) {
    this.controls.update();
    const chosen = this.selected ? this.actors.get(this.selected) : undefined;
    this.marker.visible = !!chosen;
    if (chosen) this.marker.position.set(chosen.group.position.x, 0.035, chosen.group.position.z);
    this.renderer.render(this.scene, this.camera);
    this.writeNames(ms);
  }

  // Names follow their people. Where two would cover each other, the one that matters more is kept.
  private writeNames(ms: number) {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    this.labelled -= ms;
    const sort = this.labelled <= 0;
    if (sort) this.labelled = 250;
    const rank = (a: Actor) => (a.id === this.selected ? 9 : { asking: 8, failed: 7, working: 6, briefed: 5, ready: 4, done: 3, stopped: 2, break: 1 }[a.mood]);
    const kept: { x: number; y: number; w: number; h: number }[] = [];
    const list = [...this.actors.values()];
    if (sort) list.sort((a, b) => rank(b) - rank(a));
    const at = new T.Vector3();
    for (const a of list) {
      const el = this.options.labelOf(a.id);
      if (!el) continue;
      at.set(a.group.position.x, a.top, a.group.position.z).project(this.camera);
      const x = ((at.x + 1) / 2) * w;
      const y = ((1 - at.y) / 2) * h;
      const place = (up: number) => (el.style.transform = `translate(${x.toFixed(1)}px, ${(y - up).toFixed(1)}px) translate(-50%, -100%)`);
      place(this.raised.get(a.id) ?? 0);
      if (!sort) continue;
      const box = { x, y, w: el.offsetWidth, h: el.offsetHeight };
      const covered = () => kept.some((k) => Math.abs(k.x - x) < (k.w + box.w) / 2 && Math.abs(k.y - box.y) < (k.h + box.h) / 2);
      // The names of people who work, failed or ask are always there: a little higher when in the way.
      const lift = rank(a) >= 6 ? 3 : 0;
      for (let n = 0; n < lift && covered(); n++) box.y -= box.h + 2;
      this.raised.set(a.id, y - box.y);
      place(y - box.y);
      const hidden = !lift && covered();
      if (!hidden) kept.push(box);
      el.style.opacity = hidden ? "0" : "1";
      el.style.pointerEvents = hidden ? "none" : "auto";
    }
  }

  private pick(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    const targets = [...this.actors.values()].map((a) => a.group.children.find((c) => c.userData.pick)!);
    if (this.report.visible) targets.push(this.report.children[0]);
    const hit = ray.intersectObjects(targets, false)[0];
    if (hit) this.options.onPick(hit.object.userData.pick as string);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.abort.abort();
    this.watcher.disconnect();
    this.sizer.disconnect();
    this.controls.dispose();
    for (const a of this.actors.values()) a.dispose();
    this.scene.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose();
        (o.material as T.Material).dispose();
      }
    });
    this.renderer.dispose();
  }
}

function merge(parts: T.BufferGeometry[]): T.BufferGeometry {
  const all = mergeGeometries(parts);
  if (!all) throw new Error("office: the furniture could not be joined");
  parts.forEach((p) => p.dispose());
  return all;
}
