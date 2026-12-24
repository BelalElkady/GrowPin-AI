import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  acceptInvite,
  ageApprovalLinkForTest,
  approvalLinkIdForTest,
  expireApprovalLinkForTest,
  holdPreviewsForTest,
  inviteMember,
  localServiceClient,
  lockPreviewQueue,
  runLocalJob,
  signIn,
  signUp,
  sizeWorkFileForTest,
  uniqueEmail,
} from "./helpers";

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
    const rows = ok(await api.from("posts").select("id, edit_version").in("id", posts))!;
    const bases = posts.map((id) => rows.find((p) => p.id === id)!.edit_version as number);
    const link = ok(await api.rpc("create_approval_link", { _contact: who, _posts: posts, _bases: bases })) as string;
    return { link, token: ok(await api.rpc("approval_link_token", { _link: link })) as string };
  };
  const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  await signIn(page, { email, password });
  await page.waitForURL(/\/app\/[0-9a-f-]{36}/);
  return { api, email, agency, client, contact, post, send, page, content: (locale: string) => `/${locale}/app/${agency}/content` };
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
    const panel = team.getByTestId("send-dialog").getByTestId("approval-link");
    const { url, link } = await (async () => {
      const unlock = lockPreviewQueue();
      try {
        await team.getByTestId("send-create").click();
        await expect(panel).toHaveAttribute("data-state", "live");
        const url = await panel.getByTestId("approval-link-url").inputValue();
        const link = approvalLinkIdForTest(url.split("/").pop()!);
        holdPreviewsForTest(link, true);
        return { url, link };
      } finally {
        unlock();
      }
    })();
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
      if (r.url().includes("/a/")) reads++;
    });
    const hide = (hidden: boolean) => visitor.evaluate((h) => Object.defineProperty(document, "hidden", { configurable: true, get: () => h }), hidden);
    await hide(true);
    await visitor.waitForTimeout(500);
    reads = 0;
    await visitor.waitForTimeout(6500);
    expect(reads).toBe(0);
    await hide(false);

    const token = url.split("/").pop()!;
    holdPreviewsForTest(link, false);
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

    // The sender's bell has one message with both counts, and opens the client's content.
    await team.goto(`/${locale}/app/${a.agency}`);
    await expect(team.getByTestId("bell-count")).toHaveText("1");
    await team.getByTestId("bell").click();
    const told = team.getByTestId("bell-menu").locator('[data-testid^="bell-item-"]');
    await expect(told).toHaveCount(1);
    await expect(told).toContainText(
      locale === "en" ? "Mona (Nakhla) answered: 1 approved, 1 needs changes." : "وصل رد من منى (Nakhla): اعتماد منشور واحد، وطلب تعديل منشور واحد.",
    );
    await expect(told).not.toContainText(note);
    await told.click();
    await expect(team).toHaveURL(new RegExp(`/${locale}/app/${a.agency}/content\\?client=${a.client}&month=2027-01$`));
    await expect(team.getByTestId("post-card").filter({ hasText: topics[0], visible: true })).toBeVisible();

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
    await expect(status(team)).toHaveText(locale === "en" ? "Posted" : "تم النشر");
    // The status filter calls it the same.
    await team.goto(`${board}&status=posted`);
    await expect(team.getByTestId("filter-status").locator("option:checked")).toHaveText(locale === "en" ? "Posted" : "تم النشر");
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

