import { describe, expect, it } from "vitest";
import { checkFindings, digitRuns, formatRanking, postsPerWeek } from "@/worker/agent/account-findings";
import type { PostSummary } from "@/worker/meta/reader";

const DAY = 86_400_000;
const now = new Date("2026-12-15T12:00:00Z");
const post = (id: string, daysAgo: number, format = "image", likes: number | null = 10, comments: number | null = 1): PostSummary => ({
  id,
  date: new Date(now.getTime() - daysAgo * DAY).toISOString(),
  format,
  caption: "",
  likes,
  comments,
  views: null,
});
const finding = (text: string) => ({ text, post_ids: [] as string[] });

describe("digitRuns", () => {
  it("returns each maximal run of digits without leading zeros", () => {
    expect(digitRuns("3 of the last 5 posts, 007 and 0")).toEqual(["3", "5", "7", "0"]);
  });

  it("reads Arabic-Indic and Extended Arabic-Indic digits as 0-9", () => {
    expect(digitRuns("٢٤٠٠ مشاهدة")).toEqual(["2400"]);
    expect(digitRuns("۱۲۳۴")).toEqual(["1234"]);
  });

  it("removes thousands separators between digits (comma and the Arabic separator)", () => {
    expect(digitRuns("2,400 views")).toEqual(["2400"]);
    expect(digitRuns("1,234,567")).toEqual(["1234567"]);
    expect(digitRuns("٢٬٤٠٠")).toEqual(["2400"]);
  });

  it("keeps a comma that is not a thousands separator (a list, or JSON) apart", () => {
    expect(digitRuns("posts 3,5 and 7")).toEqual(["3", "5", "7"]);
    expect(digitRuns('{"likes":312,"comments":41}')).toEqual(["312", "41"]);
    expect(digitRuns("[12,34]")).toEqual(["12", "34"]);
  });

  it("reads ids and dates as runs", () => {
    expect(digitRuns('"id":"17895432101234561","date":"2026-12-13T10:00:00.000Z"')).toEqual([
      "17895432101234561",
      "2026",
      "12",
      "13",
      "10",
      "0",
      "0",
      "0",
    ]);
  });
});

describe("checkFindings", () => {
  it("drops a number above 31 that no tool result held, and keeps it when one did", () => {
    const f = [finding("Reels average 2,400 views")];
    expect(checkFindings(f, ["2300"])).toEqual({ kept: [], dropped: 1 });
    expect(checkFindings(f, ["2400"])).toEqual({ kept: f, dropped: 0 });
  });

  it("keeps small counts of posts or days with nothing seen", () => {
    const f = [finding("3 of the last 5 posts are reels"), finding("Nothing posted for 31 days")];
    expect(checkFindings(f, [])).toEqual({ kept: f, dropped: 0 });
  });

  it("drops 32 with nothing seen, and a run longer than 2 digits even when small", () => {
    expect(checkFindings([finding("32 posts")], []).dropped).toBe(1);
    expect(checkFindings([finding("post 007")], []).dropped).toBe(0);
    expect(checkFindings([finding("100 likes")], []).dropped).toBe(1);
  });

  it("keeps a finding citing a post id the tool result held as text", () => {
    const seen = digitRuns('<account_data>{"posts":[{"id":"17895432101","likes":312}]}</account_data>');
    const f = [finding("post 17895432101 had 312 likes")];
    expect(checkFindings(f, seen)).toEqual({ kept: f, dropped: 0 });
  });

  it("matches Arabic-Indic digits and separators against what was seen", () => {
    expect(checkFindings([finding("متوسط ٢٤٠٠ مشاهدة")], ["2400"]).dropped).toBe(0);
    expect(checkFindings([finding("Reels average 2,400 views")], digitRuns('{"views":2400}')).dropped).toBe(0);
  });

  it("counts every dropped finding and keeps the others in order", () => {
    const a = finding("Reels get 312 likes");
    const b = finding("Carousels get 999 likes");
    const c = finding("2 of 5 posts");
    expect(checkFindings([a, b, c], ["312"])).toEqual({ kept: [a, c], dropped: 1 });
  });
});

describe("postsPerWeek", () => {
  it("is posts in the last 30 days divided by 30/7, to 1 decimal place", () => {
    const posts = [2, 6, 11, 17, 25, 29].map((d, i) => post(String(i), d));
    expect(postsPerWeek(posts, now)).toBe(1.4);
  });

  it("ignores posts older than 30 days", () => {
    expect(postsPerWeek([post("a", 2), post("b", 45)], now)).toBe(0.2);
    expect(postsPerWeek([post("b", 45)], now)).toBe(0);
  });

  it("is null when there are no posts", () => {
    expect(postsPerWeek([], now)).toBeNull();
  });
});

describe("formatRanking", () => {
  it("ranks formats with at least 2 posts by median likes + comments, highest first", () => {
    const posts = [
      post("1", 1, "reel", 300, 40),
      post("2", 2, "reel", 200, 30),
      post("3", 3, "reel", 100, null),
      post("4", 4, "image", 400, 10),
      post("5", 5, "image", 500, 20),
      post("6", 6, "carousel", 9000, 1),
    ];
    expect(formatRanking(posts)).toEqual([
      { format: "image", posts: 2, medianEngagement: 465 },
      { format: "reel", posts: 3, medianEngagement: 230 },
    ]);
  });

  it("counts null likes and comments as 0", () => {
    expect(formatRanking([post("1", 1, "video", null, null), post("2", 2, "video", null, 4)])).toEqual([
      { format: "video", posts: 2, medianEngagement: 2 },
    ]);
  });

  it("drops a format with one post", () => {
    expect(formatRanking([post("1", 1, "reel"), post("2", 1, "image"), post("3", 1, "image")]).map((f) => f.format)).toEqual([
      "image",
    ]);
  });
});
