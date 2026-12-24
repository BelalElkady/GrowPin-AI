import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Copy } from "@/components/reports/calendar-posts";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data: unknown; error: { message: string; code?: string } | null };
const rpc = vi.fn();
const selected: { table: string; columns: string }[] = [];
let tables: Record<string, Result>;
let user: { id: string } | null;

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    rpc,
    from: (table: string) => {
      const answer = () => tables[table] ?? { data: [], error: null };
      const query: Record<string, unknown> = {
        select: (columns: string) => {
          selected.push({ table, columns });
          return query;
        },
        maybeSingle: async () => answer(),
        then: (resolve: (r: Result) => void) => resolve(answer()),
      };
      for (const step of ["eq", "in", "is", "order"]) query[step] = () => query;
      return query;
    },
  }),
}));
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://files.example.com";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
process.env.NEXT_PUBLIC_SITE_URL = "https://app.example.com";

const { approvalMessage, approvalUrl, whatsappUrl } = await import("@/lib/approvals/message");
const { approvalStateAction, createApprovalLinkAction, decideApprovalAction, recordApprovalAction } = await import("@/lib/approvals/actions");
const { getApprovalLink, getApprovalPage, listPostHistory } = await import("@/lib/approvals/queries");
const { currentStatus, sendable } = await import("@/lib/posts/content");
const { readableOn } = await import("@/lib/brand/colors");

const token = "a1".repeat(32);
const CONTACT = "00000000-0000-4000-8000-0000000000c1";
const POST = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const LINK = "00000000-0000-4000-8000-0000000000a1";
const good = { id: POST, channel: "instagram", language: "en", content: { caption_en: "Hello" } };
const noCaption = { id: OTHER, channel: "instagram", language: "en", content: { topic: "Winter" } };

beforeEach(() => {
  user = { id: "u1" };
  tables = { posts: { data: [good], error: null } };
  selected.length = 0;
  rpc.mockReset().mockResolvedValue({ data: LINK, error: null });
});