test("a manager's bell counts the posts that wait now and opens their month, also after signing in", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await agencyWithClient(browser);
  const manager = a.page;
  // Two months from now, so never the month the page opens on by itself.
  const later = new Date();
  later.setUTCDate(1);
  later.setUTCMonth(later.getUTCMonth() + 2);
  const month = later.toISOString().slice(0, 7);
  ok(await a.api.rpc("set_client_internal_review", { _client: a.client, _on: true }));
  const posts = [await a.post("First to review", "en"), await a.post("Second to review", "en"), await a.post("Only a draft", "en")];
  for (const [i, day] of ["20", "10", "05"].entries()) ok(await a.api.rpc("schedule_post", { _post: posts[i], _on: `${month}-${day}`, _time: null }));

  const email = uniqueEmail("bellstrategist");
  const invite = await inviteMember(manager, { agencyId: a.agency, email, role: "strategist" });
  const strategist = await (await browser.newContext()).newPage();
  await signUp(strategist, { name: "Sami Strategist", email, password });
  await strategist.waitForURL(/\/app\/new-agency$/);
  await acceptInvite(strategist, invite);
  const strategistId = ok(await a.api.from("agency_members").select("user_id").eq("agency_id", a.agency).eq("role", "strategist").single())!.user_id as string;
  ok(await a.api.rpc("set_client_members", { _client: a.client, _user_ids: [strategistId] }));
  for (const id of posts.slice(0, 2)) {
    await strategist.goto(`${a.content("en")}/${id}`);
    await strategist.getByTestId("post-submit").click();
    await expect(status(strategist)).toHaveAttribute("data-status", "internal_review");
  }

  const told = manager.getByTestId("bell-menu").locator('[data-testid^="bell-item-"]');
  await manager.goto(`/en/app/${a.agency}`);
  await expect(manager.getByTestId("bell-count")).toHaveText("1");
  await manager.getByTestId("bell").click();
  await expect(told).toHaveCount(1);
  await expect(told).toContainText("2 posts of Nakhla wait for your review.");
  await manager.goto(`${a.content("en")}/${posts[1]}`);
  await manager.getByTestId("post-approve").click();
  await expect(status(manager)).toHaveAttribute("data-status", "ready");
  await manager.goto(`/en/app/${a.agency}`);
  await manager.getByTestId("bell").click();
  await expect(told).toContainText("1 post of Nakhla waits for your review.");
  await told.click();
  const address = `/en/app/${a.agency}/content?client=${a.client}&month=${month}`;
  await expect(manager).toHaveURL(address);
  await expect(manager.getByTestId("post-card").filter({ hasText: "First to review", visible: true })).toBeVisible();

  // The same address from an email, by someone signed out: kept through sign-in, with its filters. A
  // return address sent along by the browser counts for nothing.
  const outside = await browser.newContext({ extraHTTPHeaders: { "x-growpin-address": "https://evil.example/en/app" } });
  for (const target of [address, `/en/app/${a.agency}/projects/${a.client}?tab=contacts`]) {
    await outside.clearCookies();
    const page = await outside.newPage();
    await page.goto(target);
    await expect(page).toHaveURL(`/en/sign-in?next=${encodeURIComponent(target)}`);
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.getByTestId("auth-submit").click();
    await expect(page).toHaveURL(target);
  }
  for (const bad of ["https://evil.example/", "//evil.example/", "/%2F%2Fevil.example"]) {
    await outside.clearCookies();
    const page = await outside.newPage();
    await signIn(page, { email, password, next: bad });
    await page.waitForURL(/^http:\/\/localhost:3000\/en\/app(\/|$)/);
  }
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
  await expect(team.getByTestId("send-problem")).toContainText("different projects");
  await expect(team.getByTestId("send-open")).toBeDisabled();
  await tick("Of Sahel");

  // No brand kit yet.
  await team.getByTestId("send-open").click();
  await expect(team.getByTestId("send-needs-brand").getByRole("link")).toHaveAttribute("href", `/en/app/${a.agency}/projects/${a.client}?tab=profile#client-brand`);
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
  // The page was loaded again: its text is there before its buttons answer, so a first click can be lost.
  await expect(async () => {
    await team.getByTestId("post-record").click();
    await expect(team.getByTestId("record-submit")).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await team.getByTestId("record-submit").click();
  await expect(status(team)).toHaveAttribute("data-status", "approved");

  // The approval is taken away again, after a question. A page that still shows it cannot post it.
  const stale = await team.context().newPage();
  await stale.goto(`${a.content("en")}/${changed}`);
  await expect(stale.getByTestId("post-markPosted")).toBeEnabled();
  // A new page's pointer rests at (0, 0), on the sidebar rail, which can open over the button. Rest it
  // on the content.
  await stale.mouse.move(900, 300);
  await team.getByTestId("post-return").click();
  await expect(team.getByRole("dialog")).toContainText("takes the client's approval away");
  await team.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(team.getByRole("dialog")).toHaveCount(0);
  await expect(status(team)).toHaveAttribute("data-status", "approved");
  await team.getByTestId("post-return").click();
  await team.getByTestId("post-confirm").click();
  await expect(status(team)).toHaveAttribute("data-status", "draft");
  // The pointer may rest on the side menu in a new tab, and the open menu covers the button. A click never moves
  // the pointer off what covers it, so it is moved first, as a person would.
  await status(stale).hover();
  await stale.getByTestId("post-markPosted").click();
  await expect(stale.getByTestId("post-error")).toContainText("Only a post the client has approved can be marked as posted");
  expect(ok(await a.api.from("posts").select("status").eq("id", changed).single())!.status).toBe("draft");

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

test("answers that cross: a stale approve-all, a typed request after someone else's answer, and an old page after a resend", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await agencyWithClient(browser);
  const mona = await a.contact("Mona", "en");
  const posts = [await a.post("One", "en"), await a.post("Two", "en"), await a.post("Three", "en")];
  const statuses = async () => {
    const rows = ok(await a.api.from("posts").select("id, status").in("id", posts))!;
    return posts.map((id) => rows.find((p) => p.id === id)!.status);
  };
  const phone = await browser.newContext({ ...PHONE, permissions: ["clipboard-read", "clipboard-write"] });
  const first = await phone.newPage();
  const late = await phone.newPage();
  const { token } = await a.send(mona, posts);
  await first.goto(`/en/a/${token}`);
  await late.goto(`/en/a/${token}`);

  // One post is answered in the first tab; the second still offers all three.
  await items(first).first().getByTestId("approval-approve").click();
  await decision(first, 0).toHaveAttribute("data-decision", "approved");
  await late.getByTestId("approval-approve-all").click();
  await expect(late.getByRole("dialog")).toContainText("Approve 3 posts?");
  await late.getByTestId("approval-approve-all-confirm").click();
  await expect(late.getByTestId("approval-all-problem")).toContainText("nothing was approved");
  await expect(late.getByTestId("approval-all-problem")).not.toContainText("This was already answered");
  await decision(late, 0).toHaveAttribute("data-decision", "approved");
  await decision(late, 1).toHaveAttribute("data-decision", "none");
  expect(await statuses()).toEqual(["approved", "with_client", "with_client"]);

  // A request typed while the other tab approves the same post is not lost.
  await items(late).nth(1).getByTestId("approval-changes").click();
  await late.getByTestId("approval-note").fill("The price is wrong: 20, not 25.");
  await items(first).nth(1).getByTestId("approval-approve").click();
  await decision(first, 1).toHaveAttribute("data-decision", "approved");
  await late.getByTestId("approval-note-send").click();
  await decision(late, 1).toHaveAttribute("data-decision", "approved");
  await expect(items(late).nth(1).getByTestId("approval-problem")).toContainText("already answered");
  await expect(late.getByTestId("approval-unsent-note")).toHaveValue("The price is wrong: 20, not 25.");
  await late.getByTestId("approval-unsent-copy").click();
  await expect.poll(() => late.evaluate(() => navigator.clipboard.readText())).toBe("The price is wrong: 20, not 25.");
  // A request that did go through is shown once, as the answer.
  await items(late).nth(2).getByTestId("approval-changes").click();
  await late.getByTestId("approval-note").fill("Bigger logo");
  await late.getByTestId("approval-note-send").click();
  await decision(late, 2).toHaveAttribute("data-decision", "changes");
  await expect(late.getByTestId("approval-unsent-note")).toHaveCount(1);

  // Withdrawn and sent again while the client still has the first page open: the old page answers
  // nothing, and the new link does.
  const again = await a.post("Resent", "en");
  const old = await a.send(mona, [again]);
  await first.goto(`/en/a/${old.token}`);
  await expect(items(first)).toHaveCount(1);
  ok(await a.api.rpc("withdraw_approval_link", { _link: old.link }));
  const fresh = await a.send(mona, [again]);
  await first.getByTestId("approval-approve").click();
  await expect(first.getByTestId("approval-unavailable")).toBeVisible();
  expect(ok(await a.api.from("posts").select("status, revision").eq("id", again).single())).toEqual({ status: "with_client", revision: 2 });
  await first.goto(`/en/a/${fresh.token}`);
  await first.getByTestId("approval-approve").click();
  await decision(first, 0).toHaveAttribute("data-decision", "approved");
});

test("sending: the selection lasts across months, and only what the sender saw goes out", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await agencyWithClient(browser);
  await a.contact("Mona", "en");
  const team = a.page;
  const card = (topic: string) => team.getByTestId("post-card").filter({ hasText: topic, visible: true });
  const january = await a.post("January one", "en");
  const february = await a.post("February one", "en");
  ok(await a.api.rpc("schedule_post", { _post: february, _on: "2027-02-16", _time: null }));
  const edit = async (id: string, base: number, topic: string) => ok(await a.api.rpc("save_post", { _post: id, _base: base, _content: { topic, caption_en: "Rewritten." } }));

  // Ticked in January, still ticked after February and back, and sent together in order.
  await team.goto(`${a.content("en")}?month=2027-01`);
  await card("January one").getByTestId("post-select").click();
  await team.getByTestId("month-next").click();
  await expect(team.getByTestId("month-title")).toHaveText("February 2027");
  await expect(team.getByTestId("send-bar")).toContainText("1 post selected");
  await card("February one").getByTestId("post-select").click();
  await expect(team.getByTestId("send-bar")).toContainText("2 posts selected");
  await team.getByTestId("month-previous").click();
  await expect(card("January one").getByTestId("post-select")).toHaveAttribute("data-state", "checked");

  // A colleague rewrites one after it was ticked: nothing is sent.
  await edit(february, 1, "February rewritten");
  await team.getByTestId("send-open").click();
  await expect(team.getByTestId("send-post")).toHaveText(["January one", "February one"]);
  await team.getByTestId("send-create").click();
  await expect(team.getByTestId("send-conflict")).toContainText("changed after you selected");
  expect(ok(await a.api.from("approval_links").select("id"))).toEqual([]);
  await team.getByTestId("send-read-again").click();
  await expect(team.getByTestId("send-dialog")).toHaveCount(0);
  await expect(team.getByTestId("send-bar")).toHaveCount(0);

  // The board reading itself again is not the sender reading the post: the tick keeps its version.
  await card("January one").getByTestId("post-select").click();
  await edit(january, 1, "January rewritten");
  const other = await a.post("Another", "en");
  ok(await a.api.rpc("schedule_post", { _post: other, _on: "2027-01-05", _time: null }));
  await card("January one").getByTestId("post-menu").click();
  await team.getByTestId("post-move").click();
  await team.locator("#moveDate").fill("2027-01-07");
  await team.getByTestId("move-submit").click();
  await expect(card("January rewritten")).toBeVisible();
  await team.getByTestId("send-open").click();
  await team.getByTestId("send-create").click();
  await expect(team.getByTestId("send-conflict")).toBeVisible();
  expect(ok(await a.api.from("approval_links").select("id"))).toEqual([]);

  // Read again and ticked again, both go.
  await team.getByTestId("send-read-again").click();
  await card("January rewritten").getByTestId("post-select").click();
  await team.getByTestId("month-next").click();
  await card("February rewritten").getByTestId("post-select").click();
  await team.getByTestId("send-open").click();
  await team.getByTestId("send-create").click();
  await expect(team.getByTestId("send-dialog").getByTestId("approval-link-answered")).toHaveText("0 of 2 answered");

  // The same on a post's own page.
  await team.goto(`${a.content("en")}/${other}`);
  await team.getByTestId("post-send").click();
  await edit(other, 1, "Another rewritten");
  await team.getByTestId("send-create").click();
  await expect(team.getByTestId("send-conflict")).toBeVisible();
  await team.getByTestId("send-read-again").click();
  await expect(team.locator("#field-topic")).toHaveValue("Another rewritten");
  await team.getByTestId("post-send").click();
  await team.getByTestId("send-create").click();
  await expect(team.getByTestId("send-dialog").getByTestId("approval-link")).toHaveAttribute("data-state", "live");
});

test("a link past its last day: the client is told, and its posts are free at once", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await agencyWithClient(browser);
  const team = a.page;
  const mona = await a.contact("Mona", "en");
  const names = ["Edited", "Resent", "Recorded", "Kept"];
  const ids: string[] = [];
  for (const n of names) ids.push(await a.post(n, "en"));
  const { link, token } = await a.send(mona, ids);
  const visitor = await (await browser.newContext(PHONE)).newPage();
  await visitor.goto(`/en/a/${token}`);
  await expect(items(visitor)).toHaveCount(4);
  expireApprovalLinkForTest(link);

  // The client: an answer from the open page, then the address itself.
  await items(visitor).first().getByTestId("approval-approve").click();
  await expect(visitor.getByTestId("approval-unavailable")).toBeVisible();
  await visitor.goto(`/en/a/${token}`);
  await expect(visitor.getByTestId("approval-unavailable")).toBeVisible();
  await expect(items(visitor)).toHaveCount(0);

  // The board calls them ready, also to its status filter, and they can be ticked.
  const board = `${a.content("en")}?month=2027-01`;
  await team.goto(`${board}&status=with_client`);
  await expect(team.getByTestId("month-view")).toBeVisible();
  await expect(team.getByTestId("post-card").filter({ visible: true })).toHaveCount(0);
  await team.goto(`${board}&status=ready`);
  await expect(team.getByTestId("post-card").filter({ visible: true })).toHaveCount(4);
  await expect(team.getByTestId("post-status").filter({ visible: true }).first()).toHaveText("Ready to send");
  // Nothing was written by looking.
  expect(ok(await a.api.from("posts").select("status").in("id", ids))!.every((p) => p.status === "with_client")).toBe(true);

  // Edited and saved on its page.
  await team.goto(`${a.content("en")}/${ids[0]}`);
  await expect(status(team)).toHaveAttribute("data-status", "ready");
  await expect(team.getByTestId("post-link")).toHaveCount(0);
  await expect(team.getByTestId("post-version")).toContainText("The link expired before an answer.");
  await team.locator("#field-caption_en").fill("Edited after the link ended.");
  await team.getByTestId("post-save").click();
  await expect(status(team)).toHaveAttribute("data-status", "draft");
  expect(ok(await a.api.from("posts").select("status").eq("id", ids[1]).single())!.status).toBe("ready");

  // Sent from the board and recorded, each from its own expired link.
  for (const [i, act] of [[1, "send"], [2, "record"]] as const) {
    expireApprovalLinkForTest((await a.send(mona, [ids[i]])).link);
    if (act === "send") {
      await team.goto(board);
      await team.getByTestId("post-card").filter({ hasText: names[i], visible: true }).getByTestId("post-select").click();
      await team.getByTestId("send-open").click();
      await team.getByTestId("send-create").click();
      await expect(team.getByTestId("send-dialog").getByTestId("approval-link")).toHaveAttribute("data-state", "live");
    } else {
      await team.goto(`${a.content("en")}/${ids[i]}`);
      await team.getByTestId("post-record").click();
      await team.getByTestId("record-submit").click();
      await expect(status(team)).toHaveAttribute("data-status", "approved");
      // Moved afterwards: nobody was shown the date of an approval that had no link.
      await team.locator("#scheduleDate").fill("2027-01-08");
      await team.getByTestId("schedule-save").click();
      await expect(team.getByTestId("post-date-changed")).toContainText("recorded for Mon, Jan 4");
      await expect(team.getByTestId("post-date-changed")).not.toContainText("The client was shown");
    }
  }
});

