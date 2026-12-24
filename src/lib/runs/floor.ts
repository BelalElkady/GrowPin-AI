// The office floor in metres: x across, z towards the viewer. Marketing, Sales and Business
// Development are at the back, then a corridor, then the kitchen, the front desks and the garden.
// Everything opens onto the corridor, so a walk is: out to the aisle, along the corridor, in again.

import { CONSULTANT, departmentOf, DEPARTMENTS, DIRECTOR_KEY, managerKey, MANAGERS, type Department } from "./departments";
import { QUALITY_KEY } from "./office";

export type Point = { x: number; z: number };
/** `face` is the turn around the vertical axis (0 looks at the viewer); `aisle` the x to walk along. */
export type Spot = Point & { face: number; aisle: number; act: "desk" | "coffee" | "talk" | "stand" };

export const CORRIDOR_Z = -0.6;
export const FLOOR = { x: 0, z: -0.3, w: 18, d: 12.6 };
export const GARDEN = { x: 6.6, z: 3.15, w: 4.8, d: 5.7 };
export const KITCHEN = { x: -6.3, z: 3.15, w: 5.4, d: 5.7 };
export type RoomKey = Exclude<Department, "commercial"> | "front";
export const RUGS: Record<RoomKey, Point & { w: number; d: number }> = {
  marketing: { x: -4.75, z: -3.9, w: 8.1, d: 4.9 },
  sales: { x: 2.75, z: -3.9, w: 6, d: 4.9 },
  bizdev: { x: 7.45, z: -3.9, w: 2.7, d: 4.9 },
  front: { x: 0.35, z: 3.1, w: 7.1, d: 2.9 },
};
export const WALLS: (Point & { w: number; d: number; glass?: boolean })[] = [
  { x: 0, z: -6.6, w: 18, d: 0.12 },
  { x: -9, z: -0.3, w: 0.12, d: 12.6 },
  { x: -0.45, z: -4, w: 0.12, d: 5.1 },
  { x: 5.95, z: -4, w: 0.12, d: 5.1 },
  { x: -3.55, z: 3.25, w: 0.12, d: 5.4 },
  { x: 4.15, z: 3.25, w: 0.08, d: 5.4, glass: true },
];

const SEAT_BACK = 0.72; // from the middle of the desk to the chair
const seat = (x: number, deskZ: number): Spot => ({ x, z: deskZ - SEAT_BACK, face: 0, aisle: x + 1, act: "desk" });
export const deskAt = (s: Spot): Point => ({ x: s.x, z: s.z + SEAT_BACK });

const grid = (xs: number[]) => [-4.7, -2.3].flatMap((z) => xs.map((x) => seat(x, z)));
const ROOMS: Record<RoomKey, Spot[]> = {
  marketing: grid([-7.9, -5.9, -3.9, -1.9]),
  sales: grid([0.55, 2.5, 4.45]),
  bizdev: grid([7.15]),
  front: [seat(0, 3.2), seat(-2.3, 3.2), seat(2.3, 3.2)],
};
// Whose desk each seat is, in the order of the seats above.
const OWNERS: Record<RoomKey, string[]> = {
  ...(Object.fromEntries(MANAGERS.map((m) => [m, [managerKey(m), ...DEPARTMENTS[m]]])) as Record<Exclude<RoomKey, "front">, string[]>),
  front: [DIRECTOR_KEY, CONSULTANT, QUALITY_KEY],
};
const HOME = new Map((Object.keys(ROOMS) as RoomKey[]).flatMap((room) => OWNERS[room].map((id, i) => [id, ROOMS[room][i]] as const)));
export const ALL_SEATS = Object.values(ROOMS).flat();

// Everyone's desk. An agent the floor does not know takes a free one, its own room first.
export function placesFor(ids: readonly string[]): Map<string, Spot> {
  const out = new Map<string, Spot>();
  const free = new Set(ALL_SEATS);
  for (const id of ids) {
    const home = HOME.get(id);
    if (home) {
      out.set(id, home);
      free.delete(home);
    }
  }
  let extra = 0;
  for (const id of ids) {
    if (out.has(id)) continue;
    const room = departmentOf(id);
    const s = [...(room === "commercial" ? [] : ROOMS[room]), ...ALL_SEATS].find((x) => free.has(x));
    if (s) free.delete(s);
    // More people than desks: they stand along the corridor.
    out.set(id, s ?? { x: -3 + extra, z: 0.05, face: 0, aisle: -3 + extra++, act: "stand" });
  }
  return out;
}

const looking = (x: number, z: number, at: Point, aisle: number, act: Spot["act"]): Spot => ({ x, z, face: Math.atan2(at.x - x, at.z - z), aisle, act });
export const KITCHEN_TABLES: Point[] = [{ x: -5.9, z: 1.7 }, { x: -5.9, z: 4.5 }];
const round = (t: Point) => [
  looking(t.x - 1.05, t.z, t, t.x - 1.05, "coffee"),
  looking(t.x + 1.05, t.z, t, t.x + 1.05, "coffee"),
  looking(t.x + 0.45, t.z - 0.98, t, t.x + 0.45, "coffee"),
  looking(t.x + 0.3, t.z + 1.0, t, t.x + 1.05, "coffee"),
];
const pair = (x: number, z: number) => [looking(x - 0.48, z, { x: x + 1, z: z + 0.5 }, x - 0.48, "talk"), looking(x + 0.48, z, { x: x - 1, z: z + 0.5 }, x + 0.48, "talk")];
export const BREAK_SPOTS: Spot[] = [
  ...round(KITCHEN_TABLES[0]),
  ...round(KITCHEN_TABLES[1]),
  { x: -7.85, z: 3.1, face: -Math.PI / 2, aisle: -7.85, act: "coffee" },
  ...pair(5.5, 1.2), ...pair(7.7, 1.5), ...pair(5.6, 3.2), ...pair(7.8, 3.6), ...pair(5.9, 5.2),
  looking(8.1, 5.4, { x: 7, z: 7 }, 8.1, "coffee"),
];
export const isGarden = (s: Point) => s.x > WALLS[5].x;

export const BOARD_AT: Point & { w: number } = { x: 2.15, z: 0.35, w: 1.5 };
export const BOARD: Spot = { x: 2.15, z: 1.15, face: Math.PI, aisle: 1, act: "stand" };

// Where a visitor stands: beside the person, facing them.
export function visitSpot(s: Spot): Spot {
  if (s.act === "desk") return { x: s.aisle - 0.08, z: s.z + 0.1, face: -Math.PI / 2, aisle: s.aisle, act: "stand" };
  const x = s.x + (s.x < WALLS[5].x + 1 && isGarden(s) ? 0.8 : -0.8);
  return { x, z: s.z, face: Math.atan2(s.x - x, 0), aisle: x, act: "stand" };
}

// The corners of the walk from one place to another, the last being the place itself.
export function route(from: Spot, to: Spot): Point[] {
  const path: Point[] = [];
  const add = (x: number, z: number) => {
    const last = path.at(-1) ?? from;
    if (Math.abs(last.x - x) > 0.01 || Math.abs(last.z - z) > 0.01) path.push({ x, z });
  };
  const sameSide = from.z < CORRIDOR_Z === to.z < CORRIDOR_Z;
  if (!(sameSide && from.aisle === to.aisle)) {
    add(from.aisle, from.z);
    add(from.aisle, CORRIDOR_Z);
    add(to.aisle, CORRIDOR_Z);
  }
  add(to.aisle, to.z);
  add(to.x, to.z);
  if (!path.length) path.push({ x: to.x, z: to.z });
  return path;
}
