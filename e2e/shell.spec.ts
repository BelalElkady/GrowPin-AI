import { expect, test } from "@playwright/test";
import { acceptInvite, createAgency, inviteMember, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

test("create agency, home counts, coming soon, switcher, RTL sidebar", async ({
  page,
  browser,
}) => {
  // Several pages and a language switch; the 30 s default is tight on a busy machine.
  test.setTimeout(90_000);
  const email = uniqueEmail("shell");
  await signUp(page, {
    name: "Shell User",
    email,
    password,
  });
  await expect(page).toHaveURL(/\/en\/app\/new-agency$/);

  const id = await createAgency(page, { name: "Nile Digital", country: "Egypt" });
  await expect(page).toHaveURL(new RegExp(`/en/app/${id}$`));
  await expect(page.getByTestId("agency-name")).toHaveText("Nile Digital");
  await expect(page.getByTestId("count-clients")).toHaveText("0");
  await expect(page.getByTestId("count-members")).toHaveText("1");

  // The deliverables list (empty for a new agency)
  await page.getByTestId("nav-deliverables").click();
  await expect(page.getByTestId("deliverables-empty")).toBeVisible();

  // Sidebar side: left in en, right in ar
  const vw = page.viewportSize()!.width;
  const enBox = (await page.getByTestId("sidebar").boundingBox())!;
  expect(enBox.x).toBeLessThan(vw / 2);
  await page.goto(`/ar/app/${id}`);
  await expect(page.locator("html[dir=rtl]")).toHaveCount(1);
  const arBox = (await page.getByTestId("sidebar").boundingBox())!;
  expect(arBox.x).toBeGreaterThan(vw / 2);

  // One agency each: no way to a second one of their own
  await page.goto("/en/app/new-agency");
  await expect(page).toHaveURL(new RegExp(`/en/app/${id}$`));

  // Joining another person's agency, switching, and landing on the last one used
  const other = await (await browser.newContext()).newPage();
  await signUp(other, { name: "Giza Owner", email: uniqueEmail("giza"), password });
  await expect(other).toHaveURL(/\/en\/app\/new-agency$/);
  const id2 = await createAgency(other, { name: "Giza Media" });
  await acceptInvite(page, await inviteMember(other, { agencyId: id2, email, role: "strategist" }));
  await expect(page.getByTestId("agency-name")).toHaveText("Giza Media");
  await page.getByTestId("agency-switcher").click();
  await page.getByTestId(`agency-option-${id}`).click();
  await expect(page).toHaveURL(new RegExp(`/en/app/${id}$`));
  await expect(page.getByTestId("agency-name")).toHaveText("Nile Digital");
  await page.goto("/en/app");
  await expect(page).toHaveURL(new RegExp(`/en/app/${id}$`));
  await page.goto(`/en/app/${id2}`);
  await page.goto("/en/app");
  await expect(page).toHaveURL(new RegExp(`/en/app/${id2}$`));
});

test("unknown and malformed agency ids show the no-access panel", async ({
  page,
}) => {
  await signUp(page, {
    name: "Shell User",
    email: uniqueEmail("noaccess"),
    password,
  });
  await expect(page).toHaveURL(/\/en\/app\/new-agency$/);
  await page.goto("/en/app/00000000-0000-0000-0000-000000000000");
  await expect(page.getByTestId("no-access")).toBeVisible();
  await expect(page.getByTestId("no-access")).toContainText(
    "You don't have access to this agency",
  );
  await page.goto("/en/app/not-a-uuid");
  await expect(page.getByTestId("no-access")).toBeVisible();
});

test("mobile: sidebar opens in a sheet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await signUp(page, {
    name: "Mobile User",
    email: uniqueEmail("mobile"),
    password,
  });
  await expect(page).toHaveURL(/\/en\/app\/new-agency$/);
  await createAgency(page, { name: "Mobile Agency" });
  await expect(page.getByTestId("sidebar")).toBeHidden();
  await page.getByTestId("mobile-menu").click();
  await page.getByRole("dialog").getByTestId("nav-deliverables").click();
  await expect(page.getByTestId("deliverables-empty")).toBeVisible();
});

test("the sidebar is an icon rail that opens on hover and can be kept open", async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page, { name: "Rail User", email: uniqueEmail("rail"), password });
  await expect(page).toHaveURL(/\/en\/app\/new-agency$/);
  await createAgency(page, { name: "Rail Agency" });

  const panel = page.getByTestId("sidebar-panel");
  const width = async () => Math.round((await panel.boundingBox())!.width);
  await page.mouse.move(700, 400); // away from the sidebar
  await expect.poll(width).toBe(56); // collapsed to icons
  // The page does not shift: the rail keeps its place while the panel opens over the content.
  const mainX = (await page.locator("main").boundingBox())!.x;

  await page.getByTestId("nav-clients").hover();
  await expect.poll(width).toBe(256);
  await expect(page.getByTestId("nav-clients")).toContainText("Projects");
  expect((await page.locator("main").boundingBox())!.x).toBe(mainX);

  await page.mouse.move(700, 400);
  await expect.poll(width).toBe(56);

  // A click keeps working on the rail, and the panel closes again afterwards.
  await page.getByTestId("nav-deliverables").click();
  await expect(page.getByTestId("deliverables-empty")).toBeVisible();
  // Choosing a link closes the rail at once, even with the pointer still on it, so the page's left
  // edge is not left under the open panel.
  await expect.poll(width).toBe(56);
  await page.mouse.move(700, 400);
  await expect.poll(width).toBe(56);
  // Coming back to the rail opens it again.
  await page.getByTestId("nav-clients").hover();
  await expect.poll(width).toBe(256);
  await page.mouse.move(700, 400);
  await expect.poll(width).toBe(56);

  // Keep it open: it stays open without the pointer, shifts the page, and is remembered.
  await page.getByTestId("nav-home").hover();
  await page.getByTestId("sidebar-pin").click();
  await page.mouse.move(700, 400);
  await expect.poll(width).toBe(256);
  // The page makes room as the rail finishes opening (a short animation).
  await expect.poll(async () => (await page.locator("main").boundingBox())!.x).toBeGreaterThan(mainX);
  await page.reload();
  await page.mouse.move(700, 400);
  await expect.poll(width).toBe(256);

  // And back to the rail.
  await page.getByTestId("sidebar-pin").click();
  await page.mouse.move(700, 400);
  await expect.poll(width).toBe(56);
});