describe("the addresses", () => {
  it("opens the client's page in the link's language", () => {
    expect(approvalUrl("https://app.example.com", "ar", token)).toBe(`https://app.example.com/ar/a/${token}`);
    expect(approvalUrl("https://app.example.com/", "en", token)).toBe(`https://app.example.com/en/a/${token}`);
  });

  it("writes to a phone as digits, and to nobody without one", () => {
    expect(whatsappUrl("+20 100-123 4567", "Hi")).toBe("https://wa.me/201001234567?text=Hi");
    expect(whatsappUrl(null, "Hi")).toBe("https://wa.me/?text=Hi");
  });

  it("carries Arabic, line breaks and reserved characters unharmed", () => {
    const text = "أهلًا منى & فريقها\n100% جاهز؟ #1 +2";
    const url = whatsappUrl("+201001234567", text);
    expect(url).toMatch(/^https:\/\/wa\.me\/201001234567\?text=[A-Za-z0-9%\-_.!~*'()]+$/);
    expect(new URL(url).searchParams.get("text")).toBe(text);
  });
});

describe("approvalMessage", () => {
  const values = { contact: "Mona", agency: "Nile Studio", url: "https://app.example.com/en/a/x" };
  it("is written in the contact's language and ends with the address on its own line", () => {
    const en = approvalMessage("en", { ...values, count: 4 });
    expect(en).toContain("Mona");
    expect(en).toContain("Nile Studio");
    expect(en).toContain("4 posts");
    expect(en.split("\n").pop()).toBe(values.url);
    expect(approvalMessage("en", { ...values, count: 1 })).toContain("1 post ");
    const ar = approvalMessage("ar", { ...values, contact: "منى", count: 2 });
    expect(ar).toContain("منى");
    expect(ar).toContain("منشورين");
    expect(ar.split("\n").pop()).toBe(values.url);
  });
});

describe("sendable", () => {
  it("agrees with the database's check_sendable", () => {
    const yes = (review: boolean) =>
      (["draft", "internal_review", "ready", "with_client", "changes_requested", "approved", "posted"] as const).filter((s) => sendable(s, review));
    expect(yes(false)).toEqual(["draft", "ready", "changes_requested"]);
    expect(yes(true)).toEqual(["ready"]);
  });
});

describe("currentStatus", () => {
  const item = (o: object) => ({ decision: null, closed_at: null, approval_links: { expires_at: "2020-01-01T00:00:00Z" }, ...o });
  it("calls a post ready once its open link ran out", () => {
    expect(currentStatus("with_client", [item({})])).toBe("ready");
    expect(currentStatus("with_client", [item({ closed_at: "2020-01-01T00:00:00Z" }), item({ approval_links: { expires_at: "2999-01-01T00:00:00Z" } })])).toBe("with_client");
    expect(currentStatus("with_client", [])).toBe("with_client");
    expect(currentStatus("approved", [item({})])).toBe("approved");
  });
});

describe("approvalStateAction", () => {
  it("tells a page that waits when to read again, and answers a failed reading too", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(approvalStateAction(token)).resolves.toBe("changed");
    rpc.mockResolvedValue({ data: null, error: { message: `failed for ${token}`, code: "57014" } });
    await expect(approvalStateAction(token)).resolves.toBe("failed");
    expect(JSON.stringify(log.mock.calls)).not.toContain(token);
    log.mockRestore();
    await expect(approvalStateAction("nope")).resolves.toBe("changed");
  });
});

describe("readableOn", () => {
  it("picks the text colour that can be read on a brand colour", () => {
    expect(readableOn("#112233")).toBe("#ffffff");
    expect(readableOn("#f5ef42")).toBe("#111111");
  });
});

describe("createApprovalLinkAction", () => {
  const of = (...ids: string[]) => ids.map((id) => ({ id, base: 1 }));
  it("creates one link for the posts, in the order given", async () => {
    tables.posts = { data: [good, { ...good, id: OTHER }], error: null };
    await expect(createApprovalLinkAction("en", CONTACT, [{ id: OTHER, base: 3 }, { id: POST, base: 1 }])).resolves.toEqual({ ok: true, data: { id: LINK } });
    expect(rpc).toHaveBeenCalledWith("create_approval_link", { _contact: CONTACT, _posts: [OTHER, POST], _bases: [3, 1] });
  });

  it("refuses when any post is not ready, and says which", async () => {
    tables.posts = { data: [good, noCaption], error: null };
    await expect(createApprovalLinkAction("en", CONTACT, of(POST, OTHER))).resolves.toEqual({ ok: false, error: "post_not_ready", posts: [OTHER] });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a post it cannot read, no posts, a post twice, and more than 60", async () => {
    const many = Array.from({ length: 61 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    for (const posts of [of(POST, OTHER), [], of(POST, POST), of(...many), of("x"), [{ id: POST, base: 0 }], [{ id: POST } as { id: string; base: number }]])
      await expect(createApprovalLinkAction("en", CONTACT, posts)).resolves.toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("passes on what the database says", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "GP:brand_kit_missing" } });
    await expect(createApprovalLinkAction("en", CONTACT, of(POST))).resolves.toEqual({ ok: false, error: "brand_kit_missing" });
  });

  it("never looks up a newer edit to get past a conflict", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "GP:post_conflict" } });
    await expect(createApprovalLinkAction("en", CONTACT, [{ id: POST, base: 7 }])).resolves.toEqual({ ok: false, error: "post_conflict" });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(selected.map((s) => s.columns).join()).not.toMatch(/edit_version|\*/);
  });
});

