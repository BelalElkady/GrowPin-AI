import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { createAgency, createClient, loseWorkObjectForTest, setPostStatusForTest, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";
const mp4 = readFileSync("e2e/fixtures/sample.mp4");

const upload = (page: Page, name: string, mimeType: string, buffer: Buffer) => page.getByTestId("file-upload").setInputFiles({ name, mimeType, buffer });
const items = (page: Page) => page.getByTestId("post-file");
const item = (page: Page, name: string) => items(page).filter({ hasText: name });

// A QuickTime video starts with an ftyp box of brand "qt  ".
const mov = Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from("ftypqt  "), Buffer.alloc(8), Buffer.alloc(64)]);

test("designs and links on a post: upload, refuse, keep typed text, ask on an approved post", async ({ browser }) => {
  test.setTimeout(240_000);
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Files Owner", email: uniqueEmail("filesowner"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Files Agency" });
  await createClient(owner, agencyId, "Nakhla");
  await owner.goto(`/en/app/${agencyId}/content`);
  await owner.getByTestId("new-post").click();
  await owner.locator("#postTopic").fill("Winter launch");
  await owner.getByTestId("new-post-submit").click();
  await owner.waitForURL(/\/content\/[0-9a-f-]{36}$/);
  const post = owner.url();
  const postId = post.split("/").pop()!;
  const png = await owner.screenshot();

  // Text typed and not yet saved stays while a file goes up, and saving it afterwards is no conflict.
  await owner.locator("#field-caption_en").fill("Typed before the upload.");
  // Saving waits until the page has been read again, so the reading is held back here.
  let asked = () => {};
  let release = () => {};
  const reading = new Promise<void>((resolve) => (asked = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  const page = (url: URL) => url.pathname.endsWith(`/content/${postId}`);
  await owner.route(page, async (route) => {
    const headers = route.request().headers();
    if (route.request().method() === "GET" && headers.rsc === "1" && !headers["next-router-prefetch"]) {
      asked();
      await released;
    }
    await route.continue();
  });
  await upload(owner, "design.png", "image/png", png);
  await reading;
  await owner.waitForTimeout(1000);
  await expect(owner.getByTestId("post-save")).toBeDisabled();
  release();
  await expect(owner.getByTestId("post-save")).toBeEnabled();
  await owner.unroute(page);
  const image = item(owner, "design.png").locator("img");
  await expect(image).toBeVisible();
  // It really loads from storage, so the security policy lets it.
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  await expect(owner.locator("#field-caption_en")).toHaveValue("Typed before the upload.");
  // Save is off while it is saving too, so the answer is awaited: a reload before it would cut the save off.
  const answered = owner.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/content/"));
  await owner.getByTestId("post-save").click();
  await (await answered).finished();
  await expect(owner.getByTestId("post-save")).toBeDisabled();
  await expect(owner.getByTestId("post-conflict")).toHaveCount(0);
  await owner.reload();
  await expect(owner.locator("#field-caption_en")).toHaveValue("Typed before the upload.");

  // A video plays from storage too.
  await upload(owner, "clip.mp4", "video/mp4", mp4);
  const video = item(owner, "clip.mp4").locator("video");
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.duration || 0)).toBeCloseTo(2, 1);
  expect(await video.evaluate((el: HTMLVideoElement) => el.videoWidth)).toBe(320);

  // What a file is comes from its bytes: a text file called .png is not an image.
  await upload(owner, "notes.png", "image/png", Buffer.from("these are only some words"));
  await expect(owner.getByTestId("files-error")).toContainText("PNG, JPEG, WebP, GIF, MP4");
  await expect(items(owner)).toHaveCount(2);
  await upload(owner, "clip.mov", "video/quicktime", mov);
  await expect(owner.getByTestId("files-error")).toContainText("Use MP4, or paste a link");
  await expect(items(owner)).toHaveCount(2);

  // The server reads the stored bytes itself: what the browser checked is not taken on trust.
  await owner.route("**/storage/v1/object/work-files/**", (route) =>
    route.continue({ headers: { ...route.request().headers(), "content-type": "image/png" }, postData: Buffer.from("these are only some words") }),
  );
  await upload(owner, "swapped.png", "image/png", png);
  await expect(owner.getByTestId("files-error")).toContainText("This file type is not supported.");
  await expect(items(owner)).toHaveCount(2);
  await owner.unroute("**/storage/v1/object/work-files/**");

  // A link too long to keep is refused whole, not cut short and saved broken.
  await owner.locator("#linkUrl").fill(`https://drive.example.com/${"a".repeat(2100)}`);
  await owner.getByTestId("link-add").click();
  await expect(owner.getByTestId("files-error")).toContainText("2,000");
  await expect(items(owner)).toHaveCount(2);

  // Links: only https.
  await owner.locator("#linkUrl").fill("http://drive.example.com/raw");
  await owner.getByTestId("link-add").click();
  await expect(owner.getByTestId("files-error")).toBeVisible();
  await expect(items(owner)).toHaveCount(2);
  await owner.locator("#linkUrl").fill("https://drive.example.com/raw");
  await owner.locator("#linkName").fill("Raw video");
  // Reading the page again keeps each file's address, so nothing is downloaded twice or restarts. An
  // address signed a second later would differ.
  const addresses = () => Promise.all([image.getAttribute("src"), video.getAttribute("src")]);
  const before = await addresses();
  await owner.waitForTimeout(1100);
  await owner.getByTestId("link-add").click();
  await expect(item(owner, "Raw video").getByRole("link")).toHaveAttribute("href", "https://drive.example.com/raw");
  await expect(owner.getByTestId("files-error")).toHaveCount(0);
  await expect(owner.locator("#linkUrl")).toHaveValue("");
  expect(await addresses()).toEqual(before);

  // Removing asks first.
  await item(owner, "Raw video").getByTestId("file-remove").click();
  await owner.getByTestId("files-confirm").click();
  await expect(items(owner)).toHaveCount(2);

  // An approved post: adding and removing warn like editing its text does, and either drafts it again.
  const warning = "The client approved this version. Editing it means asking them again.";
  setPostStatusForTest(postId, "approved");
  await owner.goto(post);
  await upload(owner, "second.png", "image/png", png);
  await expect(owner.getByRole("dialog")).toContainText(warning);
  await owner.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(items(owner)).toHaveCount(2);
  await expect(owner.getByTestId("post-status")).toHaveAttribute("data-status", "approved");
  await upload(owner, "second.png", "image/png", png);
  await owner.getByTestId("files-confirm").click();
  await expect(items(owner)).toHaveCount(3);
  await expect(owner.getByTestId("post-status")).toHaveAttribute("data-status", "draft");
  setPostStatusForTest(postId, "approved");
  await owner.goto(post);
  await item(owner, "second.png").getByTestId("file-remove").click();
  await expect(owner.getByRole("dialog")).toContainText(warning);
  await owner.getByTestId("files-confirm").click();
  await expect(items(owner)).toHaveCount(2);
  await expect(owner.getByTestId("post-status")).toHaveAttribute("data-status", "draft");

  // While the client has it, the designs are only shown.
  setPostStatusForTest(postId, "with_client");
  await owner.goto(post);
  await expect(items(owner)).toHaveCount(2);
  for (const id of ["file-upload", "link-add", "file-remove"]) await expect(owner.getByTestId(id)).toHaveCount(0);

  // A file whose address cannot be signed says so, and the rest of the page still works.
  loseWorkObjectForTest(postId, "clip.mp4");
  await owner.reload();
  await expect(item(owner, "clip.mp4")).toContainText("Preview unavailable");
  await expect(item(owner, "design.png").locator("img")).toBeVisible();

  // Arabic.
  setPostStatusForTest(postId, "draft");
  await owner.goto(post.replace("/en/", "/ar/"));
  await expect(owner.locator("html")).toHaveAttribute("dir", "rtl");
  await upload(owner, "clip.mov", "video/quicktime", mov);
  await expect(owner.getByTestId("files-error")).toContainText("MP4");
  await upload(owner, "تصميم.png", "image/png", png);
  await expect(items(owner)).toHaveCount(3);
});