test("designs that cannot be prepared: the team tries again, and the client's page survives a failed reading", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await agencyWithClient(browser);
  const team = a.page;
  const mona = await a.contact("Mona", "en");
  const image = await team.screenshot();
  const id = await a.post("Broken design", "en", [{ name: "notes.png", mime: "image/png", bytes: Buffer.from("only words") }]);
  const { link, token } = await a.send(mona, [id]);
  await team.goto(`${a.content("en")}/${id}`);
  const panel = team.getByTestId("approval-link");
  await expect(panel).toHaveAttribute("data-preview", "preparing");
  const visitor = await (await browser.newContext(PHONE)).newPage();
  await visitor.goto(`/en/a/${token}`);
  await expect(visitor.getByTestId("approval-preparing")).toBeVisible();
  expect(runLocalJob("previews", link)).toBe("failed");
  await expect(panel).toHaveAttribute("data-preview", "failed");
  await expect(team.getByTestId("approval-link-preview")).toContainText("could not be prepared");
  await expect(visitor.getByTestId("approval-preparing")).toBeVisible();

  // Every reading of the client's page fails for a while: it says the same and keeps asking.
  let failed = 0;
  await visitor.route("**/a/*", (route) => {
    failed++;
    return route.fulfill({ status: 500, body: "down" });
  });
  await expect.poll(() => failed, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  await expect(visitor.getByTestId("approval-preparing")).toBeVisible();
  await visitor.unroute("**/a/*");

  // The file is put right, and Try again prepares it.
  const service = localServiceClient();
  const folder = `${a.agency}/${a.client}`;
  const [stored] = ok(await service.storage.from("work-files").list(folder))!;
  ok(await service.storage.from("work-files").update(`${folder}/${stored.name}`, image, { contentType: "image/png" }));
  await team.getByTestId("approval-link-retry").click();
  await expect(panel).toHaveAttribute("data-preview", "preparing");
  expect(runLocalJob("previews", link)).toBe("ready");
  await expect(panel).toHaveAttribute("data-preview", "ready");
  await expect(team.getByTestId("approval-link-retry")).toHaveCount(0);
  await expect(items(visitor)).toHaveCount(1);
});