describe("recordApprovalAction", () => {
  beforeEach(() => {
    tables.posts = { data: good, error: null };
  });

  it("names the edit the page showed", async () => {
    await expect(recordApprovalAction("en", POST, CONTACT, 7, " By phone. ")).resolves.toEqual({ ok: true, data: undefined });
    expect(rpc).toHaveBeenCalledWith("record_approval", { _post: POST, _contact: CONTACT, _base: 7, _note: "By phone." });
  });

  it("never looks up a newer edit to get past a conflict", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "GP:post_conflict" } });
    await expect(recordApprovalAction("en", POST, CONTACT, 7, "")).resolves.toEqual({ ok: false, error: "post_conflict" });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(selected.map((s) => s.columns).join()).not.toMatch(/edit_version|\*/);
  });

  it("refuses a post that is not ready", async () => {
    tables.posts = { data: noCaption, error: null };
    await expect(recordApprovalAction("en", OTHER, CONTACT, 1, "")).resolves.toEqual({ ok: false, error: "post_not_ready" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a missing edit number and a note that is too long", async () => {
    for (const [base, note] of [[0, ""], [1.5, ""], [1, "x".repeat(2001)]] as const)
      await expect(recordApprovalAction("en", POST, CONTACT, base, note)).resolves.toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("decideApprovalAction", () => {
  it("records an answer without anyone signed in", async () => {
    user = null;
    await expect(decideApprovalAction("ar", token, [POST], "changes", " أكبر ")).resolves.toEqual({ ok: true, data: undefined });
    expect(rpc).toHaveBeenCalledWith("decide_approval", { _token: token, _items: [POST], _decision: "changes", _note: "أكبر" });
  });

  it("answers a malformed token as it answers an unknown one", async () => {
    for (const bad of ["", "x", token.toUpperCase(), `${token}0`, null as unknown as string])
      await expect(decideApprovalAction("en", bad, [POST], "approved", null)).resolves.toEqual({ ok: false, error: "link_unavailable" });
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: null, error: { message: "GP:link_unavailable" } });
    await expect(decideApprovalAction("en", token, [POST], "approved", null)).resolves.toEqual({ ok: false, error: "link_unavailable" });
  });

  it("refuses wrong shapes and sizes before asking the database", async () => {
    const many = Array.from({ length: 61 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    const calls: [string[], string, string | null][] = [
      [[], "approved", null],
      [many, "approved", null],
      [["x"], "approved", null],
      [[POST], "posted", null],
      [[POST], "changes", null],
      [[POST], "changes", "  "],
      [[POST, OTHER], "changes", "Both"],
      [[POST], "changes", "x".repeat(2001)],
    ];
    for (const [items, decision, note] of calls)
      await expect(decideApprovalAction("en", token, items, decision as "approved", note)).resolves.toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps a second answer, and hides anything it does not know", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "GP:already_answered" } });
    await expect(decideApprovalAction("en", token, [POST], "approved", null)).resolves.toEqual({ ok: false, error: "already_answered" });
    rpc.mockResolvedValue({ data: null, error: { message: `connection lost for ${token}` } });
    await expect(decideApprovalAction("en", token, [POST], "approved", null)).resolves.toEqual({ ok: false, error: "unknown" });
  });
});

describe("getApprovalPage", () => {
  const file = (o: object) => ({ id: OTHER, kind: "file", name: "a", mime: "image/png", url: "/storage/v1/object/sign/approval-previews/x.png?token=t", ...o });
  const page = (files: object[]) => ({
    brand: { display_name: "Nile", primary_color: "#112233", accent_color: "#445566", contact_line: "", footer_text: "", logo_light: null },
    client_name: "Nakhla",
    contact_name: "Mona",
    language: "ar",
    time_zone: "Africa/Cairo",
    preparing: false,
    team: false,
    items: [{ id: POST, channel: "instagram", language: "en", content: { caption_en: "Hi" }, scheduled_on: "2027-01-04", scheduled_time: "18:45:00", files, decision: null, note: null }],
  });
  const files = async (...given: object[]) => {
    rpc.mockResolvedValue({ data: page(given), error: null });
    return (await getApprovalPage(token))!.posts[0].files;
  };

  it("puts the address of Storage in front of stored files", async () => {
    expect(await files(file({}), file({ mime: "video/mp4" }), file({ mime: "application/pdf", url: null }))).toEqual([
      { id: OTHER, kind: "image", name: "a", url: "https://files.example.com/storage/v1/object/sign/approval-previews/x.png?token=t" },
      { id: OTHER, kind: "video", name: "a", url: "https://files.example.com/storage/v1/object/sign/approval-previews/x.png?token=t" },
      { id: OTHER, kind: "pdf", name: "a", url: null },
    ]);
  });

  it("opens outside links only over http and https", async () => {
    const link = (url: string) => file({ kind: "link", mime: null, url });
    const urls = (await files(link("https://drive.example.com/a"), link("http://x.example.com/"), link("javascript:alert(1)"), link("data:text/html,x"), link("/x"))).map((f) => f.url);
    expect(urls).toEqual(["https://drive.example.com/a", "http://x.example.com/", null, null, null]);
  });

  it("keeps the wall clock as stored", async () => {
    rpc.mockResolvedValue({ data: page([]), error: null });
    expect((await getApprovalPage(token))!.posts[0]).toMatchObject({ scheduledOn: "2027-01-04", scheduledTime: "18:45" });
  });

  it("knows a visitor from the agency's team", async () => {
    rpc.mockResolvedValue({ data: page([]), error: null });
    expect((await getApprovalPage(token))!.team).toBe(false);
    rpc.mockResolvedValue({ data: { ...page([]), team: true }, error: null });
    expect((await getApprovalPage(token))!.team).toBe(true);
  });

  it("is null for a malformed or unknown token", async () => {
    await expect(getApprovalPage("nope")).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(getApprovalPage(token)).resolves.toBeNull();
  });

  // A short outage must not tell the client that the link has ended, and must not log the token.
  it("throws on a failed read, without the token in the error or the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { message: `failed for ${token}`, code: "57014" } });
    const failure = await getApprovalPage(token).then(
      () => null,
      (e: unknown) => String(e),
    );
    expect(failure).not.toBeNull();
    expect(failure + JSON.stringify(log.mock.calls)).not.toContain(token);
    log.mockRestore();
  });
});

describe("getApprovalLink", () => {
  const row = {
    id: LINK,
    agency_id: "00000000-0000-4000-8000-0000000000d1",
    client_id: "00000000-0000-4000-8000-0000000000d2",
    contact_id: CONTACT,
    contact_name: "Mona",
    language: "en",
    expires_at: "2999-01-01T00:00:00Z",
    withdrawn_at: null as string | null,
    expired_at: null,
    preview_status: "running",
  };
  beforeEach(() => {
    rpc.mockResolvedValue({ data: token, error: null });
    tables = {
      approval_links: { data: row, error: null },
      approval_items: { data: [{ decision: "approved" }, { decision: null }], error: null },
      client_contact_details: { data: { phone: "+201001234567" }, error: null },
      client_brand_kits: { data: null, error: null },
      brand_kits: { data: { display_name: "Nile Studio", primary_color: "#112233", accent_color: "#445566", contact_line: "", footer_text: "", logo_light: null, logo_dark: null }, error: null },
    };
  });

  it("gives an editor the address and the WhatsApp message of a live link", async () => {
    const link = (await getApprovalLink(LINK, true))!;
    expect(link).toMatchObject({ state: "live", preview: "preparing", answered: 1, total: 2, contactName: "Mona" });
    expect(link.access!.url).toBe(`https://app.example.com/en/a/${token}`);
    expect(link.access!.whatsapp).toMatch(/^https:\/\/wa\.me\/201001234567\?text=/);
  });

  it("signs the message with the project's own brand when it has one, else the agency's", async () => {
    const text = async () => decodeURIComponent((await getApprovalLink(LINK, true))!.access!.whatsapp);
    expect(await text()).toContain("Nile Studio");
    tables.client_brand_kits = { data: { display_name: "Sahel", primary_color: "#112233", accent_color: "#445566", contact_line: "", footer_text: "", logo_light: null, logo_dark: null }, error: null };
    expect(await text()).toContain("Sahel");
    expect(await text()).not.toContain("Nile Studio");
  });

  it("never asks for the token for a viewer or for a link that ended", async () => {
    expect((await getApprovalLink(LINK, false))!.access).toBeNull();
    tables.approval_links = { data: { ...row, withdrawn_at: "2026-12-01T00:00:00Z" }, error: null };
    expect(await getApprovalLink(LINK, true)).toMatchObject({ state: "withdrawn", access: null });
    tables.approval_links = { data: { ...row, expires_at: "2020-01-01T00:00:00Z" }, error: null };
    expect(await getApprovalLink(LINK, true)).toMatchObject({ state: "expired", access: null });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("names its columns: the table refuses to be read whole", async () => {
    await getApprovalLink(LINK, true);
    expect(selected.find((s) => s.table === "approval_links")!.columns).not.toMatch(/\*|token|lease/);
  });
});

describe("listPostHistory", () => {
  it("tells how each version was answered, the newest first as read", async () => {
    const link = { id: LINK, contact_name: "Mona", withdrawn_at: null, expired_at: null, expires_at: "2999-01-01T00:00:00Z" };
    const item = { decision: null, note: null, decided_at: null, decided_via: null, recorded_by: null, closed_at: null, approval_links: link };
    const version = (number: number, approval_items: object) => ({ number, created_at: "2026-12-20T10:00:00Z", scheduled_on: "2027-01-04", scheduled_time: "18:45:00", approval_items });
    tables = {
      post_revisions: {
        data: [
          version(4, item),
          version(3, { ...item, decision: "approved", decided_via: "recorded", recorded_by: "u2", note: "By phone", approval_links: null }),
          version(2, { ...item, decision: "changes", decided_via: "link", note: "Bigger" }),
          version(1, { ...item, closed_at: "2026-12-21T10:00:00Z", approval_links: { ...link, withdrawn_at: "2026-12-21T10:00:00Z" } }),
        ],
        error: null,
      },
      profiles: { data: [{ id: "u2", full_name: "Omar" }], error: null },
    };
    const history = await listPostHistory(POST);
    expect(history.map((v) => [v.number, v.outcome, v.via, v.contactName, v.recordedBy, v.linkId])).toEqual([
      [4, "waiting", null, "Mona", null, LINK],
      [3, "approved", "recorded", null, "Omar", null],
      [2, "changes", "link", "Mona", null, LINK],
      [1, "withdrawn", null, "Mona", null, LINK],
    ]);
    expect(history[0].scheduledTime).toBe("18:45");
  });
});

describe("hashtags in post copy", () => {
  it("isolates each tag, so an English one in an Arabic post keeps its # in front", () => {
    const html = renderToStaticMarkup(createElement(Copy, { text: "#coffee #قهوة", language: "ar", label: "الوسوم", part: "hashtags" }));
    expect(html).toContain("<bdi>#coffee</bdi> <bdi>#قهوة</bdi>");
  });
});
