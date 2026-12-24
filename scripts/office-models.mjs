// Makes the files in public/office from the original model packs (see public/office/LICENSES.md for
// where they come from). Only needed when a model or a movement changes:
//   node scripts/office-models.mjs <folder with men/, women/ and furn/Models/>
// Each character becomes one mesh with a material number per vertex, so the page can colour it for a
// role and draw it in one go. Sitting, typing, coffee, talking and carrying are posed here, because the
// packs have no such movement.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MeshoptSimplifier } from "meshoptimizer";
import * as T from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

const packs = process.argv[2];
if (!packs) throw new Error("usage: node scripts/office-models.mjs <packs folder>");
const OUT = "public/office";

// What the loaders and the exporter expect from a browser.
globalThis.self ??= globalThis;
globalThis.ProgressEvent ??= class extends Event {};
globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
};

const BODIES = {
  "m-suit": { file: "men/Suit" },
  "m-tee": { file: "men/Casual_2" },
  // The hoodie comes with shorts: it borrows the other man's trousers.
  "m-hoodie": { file: "men/Hoodie", legs: "men/Casual_2" },
  "f-suit": { file: "women/Suit" },
  "f-dress": { file: "women/Formal" },
  "f-tee": { file: "women/Casual" },
};
const FURNITURE = [
  "desk", "chairDesk", "computerScreen", "computerKeyboard", "laptop", "bookcaseOpen", "books", "pottedPlant", "plantSmall1",
  "loungeSofa", "tableCoffee", "tableRound", "kitchenCoffeeMachine", "kitchenCabinet", "kitchenCabinetDrawer", "kitchenSink",
  "kitchenFridge", "bench", "lampRoundFloor", "trashcan",
];
// Share of the triangles to keep: hands and hair have far more than an office seen from above needs.
const KEEP = { Body: 0.42, Head: 0.5, Feet: 0.45, Legs: 0.7 };

const load = async (file) => {
  const data = readFileSync(join(packs, `${file}.gltf`), "utf8");
  return new GLTFLoader().parseAsync(data, "");
};
const save = async (name, input, animations = []) => {
  const buffer = await new GLTFExporter().parseAsync(input, { binary: true, animations, onlyVisible: false });
  writeFileSync(join(OUT, `${name}.glb`), Buffer.from(buffer));
  console.log(name, `${Math.round(buffer.byteLength / 1024)} KB`);
};

// ---- characters ----

const partOf = (mesh) => /_(Body|Head|Feet|Legs)/.exec(`${mesh.name} ${mesh.parent?.name}`)?.[1];
const skinned = (scene) => {
  const out = [];
  scene.traverse((m) => m.isSkinnedMesh && partOf(m) && out.push(m));
  return out;
};