test("the look of it: the tab icon, short values beside their labels, and one clock", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await agencyWithClient(browser);
  const team = a.page;
  const image = await team.screenshot();
  const contacts = { ar: await a.contact("منى", "ar"), en: await a.contact("Mona", "en") };
  const make = async (content: object, language: string) =>
    ok(await a.api.rpc("create_post", { _client: a.client, _channel: "instagram", _language: language, _content: content, _on: "2027-01-04", _time: "18:45" })) as string;
  const arabic = await make({ topic: "إطلاق الشتاء", caption_ar: "أهلًا", format: "Reel" }, "ar");
  const english = await make({ topic: "Winter", caption_en: "Hello", format: "ريل" }, "en");
  const visitor = await (await browser.newContext(PHONE)).newPage();
  // Which side of its box a text sits against.
  const side = (page: Page, text: string) =>
    page.getByText(text, { exact: true }).evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const [inner, outer] = [range.getBoundingClientRect(), el.getBoundingClientRect()];
      return { near: inner.left - outer.left < outer.right - inner.right ? "left" : "right", dir: getComputedStyle(el).direction };
    });
  const icon = (page: Page) => page.locator('link[rel="icon"]');

  // No logo: an empty icon. The page's side decides where a text starts, the text how it reads.
  const ar = await a.send(contacts.ar, [arabic]);
  const en = await a.send(contacts.en, [english]);
  await visitor.goto(`/ar/a/${ar.token}`);
  expect(await side(visitor, "Reel")).toEqual({ near: "right", dir: "ltr" });
  await expect(icon(visitor)).toHaveCount(1);
  await expect(icon(visitor)).toHaveAttribute("href", "data:,");
  await expect(visitor.locator('link[rel="apple-touch-icon"]')).toHaveCount(0);
  await visitor.goto(`/en/a/${en.token}`);
  expect(await side(visitor, "ريل")).toEqual({ near: "left", dir: "rtl" });
  await visitor.goto(`/en/a/${"0".repeat(64)}`);
  await expect(icon(visitor)).toHaveAttribute("href", "data:,");

  // With a logo, the logo. The app keeps its own.
  const logo = `${a.agency}/${randomUUID()}.png`;
  ok(await a.api.storage.from("brand-logos").upload(logo, image, { contentType: "image/png" }));
  ok(await a.api.rpc("save_brand_kit", { _agency: a.agency, _display_name: "Nile Studio", _primary: "#0f766e", _accent: "#445566", _contact: "", _footer: "", _logo_light: logo, _logo_dark: null }));
  await visitor.goto(`/en/a/${en.token}`);
  await expect(icon(visitor)).toHaveCount(1);
  const address = (await icon(visitor).getAttribute("href"))!;
  expect(address).toContain(logo);
  // The page's security policy lets a picture come from there.
  expect(await visitor.evaluate((src) => new Promise((done) => Object.assign(new Image(), { onload: () => done(true), onerror: () => done(false), src })), address)).toBe(true);

  // One clock on the team's page of a post.
  for (const [locale, id, time] of [["en", english, "6:45 PM"], ["ar", arabic, "6:45 م"]] as const) {
    await team.goto(`${a.content(locale)}/${id}`);
    const text = (await team.locator("main").innerText()).replace(/[\u202f\u00a0]/g, " ");
    expect(text).toContain(time);
    expect(text).not.toContain("18:45");
  }
  await expect(icon(team).first()).toHaveAttribute("href", /icon\.ico/);
});

