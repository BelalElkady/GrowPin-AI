import { describe, expect, it } from "vitest";
import { accountFigures } from "@/worker/meta/figures";

describe("accountFigures", () => {
  it("copies Instagram's own numbers", () => {
    expect(accountFigures("instagram", { followers: 4200, posts: 180 }, { views: 52300, viewers: 18400, total_interactions: 3920 })).toEqual([
      { key: "followers", value: 4200, period: "now" },
      { key: "posts", value: 180, period: "now" },
      { key: "views", value: 52300, period: "days_28" },
      { key: "viewers", value: 18400, period: "days_28" },
      { key: "interactions", value: 3920, period: "days_28" },
    ]);
  });

  it("reads a Page's metric names and leaves out the post count Facebook never gives", () => {
    const f = accountFigures("facebook", { followers: 900 }, { page_media_view: 7000, page_total_media_view_unique: 3000, page_post_engagements: 410 });
    expect(f.map((x) => [x.key, x.value])).toEqual([["followers", 900], ["views", 7000], ["viewers", 3000], ["interactions", 410]]);
  });

  it("gives null, never 0, for what is missing, and keeps a real zero", () => {
    for (const p of ["instagram", "facebook"] as const) for (const x of accountFigures(p, null, null)) expect(x.value).toBeNull();
    expect(accountFigures("instagram", { followers: 0 }, { views: null }).map((x) => x.value)).toEqual([0, null, null, null, null]);
  });
});
