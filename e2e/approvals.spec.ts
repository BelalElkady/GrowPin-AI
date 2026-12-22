import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { acceptInvite, ageApprovalLinkForTest, inviteMember, runLocalJob, signIn, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";
const mp4 = readFileSync("e2e/fixtures/sample.mp4");
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

function ok<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

// An agency with a brand kit and one client, made through the API as its owner, who is also signed in
// to a browser. The pages under test are used by hand.
async function agencyWithClient(browser: Browser, o: { brandKit?: boolean } = {}) {
  const email = uniqueEmail("approvals");
  const api = createClient(process.env.E2E_LOCAL_SUPABASE_URL!, process.env.E2E_LOCAL_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  ok(await api.auth.signUp({ email, password, options: { data: { full_name: "Omar Owner" } } }));
  const agency = ok(await api.rpc("create_agency", { _name: "Nile Agency" })) as string;
  const client = ok(await api.rpc("create_client", { _agency: agency, _name: "Nakhla" })) as string;
  if (o.brandKit !== false)
    ok(await api.rpc("save_brand_kit", { _agency: agency, _display_name: "Nile Studio", _primary: "#0f766e", _accent: "#445566", _contact: "hello@nile.test", _footer: "", _logo_light: null, _logo_dark: null }));
  const contact = async (name: string, language: "ar" | "en") =>
    ok(await api.rpc("save_client_contact", { _client: client, _id: null, _name: name, _role: "", _language: language, _email: null, _phone: null })) as string;
  const post = async (topic: string, language: "ar" | "en", files: { name: string; mime: string; bytes: Buffer }[] = [], of = client) => {
    const id = ok(
      await api.rpc("create_post", {
        _client: of,
        _channel: "instagram",
        _language: language,
        _content: { topic, [`caption_${language}`]: `${topic}.`, visual_direction: "INTERNAL-NOTE" },
        _on: "2027-01-04",
        _time: "18:45",
      }),
    ) as string;
    for (const f of files) {
      const path = `${agency}/${of}/${randomUUID()}.${f.name.split(".").pop()}`;
      ok(await api.storage.from("work-files").upload(path, f.bytes, { contentType: f.mime }));
      ok(await api.rpc("register_work_file", { _post: id, _path: path, _name: f.name, _mime: f.mime }));
    }
    return id;
  };
  const send = async (who: string, posts: string[]) => {
    const link = ok(await api.rpc("create_approval_link", { _contact: who, _posts: posts })) as string;
    return { link, token: ok(await api.rpc("approval_link_token", { _link: link })) as string };
  };
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await signIn(page, { email, password });
  await page.waitForURL(/\/app\/[0-9a-f-]{36}/);
  return { api, agency, client, contact, post, send, page, content: (locale: string) => `/${locale}/app/${agency}/content` };
}

const status = (page: Page) => page.getByTestId("post-status");
const items = (page: Page) => page.getByTestId("approval-item");
const decision = (page: Page, i: number) => expect(items(page).nth(i));

for (const locale of ["en", "ar"] as const) {
  test(`a client on a phone answers posts by link, in ${locale === "en" ? "English" : "Arabic"}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const other = locale === "en" ? "ar" : "en";
    const topics = locale === "en" ? ["Winter launch", "Behind the scenes"] : ["إطلاق الشتاء", "خلف الكواليس"];
    const a = await agencyWithClient(browser);
    const image = await a.page.screenshot();
    const first = await a.post(topics[0], locale, [{ name: "design.png", mime: "image/png", bytes: image }]);
    const second = await a.post(topics[1], locale, [{ name: "clip.mp4", mime: "video/mp4", bytes: mp4 }]);

    // The agency ticks both posts, adds the missing contact in the dialog, and makes the link.
    const team = a.page;
    const board = `${a.content(locale)}?month=2027-01`;
    await team.goto(board);
    const day = team.getByTestId("day-2027-01-04");
    for (const topic of topics) await day.getByTestId("post-card").filter({ hasText: topic }).getByTestId("post-select").click();
    await team.getByTestId("send-open").click();
    await team.locator("#contactName").fill(locale === "en" ? "Mona" : "منى");
    await team.locator("#contactLanguage").selectOption(locale);
    await team.locator("#contactPhone").fill("+20 100 123 4567");
    await team.getByTestId("contact-save").click();
    await expect(team.getByTestId("send-post")).toHaveText(topics);
    await team.getByTestId("send-create").click();
    const panel = team.getByTestId("send-dialog").getByTestId("approval-link");
    await expect(panel).toHaveAttribute("data-state", "live");
    const url = await panel.getByTestId("approval-link-url").inputValue();
    expect(url).toMatch(new RegExp(`^http://localhost:3000/${locale}/a/[0-9a-f]{64}$`));
    await panel.getByTestId("approval-link-copy").click();
    await expect.poll(() => team.evaluate(() => navigator.clipboard.readText())).toBe(url);
    // Never opened here: only its address is checked.
    const whatsapp = panel.getByTestId("approval-link-whatsapp");
    const href = new URL((await whatsapp.getAttribute("href"))!);
    expect(href.origin + href.pathname).toBe("https://wa.me/201001234567");
    expect(href.searchParams.get("text")).toContain(url);
    expect(href.searchParams.get("text")).toContain(locale === "en" ? "Hello Mona" : "أهلًا منى");
    await expect(whatsapp).toHaveAttribute("rel", "noopener noreferrer");

    // The client opens it before the files are copied, under the other language's address.
    const visitor = await (await browser.newContext(PHONE)).newPage();
    await visitor.goto(url.replace(`/${locale}/a/`, `/${other}/a/`));
    await expect(visitor).toHaveURL(url);
    await expect(visitor.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
    await expect(visitor.getByTestId("approval-preparing")).toBeVisible();
    await expect(visitor.getByTestId("approval-approve")).toHaveCount(0);

    // Out of sight it asks nothing.
    let reads = 0;
    visitor.on("request", (r) => {
      if (r.url().includes("/a/") && r.method() === "GET") reads++;
    });
    const hide = (hidden: boolean) => visitor.evaluate((h) => Object.defineProperty(document, "hidden", { configurable: true, get: () => h }), hidden);
    await hide(true);
    await visitor.waitForTimeout(500);
    reads = 0;
    await visitor.waitForTimeout(6500);
    expect(reads).toBe(0);
    await hide(false);

    const token = url.split("/").pop()!;
    const link = ok(await a.api.from("approval_items").select("link_id").eq("post_id", first).single())!.link_id as string;
    expect(runLocalJob("previews", link)).toBe("ready");
    // Both pages find out by themselves, and the client's then stops asking.
    await expect(items(visitor)).toHaveCount(2);
    await expect(panel).toHaveAttribute("data-preview", "ready");
    await team.getByTestId("send-done").click();
    await visitor.waitForTimeout(500);
    reads = 0;
    await visitor.waitForTimeout(6500);
    expect(reads).toBe(0);

    // The designs come from Storage: the security policy lets them.
    const shownImage = items(visitor).first().locator("img");
    await expect.poll(() => shownImage.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    const video = items(visitor).nth(1).locator("video");
    await video.scrollIntoViewIfNeeded();
    await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.duration || 0)).toBeCloseTo(2, 1);
    await expect(video).toHaveAttribute("playsinline", "");

    // The agency's brand and no other, nothing internal, the stored hour, and not for search engines.
    await expect(visitor.getByTestId("brand-header")).toContainText("Nile Studio");
    await expect(items(visitor).first()).toContainText("18:45");
    const text = await visitor.locator("body").innerText();
    for (const hidden of [/growpin/i, /INTERNAL-NOTE/]) expect(text).not.toMatch(hidden);
    expect(await visitor.title()).toBe("Nile Studio · Nakhla");
    expect(await visitor.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
    expect(await visitor.locator('meta[name="referrer"]').getAttribute("content")).toBe("no-referrer");
    await expect(visitor.locator('meta[name="description"], meta[content*="GrowPin" i]')).toHaveCount(0);
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const button of await visitor.getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    // Opening it changes nothing, however often.
    const everything = async () =>
      JSON.stringify([
        ok(await a.api.from("posts").select("*").in("id", [first, second]).order("id")),
        ok(await a.api.from("approval_items").select("*").eq("link_id", link).order("id")),
        ok(await a.api.from("approval_links").select("id, expires_at, withdrawn_at, expired_at, preview_status, attempts").eq("id", link)),
      ]);
    const before = await everything();
    for (let i = 0; i < 5; i++) await visitor.goto(url);
    await expect(items(visitor)).toHaveCount(2);
    expect(await everything()).toBe(before);

    // Before an answer, the team cannot mark it as posted.
    await team.goto(`${a.content(locale)}/${first}`);
    await expect(status(team)).toHaveAttribute("data-status", "with_client");
    await expect(team.getByTestId("post-record")).toBeEnabled();
    await expect(team.getByTestId("post-markPosted")).toHaveCount(0);

    // One approved, with a quick second tap that does no harm; the answer is announced.
    await items(visitor).first().getByTestId("approval-approve").dblclick();
    await decision(visitor, 0).toHaveAttribute("data-decision", "approved");
    await expect(visitor.getByTestId("approval-said")).toContainText(locale === "en" ? "Approved. 1 of 2 answered" : "تم الاعتماد");
    await expect(visitor.getByTestId("approval-problem")).toHaveCount(0);

    // Changes on the other need a note, and a request that fails keeps it.
    const note = locale === "en" ? "Please make the logo bigger." : "كبّروا الشعار من فضلكم.";
    await items(visitor).nth(1).getByTestId("approval-changes").click();
    await expect(visitor.getByTestId("approval-note-send")).toBeDisabled();
    await visitor.getByTestId("approval-note").fill(note);
    await visitor.route("**/a/*", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
    await visitor.getByTestId("approval-note-send").click();
    await expect(visitor.getByTestId("approval-problem")).toBeVisible();
    await expect(visitor.getByTestId("approval-note")).toHaveValue(note);
    await visitor.unroute("**/a/*");
    await visitor.getByTestId("approval-note-send").click();
    await decision(visitor, 1).toHaveAttribute("data-decision", "changes");
    await visitor.reload();
    await decision(visitor, 0).toHaveAttribute("data-decision", "approved");
    await expect(items(visitor).nth(1).getByTestId("approval-answer")).toContainText(note);
    await expect(visitor.getByTestId("approval-approve")).toHaveCount(0);

    // The team sees both answers.
    await team.goto(`${a.content(locale)}/${first}`);
    await expect(status(team)).toHaveAttribute("data-status", "approved");
    await expect(team.getByTestId("post-version")).toContainText(locale === "en" ? "Approved through the link sent to Mona" : "اعتُمدت عبر الرابط المرسل إلى منى");
    await team.goto(`${a.content(locale)}/${second}`);
    await expect(status(team)).toHaveAttribute("data-status", "changes_requested");
    await expect(team.getByTestId("post-version")).toContainText(note);
    await expect(team.getByTestId("post-markPosted")).toHaveCount(0);

    // Fixed, sent again from the post's page, approved, and marked as posted.
    await team.locator(`#field-caption_${locale}`).fill(`${topics[1]} 2`);
    await expect(team.getByTestId("post-send")).toBeDisabled();
    await team.getByTestId("post-save").click();
    await team.getByTestId("post-send").click();
    await team.getByTestId("send-create").click();
    const again = await team.getByTestId("send-dialog").getByTestId("approval-link-url").inputValue();
    expect(again).not.toContain(token);
    await team.getByTestId("send-done").click();
    await expect(team.getByTestId("post-version")).toHaveCount(2);
    const next = ok(await a.api.from("approval_items").select("link_id").eq("post_id", second).is("decision", null).single())!.link_id as string;
    expect(runLocalJob("previews", next)).toBe("ready");
    await visitor.goto(again);
    await expect(items(visitor)).toHaveCount(1);
    await expect(items(visitor)).toContainText(`${topics[1]} 2`);
    await visitor.getByTestId("approval-approve").click();
    await decision(visitor, 0).toHaveAttribute("data-decision", "approved");
    await team.reload();
    await team.getByTestId("post-markPosted").click();
    await expect(status(team)).toHaveAttribute("data-status", "posted");
  });
}

test("late answers: a withdrawn link, a second answer, approving the rest, and an unknown link", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await agencyWithClient(browser);
  const mona = await a.contact("Mona", "en");
  const posts = [await a.post("One", "en"), await a.post("Two", "en"), await a.post("Three", "en")];
  const visitor = await (await browser.newContext(PHONE)).newPage();

  // Withdrawn while the client has it open.
  const withdrawn = await a.send(mona, [posts[0]]);
  await visitor.goto(`/en/a/${withdrawn.token}`);
  await expect(items(visitor)).toHaveCount(1);
  await a.page.goto(`${a.content("en")}/${posts[0]}`);
  await a.page.getByTestId("approval-link-withdraw").click();
  await a.page.getByTestId("approval-link-withdraw-confirm").click();
  await expect(status(a.page)).toHaveAttribute("data-status", "ready");
  await expect(a.page.getByTestId("approval-link-url")).toHaveCount(0);
  await expect(a.page.getByTestId("post-version")).toContainText("The link was withdrawn before an answer.");
  await visitor.getByTestId("approval-approve").click();
  await expect(visitor.getByTestId("approval-unavailable")).toBeVisible();
  await expect(items(visitor)).toHaveCount(0);
  expect(ok(await a.api.from("posts").select("status").eq("id", posts[0]).single())!.status).toBe("ready");

  // The same page for a link that never was, in the language of its address.
  const gone = await visitor.getByTestId("approval-unavailable").innerText();
  for (const bad of [withdrawn.token, "0".repeat(64), "nonsense"]) {
    await visitor.goto(`/en/a/${bad}`);
    expect(await visitor.getByTestId("approval-unavailable").innerText()).toBe(gone);
    expect(await visitor.title()).toBe("This link is no longer available");
  }
  await visitor.goto(`/ar/a/${"0".repeat(64)}`);
  await expect(visitor.getByTestId("approval-unavailable")).toContainText("لم يعد هذا الرابط متاحًا");

  // Answered in one tab, then again in another: the second is shown the first answer.
  const { token } = await a.send(mona, posts);
  await visitor.goto(`/en/a/${token}`);
  const late = await visitor.context().newPage();
  await late.goto(`/en/a/${token}`);
  await visitor.getByTestId("approval-changes").first().click();
  await visitor.getByTestId("approval-note").fill("Shorter, please.");
  await visitor.getByTestId("approval-note-send").click();
  await decision(visitor, 0).toHaveAttribute("data-decision", "changes");
  await items(late).first().getByTestId("approval-approve").click();
  await expect(items(late).first().getByTestId("approval-problem")).toContainText("already answered");
  await decision(late, 0).toHaveAttribute("data-decision", "changes");
  await expect(items(late).first()).toContainText("Shorter, please.");

  // The rest at once, after a question.
  await expect(late.getByTestId("approval-progress")).toHaveText("1 of 3 answered");
  await late.getByTestId("approval-approve-all").click();
  await expect(late.getByRole("dialog")).toContainText("Approve 2 posts?");
  await late.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  // Gone from the page, not only fading: a tap while it closes counts as one outside it.
  await expect(late.getByRole("dialog")).toHaveCount(0);
  await decision(late, 1).toHaveAttribute("data-decision", "none");
  await late.getByTestId("approval-approve-all").click();
  await late.getByTestId("approval-approve-all-confirm").click();
  await expect(late.getByTestId("approval-progress")).toContainText("Every post is answered");
  const statuses = ok(await a.api.from("posts").select("id, status").in("id", posts))!;
  expect(posts.map((id) => statuses.find((p) => p.id === id)!.status)).toEqual(["changes_requested", "approved", "approved"]);
});

test("the team's side: what stops sending, recorded approvals, moved dates, waiting time, and viewers", async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await agencyWithClient(browser, { brandKit: false });
  const team = a.page;
  const board = `${a.content("en")}?month=2027-01`;
  const day = team.getByTestId("day-2027-01-04");
  const tick = (topic: string) => day.getByTestId("post-card").filter({ hasText: topic }).getByTestId("post-select").click();
  const mona = await a.contact("Mona", "en");
  const good = await a.post("Ready one", "en");
  const empty = ok(await a.api.rpc("create_post", { _client: a.client, _channel: "instagram", _language: "en", _content: { topic: "No caption" }, _on: "2027-01-04", _time: null })) as string;
  const otherClient = ok(await a.api.rpc("create_client", { _agency: a.agency, _name: "Sahel" })) as string;
  await a.post("Of Sahel", "en", [], otherClient);

  // Posts of two clients cannot share a link.
  await team.goto(board);
  await tick("Ready one");
  await tick("Of Sahel");
  await expect(team.getByTestId("send-problem")).toContainText("different clients");
  await expect(team.getByTestId("send-open")).toBeDisabled();
  await tick("Of Sahel");

  // No brand kit yet.
  await team.getByTestId("send-open").click();
  await expect(team.getByTestId("send-needs-brand").getByRole("link")).toHaveAttribute("href", `/en/app/${a.agency}/brand-kit`);
  ok(await a.api.rpc("save_brand_kit", { _agency: a.agency, _display_name: "Nile Studio", _primary: "#0f766e", _accent: "#445566", _contact: "", _footer: "", _logo_light: null, _logo_dark: null }));

  // A post with something to fix is named, and nothing is sent.
  await team.goto(board);
  await tick("Ready one");
  await tick("No caption");
  await team.getByTestId("send-open").click();
  await team.getByTestId("send-create").click();
  await expect(team.getByTestId("send-not-ready").getByRole("link")).toHaveText(["No caption"]);
  expect(ok(await a.api.from("approval_links").select("id"))).toEqual([]);
  await team.goto(`${a.content("en")}/${empty}`);
  await expect(team.getByTestId("post-send")).toBeDisabled();
  await expect(team.getByTestId("post-record")).toBeDisabled();

  // How long the client has had it, which moving the date does not reset. The team is told that the
  // client saw another date.
  const { link, token } = await a.send(mona, [good]);
  ageApprovalLinkForTest(link, 3);
  await team.goto(`${a.content("en")}/${good}`);
  await expect(team.getByTestId("post-date-changed")).toHaveCount(0);
  await team.locator("#scheduleDate").fill("2027-01-06");
  await team.getByTestId("schedule-save").click();
  await expect(team.getByTestId("post-date-changed")).toContainText("Mon, Jan 4");
  await team.goto(board);
  await expect(team.getByTestId("day-2027-01-06").getByTestId("post-status")).toHaveText("With client (3 days)");
  await expect(team.getByTestId("day-2027-01-06").getByTestId("post-select")).toHaveCount(0);

  // An approval by phone counts only for the text that was on screen.
  await team.goto(`${a.content("en")}/${good}`);
  await team.getByTestId("post-record").click();
  await team.locator("#recordNote").fill("TEAM-ONLY: by phone");
  await team.getByTestId("record-submit").click();
  await expect(status(team)).toHaveAttribute("data-status", "approved");
  await expect(team.getByTestId("post-version")).toContainText("Approval recorded by Omar Owner");
  await expect(team.getByTestId("post-version")).toContainText("TEAM-ONLY: by phone");
  await expect(team.getByTestId("post-date-changed")).toBeVisible();
  const visitor = await (await browser.newContext(PHONE)).newPage();
  await visitor.goto(`/en/a/${token}`);
  await decision(visitor, 0).toHaveAttribute("data-decision", "approved");
  expect(await visitor.content()).not.toContain("TEAM-ONLY");

  const changed = await a.post("Changes under you", "en");
  await team.goto(`${a.content("en")}/${changed}`);
  await team.getByTestId("post-record").click();
  await expect(team.getByTestId("record-submit")).toBeEnabled();
  ok(await a.api.rpc("save_post", { _post: changed, _base: 1, _content: { topic: "Changes under you", caption_en: "Something else." } }));
  await team.getByTestId("record-submit").click();
  await expect(team.getByTestId("record-conflict")).toBeVisible();
  expect(ok(await a.api.from("posts").select("status").eq("id", changed).single())!.status).toBe("draft");
  await team.getByTestId("record-read-again").click();
  await expect(team.locator("#field-caption_en")).toHaveValue("Something else.");
  await team.getByTestId("post-record").click();
  await team.getByTestId("record-submit").click();
  await expect(status(team)).toHaveAttribute("data-status", "approved");

  // A viewer follows the approval, and is never handed the link.
  const waiting = await a.post("With Mona", "en");
  const secret = await a.send(mona, [waiting]);
  const email = uniqueEmail("approvalviewer");
  const invite = await inviteMember(team, { agencyId: a.agency, email, role: "viewer" });
  const viewer = await (await browser.newContext()).newPage();
  await signUp(viewer, { name: "Vera Viewer", email, password });
  await viewer.waitForURL(/\/app\/new-agency$/);
  await acceptInvite(viewer, invite);
  const viewerId = ok(await a.api.from("agency_members").select("user_id").eq("agency_id", a.agency).eq("role", "viewer").single())!.user_id as string;
  ok(await a.api.rpc("set_client_members", { _client: a.client, _user_ids: [viewerId] }));
  await viewer.goto(`${a.content("en")}/${waiting}`);
  await expect(viewer.getByTestId("post-version")).toContainText("Sent to Mona, waiting for an answer");
  await expect(viewer.getByTestId("post-link")).toContainText("0 of 1 answered");
  for (const id of ["approval-link-url", "approval-link-whatsapp", "approval-link-withdraw", "post-record"]) await expect(viewer.getByTestId(id)).toHaveCount(0);
  expect(await viewer.content()).not.toContain(secret.token);
  await viewer.goto(board);
  await expect(viewer.getByTestId("month-view")).toBeVisible();
  await expect(viewer.getByTestId("post-select")).toHaveCount(0);
  // An editor is given the address on the same page.
  await team.goto(`${a.content("en")}/${waiting}`);
  await expect(team.getByTestId("approval-link-url")).toHaveValue(`http://localhost:3000/en/a/${secret.token}`);
});
