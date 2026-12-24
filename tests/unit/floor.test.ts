import { describe, expect, it } from "vitest";
import { BOARD, BREAK_SPOTS, placesFor, route, visitSpot, WALLS, type Spot } from "@/lib/runs/floor";
import { fullTeam } from "@/lib/runs/office";

const team = fullTeam(null);
// Whether the piece of a path between two points touches a wall (all walls run along an axis).
function crosses(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  return WALLS.some((w) => {
    for (let i = 0; i <= 60; i++) {
      const x = a.x + ((b.x - a.x) * i) / 60;
      const z = a.z + ((b.z - a.z) * i) / 60;
      if (Math.abs(x - w.x) < w.w / 2 + 0.15 && Math.abs(z - w.z) < w.d / 2 + 0.15) return true;
    }
    return false;
  });
}

describe("the office floor", () => {
  it("gives everyone their own desk, the same one every time", () => {
    const desks = placesFor(team);
    expect(desks.size).toBe(16);
    expect(new Set([...desks.values()].map((d) => `${d.x},${d.z}`)).size).toBe(16);
    expect(placesFor(["seo", "strategy"]).get("seo")).toEqual(desks.get("seo"));
  });

  it("finds a place for agents it does not know", () => {
    const odd = [...team, "influencers", "events"];
    const desks = placesFor(odd);
    expect(new Set([...desks.values()].map((d) => `${d.x},${d.z}`)).size).toBe(18);
  });

  it("has room for the whole team in the kitchen and the garden", () => {
    expect(BREAK_SPOTS.length).toBeGreaterThanOrEqual(20);
    for (const [i, a] of BREAK_SPOTS.entries())
      for (const b of BREAK_SPOTS.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.6);
    expect(new Set(BREAK_SPOTS.map((s) => s.act))).toEqual(new Set(["coffee", "talk"]));
  });

  it("walks between any two places without passing through a wall", () => {
    const places: Spot[] = [...placesFor([...team, "influencers", "events"]).values(), ...BREAK_SPOTS, BOARD];
    places.push(...[...placesFor(team).values()].map(visitSpot));
    for (const a of places)
      for (const b of places) {
        const path = route(a, b);
        expect(path.at(-1)).toEqual({ x: b.x, z: b.z });
        let at: { x: number; z: number } = a;
        for (const p of path) {
          if (crosses(at, p)) throw new Error(`${JSON.stringify(a)} to ${JSON.stringify(b)} crosses a wall`);
          at = p;
        }
      }
  });
});