test("the agency's team sees what the client sees and cannot answer; a signed-in stranger can", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await agencyWithClient(browser);
  const posts = [await a.post("One", "en"), await a.post("Two", "en")];
  const statuses = async () => {
    const rows = ok(await a.api.from("posts").select("id, status").in("id", posts))!;
    return posts.map((id) => rows.find((p) => p.id === id)!.status);
  };
  const { token } = await a.send(await a.contact("Mona", "en"), posts);
  const answers = ["approval-approve", "approval-changes", "approval-approve-all"];

  // The owner opens the client's link while signed in.
  await a.page.goto(`/en/a/${token}`);
  await expect(items(a.page)).toHaveCount(2);
  await expect(a.page.getByTestId("approval-team-note")).toContainText("signed in as part of the agency's team");
  for (const id of answers) await expect(a.page.getByTestId(id)).toHaveCount(0);
  expect(await a.page.locator("body").innerText()).not.toMatch(/growpin/i);
  // And one for a client who reads Arabic.
  const arabic = await a.send(await a.contact("منى", "ar"), [await a.post("ثلاثة", "ar")]);
  await a.page.goto(`/ar/a/${arabic.token}`);
  await expect(a.page.getByTestId("approval-team-note")).toContainText("فريق الوكالة");
  for (const id of answers) await expect(a.page.getByTestId(id)).toHaveCount(0);

  // Someone who signs in after opening it is told why, not that the connection failed, and keeps the text.
  const phone = await browser.newContext({ ...PHONE, permissions: ["clipboard-read", "clipboard-write"] });
  const early = await phone.newPage();
  await early.goto(`/en/a/${token}`);
  await expect(early.getByTestId("approval-team-note")).toHaveCount(0);
  await items(early).first().getByTestId("approval-changes").click();
  await early.getByTestId("approval-note").fill("Typed before signing in.");
  const other = await phone.newPage();
  await signIn(other, { email: a.email, password });
  await other.waitForURL(/\/app\/[0-9a-f-]{36}/);
  await early.getByTestId("approval-note-send").click();
  await expect(early.getByTestId("approval-team-note")).toBeInViewport();
  await expect(early.getByTestId("approval-unsent-note")).toHaveValue("Typed before signing in.");
  await expect(early.locator("body")).not.toContainText("connection");
  for (const id of answers) await expect(early.getByTestId(id)).toHaveCount(0);
  expect(await statuses()).toEqual(["with_client", "with_client"]);

  // Someone with an account of their own and no part in the agency answers like any client.
  const stranger = await (await browser.newContext(PHONE)).newPage();
  await signUp(stranger, { name: "Mona Client", email: uniqueEmail("stranger"), password });
  await stranger.waitForURL(/\/app\/new-agency$/);
  await stranger.goto(`/en/a/${token}`);
  await expect(stranger.getByTestId("approval-team-note")).toHaveCount(0);
  await items(stranger).first().getByTestId("approval-approve").click();
  await decision(stranger, 0).toHaveAttribute("data-decision", "approved");
  expect(await statuses()).toEqual(["approved", "with_client"]);
});