function mergeBody(meshes) {
  const materials = [];
  const position = [];
  const joints = [];
  const weights = [];
  const mat = [];
  const index = [];
  for (const m of meshes) {
    const name = m.material.name;
    if (!materials.includes(name)) materials.push(name);
    const g = new T.BufferGeometry();
    for (const k of ["position", "skinIndex", "skinWeight"]) g.setAttribute(k, m.geometry.attributes[k]);
    g.setIndex(m.geometry.index);
    // The pack has a vertex per corner for its flat look; the page shades flat by itself.
    const w = mergeVertices(g, 1e-4);
    const idx = new Uint32Array(w.index.array);
    const keep = KEEP[partOf(m)];
    const small = idx.length < 300; // eyes and brows stay as they are
    const [simple] = small
      ? [idx]
      : MeshoptSimplifier.simplify(idx, new Float32Array(w.attributes.position.array), 3, Math.floor((idx.length * keep) / 3) * 3, 0.03);
    const at = new Map();
    for (const i of simple) {
      if (!at.has(i)) {
        at.set(i, mat.length);
        const p = w.attributes.position;
        position.push(p.getX(i), p.getY(i), p.getZ(i));
        const s = w.attributes.skinIndex;
        joints.push(s.getX(i), s.getY(i), s.getZ(i), s.getW(i));
        const v = [0, 1, 2, 3].map((c) => Math.round(w.attributes.skinWeight.getComponent(i, c) * 255));
        v[v.indexOf(Math.max(...v))] += 255 - v.reduce((a, b) => a + b, 0);
        weights.push(...v);
        mat.push(materials.indexOf(name));
      }
      index.push(at.get(i));
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  g.setAttribute("skinIndex", new T.Uint8BufferAttribute(joints, 4));
  g.setAttribute("skinWeight", new T.Uint8BufferAttribute(weights, 4, true));
  g.setAttribute("_mat", new T.Uint8BufferAttribute(mat, 1));
  g.setIndex(new T.Uint16BufferAttribute(index, 1));
  return { geometry: g, materials };
}

const v3 = () => new T.Vector3();
const q4 = () => new T.Quaternion();
const dir = (x, y, z) => new T.Vector3(x, y, z);
function worldTurn(bone, q) {
  bone.parent.updateWorldMatrix(true, false);
  bone.quaternion.copy(bone.parent.getWorldQuaternion(q4()).invert().multiply(q));
}
// Turns a bone so that its end (a child bone, or a point in its own space) lies in a direction.
function aim(bone, end, to) {
  bone.updateWorldMatrix(true, true);
  const from = bone.getWorldPosition(v3());
  const tip = end.isVector3 ? end.clone().applyMatrix4(bone.matrixWorld) : end.getWorldPosition(v3());
  const q = q4().setFromUnitVectors(tip.sub(from).normalize(), to.clone().normalize());
  worldTurn(bone, q.multiply(bone.getWorldQuaternion(q4())));
  bone.updateWorldMatrix(true, true);
}
const arm = (B, side, upper, lower, hand) => {
  aim(B(`UpperArm${side}`), B(`LowerArm${side}`), upper);
  aim(B(`LowerArm${side}`), B(`Wrist${side}`), lower);
  if (hand) aim(B(`Wrist${side}`), B(`Middle1${side}`), hand);
};

function sit(scene, B) {
  const legs = ["L", "R"].map((s) => {
    const lower = B(`LowerLeg${s}`);
    const foot = B(`Foot${s}`);
    return { s, lower, foot, end: lower.worldToLocal(foot.getWorldPosition(v3())), turn: foot.getWorldQuaternion(q4()) };
  });
  const body = B("Body");
  const at = body.getWorldPosition(v3());
  at.y -= B("Hips").getWorldPosition(v3()).y - 0.56;
  body.position.copy(body.parent.worldToLocal(at));
  scene.updateMatrixWorld(true);
  for (const l of legs) {
    const x = l.s === "L" ? 1 : -1;
    aim(B(`UpperLeg${l.s}`), l.lower, dir(0.12 * x, -0.05, 1));
    aim(l.lower, l.end, dir(0, -1, 0.05));
    const end = l.lower.localToWorld(l.end.clone());
    l.foot.parent.updateWorldMatrix(true, false);
    l.foot.position.copy(l.foot.parent.worldToLocal(end));
    worldTurn(l.foot, l.turn);
  }
}

const wave = (t, n = 1, shift = 0) => Math.sin((t * n + shift) * Math.PI * 2);
const mix = (a, b, k) => a.clone().lerp(b, k);
// Every movement: the pack's clip it starts from, how long it lasts, and what is posed on top.
const MOVES = {
  Idle: { from: "Idle_Neutral", frames: 12 },
  Walk: { from: "Walk", frames: 14 },
  Wave: { from: "Wave", frames: 20 },
  Sit: {
    from: "Idle_Neutral", frames: 10,
    pose: (scene, B) => {
      sit(scene, B);
      for (const [s, x] of [["L", 1], ["R", -1]]) arm(B, s, dir(0.2 * x, -1, 0.34), dir(-0.42 * x, 0.12, 1), dir(-0.3 * x, -0.1, 1));
    },
  },
  Type: {
    from: "Idle_Neutral", frames: 12, seconds: 1.1,
    pose: (scene, B, t) => {
      sit(scene, B);
      for (const [s, x, shift] of [["L", 1, 0], ["R", -1, 0.5]]) {
        const up = wave(t, 3, shift) * 0.05;
        arm(B, s, dir(0.18 * x, -1, 0.42), dir(-0.22 * x + wave(t, 1, shift) * 0.05, 0.12 + up, 1), dir(0, -0.14 + up * 3, 1));
      }
    },
  },
  Coffee: {
    from: "Idle_Neutral", frames: 26, seconds: 7,
    pose: (scene, B, t) => {
      const k = T.MathUtils.smoothstep(t, 0.4, 0.52) - T.MathUtils.smoothstep(t, 0.66, 0.78);
      arm(B, "R", mix(dir(-0.2, -1, 0.1), dir(-0.45, -0.75, 0.55), k), mix(dir(0.2, 0.28, 1), dir(0.42, 1.25, 0.5), k), mix(dir(0.3, 0.1, 1), dir(0.75, 0.5, 0.2), k));
    },
  },
  Talk: {
    from: "Idle_Neutral", frames: 24, seconds: 4.4,
    pose: (scene, B, t) => {
      arm(B, "R", dir(-0.22, -1, 0.05 + wave(t) * 0.08), dir(0.1 + wave(t, 2) * 0.25, 0.75 + wave(t, 1, 0.2) * 0.3, 1), dir(-0.2, 0.35 + wave(t, 2, 0.1) * 0.2, 1));
      arm(B, "L", dir(0.2, -1, 0), dir(-0.3 + wave(t, 1, 0.4) * 0.15, 0.45 + wave(t, 2, 0.3) * 0.15, 1), dir(0.1, 0.2, 1));
    },
  },
  Carry: {
    from: "Walk", frames: 14,
    pose: (scene, B) => {
      for (const [s, x] of [["L", 1], ["R", -1]]) arm(B, s, dir(0.16 * x, -1, 0.2), dir(-0.2 * x, 0.2, 1), dir(-0.15 * x, 0.2, 1));
    },
  },
};
const MOVES_POSITION = /^(Body|Hips|Foot[LR])$/;

function bake(scene, clips, bones) {
  const B = (n) => bones.find((b) => b.name === n);
  const rest = bones.map((b) => ({ p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() }));
  const reset = () => bones.forEach((b, i) => (b.position.copy(rest[i].p), b.quaternion.copy(rest[i].q), b.scale.copy(rest[i].s)));
  const out = [];
  for (const [name, move] of Object.entries(MOVES)) {
    const clip = clips.find((c) => c.name.split("|").pop() === move.from);
    const seconds = move.seconds ?? clip.duration;
    const mixer = new T.AnimationMixer(scene);
    mixer.clipAction(clip).play();
    const times = [];
    const turns = bones.map(() => []);
    const places = bones.map(() => []);
    for (let f = 0; f <= move.frames; f++) {
      const t = f / move.frames;
      reset();
      // A posed movement keeps the clip's breathing, once around, so that it loops.
      mixer.setTime(t === 1 ? 0 : t * clip.duration);
      scene.updateMatrixWorld(true);
      move.pose?.(scene, B, t);
      times.push(t * seconds);
      bones.forEach((b, i) => {
        turns[i].push(...b.quaternion.toArray());
        places[i].push(...b.position.toArray());
      });
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
    const tracks = bones.flatMap((b, i) => [
      new T.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, turns[i]).optimize(),
      ...(MOVES_POSITION.test(b.name) ? [new T.VectorKeyframeTrack(`${b.name}.position`, times, places[i]).optimize()] : []),
    ]);
    out.push(new T.AnimationClip(name, seconds, tracks));
  }
  reset();
  return out;
}

async function character(name, { file, legs }) {
  const gltf = await load(file);
  let meshes = skinned(gltf.scene);
  if (legs) meshes = [...meshes.filter((m) => partOf(m) !== "Legs"), ...skinned((await load(legs)).scene).filter((m) => partOf(m) === "Legs")];
  const { skeleton, bindMatrix } = meshes[0];
  const names = (s) => s.bones.map((b) => b.name).join();
  for (const m of meshes) if (names(m.skeleton) !== names(skeleton)) throw new Error(`${file}: the skeletons differ`);
  const armature = gltf.scene.getObjectByName("CharacterArmature");
  const clips = bake(gltf.scene, gltf.animations, skeleton.bones);
  const { geometry, materials } = mergeBody(meshes);
  const root = new T.Group();
  root.name = "person";
  for (const c of [...armature.children]) if (!c.isBone) c.removeFromParent();
  root.add(armature);
  const mesh = new T.SkinnedMesh(geometry, new T.MeshStandardMaterial());
  mesh.name = "body";
  mesh.userData = { materials };
  root.add(mesh);
  mesh.bind(skeleton, bindMatrix);
  console.log(name, geometry.index.count / 3, "triangles", geometry.attributes.position.count, "vertices", materials.join(" "));
  await save(name, root, clips);
}

// ---- furniture ----

async function furniture() {
  const root = new T.Group();
  const seen = new Map();
  for (const name of FURNITURE) {
    const path = join(packs, "furn/Models", name);
    const mtl = new MTLLoader().parse(readFileSync(`${path}.mtl`, "utf8"), "");
    const obj = new OBJLoader().setMaterials(mtl).parse(readFileSync(`${path}.obj`, "utf8").replace(/^usemap.*$/gm, ""));
    const position = [];
    const color = [];
    obj.traverse((m) => {
      if (!m.isMesh) return;
      const p = m.geometry.attributes.position;
      const list = Array.isArray(m.material) ? m.material : [m.material];
      const groups = m.geometry.groups.length ? m.geometry.groups : [{ start: 0, count: p.count, materialIndex: 0 }];
      for (const g of groups) {
        const { name: material, color: c } = list[g.materialIndex];
        seen.set(material, `#${c.getHexString()}`);
        const paint = new T.Color(PAINT[material] ?? `#${c.getHexString()}`);
        for (let i = g.start; i < g.start + g.count; i++) {
          position.push(p.getX(i) * 0.2, p.getY(i) * 0.2, p.getZ(i) * 0.2);
          color.push(...paint.toArray().map((x) => Math.round(x * 65535)), 65535);
        }
      }
    });
    const flat = new T.BufferGeometry();
    flat.setAttribute("position", new T.Float32BufferAttribute(position, 3));
    flat.setAttribute("color", new T.Uint16BufferAttribute(color, 4, true));
    flat.computeBoundingBox();
    const c = flat.boundingBox.getCenter(v3());
    flat.translate(-c.x, -flat.boundingBox.min.y, -c.z);
    const mesh = new T.Mesh(mergeVertices(flat, 1e-4), new T.MeshStandardMaterial());
    mesh.name = name;
    const size = flat.boundingBox.getSize(v3());
    console.log(" ", name, size.toArray().map((x) => x.toFixed(2)).join(" x "));
    root.add(mesh);
  }
  console.log([...seen].map((x) => x.join(" ")).join(", "));
  await save("furniture", root);
}
// Colours that replace the pack's own.
const PAINT = {};

await MeshoptSimplifier.ready;
for (const [name, body] of Object.entries(BODIES)) await character(name, body);
await furniture();
