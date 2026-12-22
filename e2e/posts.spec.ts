import { expect, type Page, test } from "@playwright/test";
import { acceptInvite, createAgency, createClient, inviteMember, setPostStatusForTest, signIn, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

// Creates a post through the dialog on the content page and returns its page's address.
async function newPost(page: Page, content: string, o: { topic: string; date?: string }): Promise<string> {
  await page.goto(content);
  await page.getByTestId("new-post").click();
  await page.locator("#postTopic").fill(o.topic);
  if (o.date) await page.locator("#postDate").fill(o.date);
  await page.getByTestId("new-post-submit").click();
  await page.waitForURL(/\/content\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("post-title")).toHaveText(o.topic);
  return page.url();
}

async function save(page: Page) {
  // The button is also disabled while the save is on its way, so wait for the server's answer first.
  const answered = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/content/"));
  await page.getByTestId("post-save").click();
  await (await answered).finished();
  await expect(page.getByTestId("post-save")).toBeDisabled();
}

const status = (page: Page) => page.getByTestId("post-status");

// A moved card shows on its new day at once; only this message says the server has taken the move.
const moveTaken = (page: Page) => expect(page.locator("[data-sonner-toast]").filter({ hasText: /Moved to|نُقل إلى/ })).toBeVisible();

test("posts in English and Arabic: create, edit, move, comment, review; conflicts and viewers", async ({ browser }) => {
  test.setTimeout(240_000);
  const ownerEmail = uniqueEmail("postowner");
  const viewerEmail = uniqueEmail("postviewer");
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Posts Owner", email: ownerEmail, password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Posts Agency" });
  const clientUrl = await createClient(owner, agencyId, "Nakhla");
  await owner.goto(`${clientUrl}?tab=contacts`);
  await owner.getByTestId("internal-review").click();
  await expect(owner.getByTestId("internal-review")).toBeEnabled();

  const posts = { en: "", ar: "" };
  for (const locale of ["en", "ar"] as const) {
    const month = `/${locale}/app/${agencyId}/content?month=2027-01`;
    const topic = locale === "en" ? "Winter launch" : "إطلاق الشتاء";
    const caption = locale === "en" ? "Our winter menu is here." : "قائمة الشتاء وصلت.";

    await owner.goto(month);
    await expect(owner.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
    await expect(owner.getByTestId("timezone-prompt")).toBeVisible();
    posts[locale] = await newPost(owner, month, { topic, date: "2027-01-05" });
    await expect(status(owner)).toHaveAttribute("data-status", "draft");

    // The caption is missing until it is written, and its length is counted as it is typed.
    const field = owner.locator(`#field-caption_${locale}`);
    await expect(field).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
    await expect(owner.getByTestId("post-issues")).toBeVisible();
    await field.fill("a".repeat(2201));
    // The figures are isolated as one left-to-right run, so Arabic cannot turn them round.
    await expect(owner.getByTestId(`count-caption_${locale}`).locator('bdi[dir="ltr"]')).toHaveText("2201 / 2200");
    await expect(owner.getByTestId("post-issues")).toContainText("2201");
    await field.fill(caption);
    await expect(owner.getByTestId("post-issues")).toHaveCount(0);
    await save(owner);
    await owner.reload();
    await expect(owner.locator(`#field-caption_${locale}`)).toHaveValue(caption);

    await owner.getByTestId("comment-body").fill(locale === "en" ? "Check the price." : "راجعوا السعر.");
    await owner.getByTestId("comment-add").click();
    await expect(owner.getByTestId("post-comment")).toContainText("Posts Owner");
    await expect(owner.getByTestId("comment-body")).toHaveValue("");

    // Moving by the menu, the keyboard's way.
    await owner.goto(month);
    const from = owner.getByTestId("day-2027-01-05").getByTestId("post-card").filter({ hasText: topic });
    await from.getByTestId("post-menu").focus();
    await owner.keyboard.press("Enter");
    await owner.getByTestId("post-move").press("Enter");
    await owner.locator("#moveDate").fill("2027-01-12");
    await owner.getByTestId("move-submit").press("Enter");
    const moved = owner.getByTestId("day-2027-01-12").getByTestId("post-card").filter({ hasText: topic });
    await expect(moved).toBeVisible();
    await moveTaken(owner);
    await owner.reload();
    await expect(moved).toBeVisible();
    await expect(from).toHaveCount(0);

    // Internal review, approved by a manager.
    await owner.goto(posts[locale]);
    await owner.getByTestId("post-submit").click();
    await expect(status(owner)).toHaveAttribute("data-status", "internal_review");
    await owner.getByTestId("post-approve").click();
    await expect(status(owner)).toHaveAttribute("data-status", "ready");
  }

  // The client's tab shows the same posts, without a client to choose.
  await owner.goto(`${clientUrl}?tab=content&month=2027-01`);
  await expect(owner.getByTestId("day-2027-01-12").getByTestId("post-card")).toHaveCount(2);
  await expect(owner.getByTestId("filter-client")).toHaveCount(0);
  await owner.getByTestId("month-next").click();
  await expect(owner.getByTestId("month-title")).toHaveText("February 2027");
  await expect(owner).toHaveURL(/tab=content/);

  // Filters and the list view.
  const content = `/en/app/${agencyId}/content?month=2027-01`;
  await owner.goto(content);
  await owner.getByTestId("filter-status").selectOption("approved");
  await owner.getByTestId("filter-apply").click();
  await expect(owner.getByTestId("day-2027-01-12")).toBeVisible();
  await expect(owner.getByTestId("day-2027-01-12").getByTestId("post-card")).toHaveCount(0);
  await owner.goto(content);
  await owner.getByTestId("view-list").click();
  await expect(owner.getByTestId("post-list").getByTestId("post-card")).toHaveCount(2);

  // A post with no date has its own row, and dragging it to a day gives it one.
  const teaserUrl = await newPost(owner, content, { topic: "Teaser" });
  await owner.goto(content);
  const teaser = owner.getByTestId("post-card").filter({ hasText: "Teaser" });
  await expect(owner.getByTestId("undated-posts").getByTestId("post-card")).toHaveCount(1);
  await owner.getByTestId("undated-posts").getByTestId("post-card").dragTo(owner.getByTestId("day-2027-01-20"));
  await expect(owner.getByTestId("day-2027-01-20").getByTestId("post-card")).toContainText("Teaser");
  await expect(owner.getByTestId("undated-posts")).toHaveCount(0);
  await moveTaken(owner);
  await owner.reload();
  await expect(owner.getByTestId("day-2027-01-20").getByTestId("post-card")).toContainText("Teaser");

  // A phone shows the month as a list by day.
  await owner.setViewportSize({ width: 390, height: 844 });
  await expect(owner.getByTestId("day-2027-01-20")).toBeHidden();
  await expect(owner.getByTestId("agenda-2027-01-20")).toContainText("Teaser");
  await owner.setViewportSize({ width: 1280, height: 720 });
  await expect(teaser.filter({ visible: true })).toHaveCount(1);

  // The date and time can be changed on the post's page too.
  await owner.goto(posts.en);
  await owner.locator("#scheduleDate").fill("2027-01-12");
  await owner.locator("#scheduleTime").fill("18:45");
  await owner.getByTestId("schedule-save").click();
  await expect(owner.locator("[data-sonner-toast]").first()).toBeVisible();
  await owner.reload();
  await expect(owner.locator("#scheduleTime")).toHaveValue("18:45");

  // Two people edit one post: the second is refused and keeps what they typed.
  const second = await (await browser.newContext()).newPage();
  await signIn(second, { email: ownerEmail, password });
  await second.waitForURL(/\/app\/[0-9a-f-]{36}/);
  await owner.goto(posts.en);
  await second.goto(posts.en);
  await owner.locator("#field-caption_en").fill("The first person's caption.");
  await save(owner);
  await second.locator("#field-caption_en").fill("The second person's caption.");
  await second.getByTestId("post-save").click();
  await expect(second.getByTestId("post-conflict")).toBeVisible();
  await expect(second.locator("#field-caption_en")).toHaveValue("The second person's caption.");
  // Something else refreshing the page keeps it too.
  await second.getByTestId("comment-body").fill("I was editing this.");
  await second.getByTestId("comment-add").click();
  await expect(second.getByTestId("post-comment")).toHaveCount(2);
  await expect(second.locator("#field-caption_en")).toHaveValue("The second person's caption.");
  await second.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await second.getByTestId("conflict-copy").click();
  await expect.poll(() => second.evaluate(() => navigator.clipboard.readText())).toContain("The second person's caption.");
  await second.getByTestId("conflict-reload").click();
  await expect(second.locator("#field-caption_en")).toHaveValue("The first person's caption.");

  // Approved by the client: editing asks first, and saving sends it back to draft.
  const postId = posts.en.split("/").pop()!;
  setPostStatusForTest(postId, "approved");
  await owner.goto(posts.en);
  await expect(owner.locator("#field-caption_en")).not.toBeEditable();
  await expect(owner.getByTestId("post-save")).toHaveCount(0);
  await owner.getByTestId("post-markPosted").click();
  await expect(status(owner)).toHaveAttribute("data-status", "posted");
  await expect(owner.getByTestId("post-locked")).toBeVisible();
  await expect(owner.getByTestId("schedule-save")).toHaveCount(0);
  await owner.getByTestId("post-unmarkPosted").click();
  await expect(status(owner)).toHaveAttribute("data-status", "approved");
  await owner.getByTestId("post-edit").click();
  await expect(owner.getByRole("dialog")).toContainText("The client approved this version. Editing it means asking them again.");
  await owner.getByTestId("post-confirm").click();
  await owner.locator("#field-caption_en").fill("A changed caption.");
  await save(owner);
  await expect(status(owner)).toHaveAttribute("data-status", "draft");

  // With the client: nothing to edit; a move refused by the database goes back with a message.
  await owner.goto(content);
  const card = owner.getByTestId("day-2027-01-12").getByTestId("post-card").filter({ hasText: "Winter launch" });
  await expect(card).toBeVisible();
  // Someone else marked it posted after this page was opened.
  setPostStatusForTest(postId, "posted");
  await card.getByTestId("post-menu").click();
  await owner.getByTestId("post-move").click();
  await owner.locator("#moveDate").fill("2027-01-25");
  await owner.getByTestId("move-submit").click();
  await expect(owner.locator("[data-sonner-toast]").filter({ hasText: "This post cannot be changed" })).toBeVisible();
  await expect(card).toBeVisible();
  await expect(card.getByTestId("post-menu")).toBeFocused();
  await expect(owner.getByTestId("day-2027-01-25").getByTestId("post-card")).toHaveCount(0);
  setPostStatusForTest(postId, "with_client");
  await owner.goto(posts.en);
  await expect(owner.locator("#field-caption_en")).not.toBeEditable();
  await expect(owner.getByTestId("post-locked")).toBeVisible();

  // A viewer assigned to the client reads, and has no controls.
  const link = await inviteMember(owner, { agencyId, email: viewerEmail, role: "viewer" });
  const viewer = await (await browser.newContext()).newPage();
  await signUp(viewer, { name: "Vera Viewer", email: viewerEmail, password });
  await viewer.waitForURL(/\/app\/new-agency$/);
  await acceptInvite(viewer, link);
  await owner.goto(clientUrl);
  await owner.getByTestId("assign-open").click();
  await owner.getByRole("checkbox", { name: "Vera Viewer" }).click();
  await owner.getByTestId("assign-submit").click();
  await expect(owner.getByTestId("client-members")).toContainText("Vera Viewer");

  await viewer.goto(content);
  const seen = viewer.getByTestId("day-2027-01-12").getByTestId("post-card").first();
  await expect(seen).toHaveAttribute("draggable", "false");
  await expect(viewer.getByTestId("post-menu")).toHaveCount(0);
  await expect(viewer.getByTestId("new-post")).toHaveCount(0);
  await expect(viewer.getByTestId("timezone-prompt")).toHaveCount(0);
  await viewer.goto(posts.ar.replace("/ar/", "/en/"));
  await expect(viewer.getByTestId("post-form")).toContainText("قائمة الشتاء وصلت.");
  await expect(viewer.getByTestId("post-comment")).toHaveCount(1);
  for (const id of ["post-actions", "post-save", "comment-add", "comment-body", "schedule-save"]) await expect(viewer.getByTestId(id)).toHaveCount(0);
  // A draft with no caption: what needs fixing is for those who can fix it.
  await viewer.goto(teaserUrl);
  await expect(viewer.getByTestId("post-title")).toHaveText("Teaser");
  await expect(viewer.getByTestId("post-issues")).toHaveCount(0);
  await expect(viewer.getByTestId("post-form").locator("input, textarea")).toHaveCount(0);

  // A draft that was never sent can be deleted.
  await owner.goto(posts.ar);
  await owner.getByTestId("post-delete").click();
  await owner.getByTestId("post-confirm").click();
  await owner.waitForURL(/\/ar\/app\/[0-9a-f-]{36}\/content$/);
  await owner.goto(posts.ar);
  await expect(owner.getByTestId("post-not-found")).toBeVisible();
});