// What a new build does to a page that is already open: the ids of its server actions are gone. The
// request goes to the real server with an id it does not have, so the answer is Next's own.
async function forgetActions(page: Page) {
  const refused: { status: number; marker: string | undefined }[] = [];
  page.on("response", (r) => {
    if (r.request().method() === "POST" && r.url().includes("/a/")) refused.push({ status: r.status(), marker: r.headers()["x-nextjs-action-not-found"] });
  });
  await page.route("**/a/*", (route) =>
    route.request().method() === "POST" ? route.continue({ headers: { ...route.request().headers(), "next-action": "7f".padEnd(42, "0") } }) : route.continue(),
  );
  return refused;
}

test("a page from before a deploy says it must be reloaded, and keeps what was typed", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await agencyWithClient(browser);
  const posts = [await a.post("One", "en"), await a.post("Two", "en")];
  const { token } = await a.send(await a.contact("Mona", "en"), posts);
  const visitor = await (await browser.newContext({ ...PHONE, permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  await visitor.goto(`/en/a/${token}`);
  await items(visitor).nth(1).getByTestId("approval-changes").click();
  await visitor.getByTestId("approval-note").fill("The price is wrong.");
  const refused = await forgetActions(visitor);
  await visitor.getByTestId("approval-note-send").click();
  await expect(visitor.getByTestId("approval-stale")).toContainText("updated");
  expect(refused).toEqual([{ status: 409, marker: "1" }]);
  await expect(visitor.locator("body")).not.toContainText("connection");
  await expect(visitor.getByTestId("approval-unsent-note")).toHaveValue("The price is wrong.");
  await visitor.getByTestId("approval-unsent-copy").click();
  await expect.poll(() => visitor.evaluate(() => navigator.clipboard.readText())).toBe("The price is wrong.");
  // No answer from this page can arrive, so none is offered; it never reloads by itself here.
  for (const id of ["approval-approve", "approval-changes", "approval-approve-all"]) await expect(visitor.getByTestId(id)).toHaveCount(0);

  // Reloaded, it answers.
  await visitor.unroute("**/a/*");
  await visitor.getByTestId("approval-reload").click();
  await expect(visitor.getByTestId("approval-stale")).toHaveCount(0);
  await items(visitor).nth(1).getByTestId("approval-approve").click();
  await decision(visitor, 1).toHaveAttribute("data-decision", "approved");
});

test("a page left on Preparing across a deploy reloads itself, once", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await agencyWithClient(browser);
  const image = await a.page.screenshot();
  const { link, token } = await a.send(await a.contact("Mona", "en"), [await a.post("One", "en", [{ name: "design.png", mime: "image/png", bytes: image }])]);
  const visitor = await (await browser.newContext(PHONE)).newPage();
  let loads = 0;
  visitor.on("request", (r) => {
    if (r.isNavigationRequest() && r.url().includes("/a/")) loads++;
  });
  await visitor.goto(`/en/a/${token}`);
  await expect(visitor.getByTestId("approval-preparing")).toBeVisible();
  const refused = await forgetActions(visitor);
  await expect.poll(() => loads, { timeout: 20_000 }).toBe(2);
  // The reloaded page is refused too: it says so, goes on asking, and does not reload again.
  await expect(visitor.getByTestId("approval-stale")).toBeVisible();
  const before = refused.length;
  await expect.poll(() => refused.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(before + 2);
  expect(loads).toBe(2);
  await expect(visitor.getByTestId("approval-preparing")).toBeVisible();

  // Once its questions are understood again, it carries on by itself.
  await visitor.unroute("**/a/*");
  expect(runLocalJob("previews", link)).toBe("ready");
  await expect(items(visitor)).toHaveCount(1);
  await expect(visitor.getByTestId("approval-stale")).toHaveCount(0);
  await expect(visitor.getByTestId("approval-approve")).toBeEnabled();
});

test("a request typed on a link that ends is still there to copy", async ({ browser }) => {
  test.setTimeout(120_000);
  const a = await agencyWithClient(browser);
  const posts = [await a.post("One", "en"), await a.post("Two", "en")];
  const { link, token } = await a.send(await a.contact("Mona", "en"), posts);
  const visitor = await (await browser.newContext({ ...PHONE, permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  await visitor.goto(`/en/a/${token}`);
  await items(visitor).first().getByTestId("approval-changes").click();
  await items(visitor).first().getByTestId("approval-note").fill("Shorter, please.");
  await items(visitor).nth(1).getByTestId("approval-changes").click();
  await items(visitor).nth(1).getByTestId("approval-note").fill("Warmer colours.");
  ok(await a.api.rpc("withdraw_approval_link", { _link: link }));
  await items(visitor).first().getByTestId("approval-note-send").click();
  const gone = visitor.getByTestId("approval-unavailable");
  await expect(gone).toContainText("This link is no longer available");
  const notes = gone.getByTestId("approval-unsent-note");
  await expect(notes).toHaveCount(2);
  await expect(notes.first()).toHaveValue("Shorter, please.");
  await expect(notes.nth(1)).toHaveValue("Warmer colours.");
  await gone.getByTestId("approval-unsent-copy").first().click();
  await expect.poll(() => visitor.evaluate(() => navigator.clipboard.readText())).toBe("Shorter, please.");
  // Opened again it is the same page as for any link that ended.
  await visitor.reload();
  await expect(gone).toBeVisible();
  await expect(notes).toHaveCount(0);
});

test("the plan page shows the storage used, and says when it is nearly full and full", async ({ browser }) => {
  test.setTimeout(180_000);
  const a = await agencyWithClient(browser);
  const image = await a.page.screenshot();
  const post = await a.post("One", "en", [{ name: "design.png", mime: "image/png", bytes: image }]);
  const file = ok(await a.api.from("work_files").select("id").eq("post_id", post).single())!.id as string;
  const GB = 1024 ** 3;
  const meter = a.page.getByTestId("meter-storage");
  const open = (locale: string) => a.page.goto(`/${locale}/app/${a.agency}/billing`);

  for (const [bytes, state, en, ar] of [
    [GB * 2, "ok", "2 GB of 5 GB", "2 غ.ب من 5 غ.ب"],
    [GB * 4, "near", "4 GB of 5 GB", "4 غ.ب من 5 غ.ب"],
    [GB * 5 - 1, "near", "4.9 GB of 5 GB", "4.9 غ.ب من 5 غ.ب"],
    [GB * 5, "full", "5 GB of 5 GB", "5 غ.ب من 5 غ.ب"],
  ] as const) {
    sizeWorkFileForTest(file, bytes);
    for (const [locale, text] of [["en", en], ["ar", ar]] as const) {
      await open(locale);
      await expect(meter).toHaveAttribute("data-state", state);
      expect((await a.page.getByTestId("meter-storage-numbers").innerText()).replace(/[\u00a0\u202f]/g, " ")).toBe(text);
      await expect(a.page.getByTestId("meter-storage-note")).toHaveCount(state === "ok" ? 0 : 1);
    }
  }
  await open("en");
  await expect(a.page.getByTestId("meter-storage-note")).toContainText("never sent to a client can be removed");
  expect(await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // An upload is refused with the same advice, and following it frees the space.
  await a.page.goto(`${a.content("en")}/${post}`);
  await a.page.getByTestId("file-upload").setInputFiles({ name: "more.png", mimeType: "image/png", buffer: image });
  await expect(a.page.getByTestId("files-error")).toContainText("never sent to a client can be removed");
  await a.page.getByTestId("file-remove").click();
  await a.page.getByTestId("files-confirm").click();
  await expect(a.page.getByTestId("post-file")).toHaveCount(0);
  await open("en");
  await expect(meter).toHaveAttribute("data-state", "ok");
});