test("a post's notes, review rights, a status that changes while typing, and focus after a move", async ({ browser }) => {
  test.setTimeout(240_000);
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Review Owner", email: uniqueEmail("revowner"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Review Agency" });
  const clientUrl = await createClient(owner, agencyId, "Nakhla");
  const content = `/en/app/${agencyId}/content?month=2027-01`;
  const post = await newPost(owner, content, { topic: "Winter launch", date: "2027-01-05" });
  const postId = post.split("/").pop()!;

  // Only what the client never sees is called a note for the team.
  const notes = owner.getByTestId("post-group-notes");
  for (const field of ["category", "pillar", "visual_direction"]) await expect(notes.locator(`#field-${field}`)).toHaveCount(1);
  for (const field of ["format", "cta"]) {
    await expect(owner.locator(`#field-${field}`)).toHaveCount(1);
    await expect(notes.locator(`#field-${field}`)).toHaveCount(0);
  }

  // Without internal review there is nothing to send for review.
  await expect(owner.getByTestId("post-delete")).toBeVisible();
  await expect(owner.getByTestId("post-submit")).toHaveCount(0);

  // The client gets the post while someone is typing: the text stays, with a way to keep it.
  const refresh = async () => {
    await owner.getByTestId("comment-body").fill("Still here.");
    await owner.getByTestId("comment-add").click();
    await expect(owner.getByTestId("comment-body")).toHaveValue("");
  };
  await owner.locator("#field-caption_en").fill("Typed but not saved.");
  setPostStatusForTest(postId, "with_client");
  await refresh();
  await expect(owner.getByTestId("post-stranded")).toBeVisible();
  await expect(owner.getByTestId("post-save-first")).toHaveCount(0);
  await expect(owner.getByTestId("post-stranded").getByTestId("conflict-copy")).toBeVisible();
  await expect(owner.getByTestId("post-stranded").getByTestId("conflict-reload")).toBeVisible();
  await expect(owner.locator("#field-caption_en")).toHaveValue("Typed but not saved.");
  await expect(owner.getByTestId("post-issues")).toHaveCount(0);

  // The same with an approval: the text can still be saved, after the warning.
  setPostStatusForTest(postId, "draft");
  await owner.reload();
  await owner.locator("#field-caption_en").fill("Typed before the approval.");
  setPostStatusForTest(postId, "approved");
  await refresh();
  await expect(owner.getByTestId("post-stranded")).toBeVisible();
  await owner.getByTestId("post-edit").click();
  await owner.getByTestId("post-confirm").click();
  await expect(owner.getByTestId("post-stranded")).toHaveCount(0);
  await save(owner);
  await expect(status(owner)).toHaveAttribute("data-status", "draft");
  await expect(owner.locator("#field-caption_en")).toHaveValue("Typed before the approval.");

  // How long the client has had it.
  setPostStatusForTest(postId, "with_client", 3);
  await owner.goto(content);
  await expect(owner.getByTestId("day-2027-01-05").getByTestId("post-status")).toHaveText("With client (3 days)");

  // A moved card keeps the keyboard where it was.
  const card = (day: string) => owner.getByTestId(`day-${day}`).getByTestId("post-card");
  await card("2027-01-05").getByTestId("post-menu").press("Enter");
  await owner.getByTestId("post-move").press("Enter");
  await owner.locator("#moveDate").fill("2027-01-19");
  await owner.getByTestId("move-submit").press("Enter");
  await expect(card("2027-01-19").getByTestId("post-menu")).toBeFocused();
  await moveTaken(owner);
  await expect(card("2027-01-19").getByTestId("post-menu")).toBeFocused();

  // A strategist edits, but does not approve.
  await owner.goto(`${clientUrl}?tab=contacts`);
  await owner.getByTestId("internal-review").click();
  await expect(owner.getByTestId("internal-review")).toBeEnabled();
  setPostStatusForTest(postId, "draft");
  await owner.goto(post);
  await owner.getByTestId("post-submit").click();
  await expect(status(owner)).toHaveAttribute("data-status", "internal_review");
  await expect(owner.getByTestId("post-approve")).toBeVisible();

  const email = uniqueEmail("revstrategist");
  const link = await inviteMember(owner, { agencyId, email, role: "strategist" });
  const strategist = await (await browser.newContext()).newPage();
  await signUp(strategist, { name: "Sami Strategist", email, password });
  await strategist.waitForURL(/\/app\/new-agency$/);
  await acceptInvite(strategist, link);
  await owner.goto(clientUrl);
  await owner.getByTestId("assign-open").click();
  await owner.getByRole("checkbox", { name: "Sami Strategist" }).click();
  await owner.getByTestId("assign-submit").click();
  await expect(owner.getByTestId("client-members")).toContainText("Sami Strategist");
  await strategist.goto(post);
  await expect(strategist.getByTestId("post-return")).toBeVisible();
  await expect(strategist.getByTestId("post-approve")).toHaveCount(0);
});
