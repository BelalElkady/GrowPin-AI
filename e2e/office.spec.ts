import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { answerInputsForTest, createAgency, createClient, runLocalJob, signUp, uniqueEmail } from "./helpers";

// The tests draw 3D without a graphics card: a small window keeps that from slowing the others down.
test.use({ viewport: { width: 900, height: 640 } });

const password = "Passw0rd!x";

async function owner(page: Page) {
  const email = uniqueEmail("office");
  await signUp(page, { name: "Office Owner", email, password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Office Agency" });
  const clientUrl = await createClient(page, agencyId, "Sahel Dental");
  answerInputsForTest(clientUrl.split("/").pop()!);
  return { agencyId, clientUrl };
}

async function startRun(page: Page, clientUrl: string) {
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type-option-lead_gen_90").click();
  await page.locator("#runBrief").fill("Grow new patient bookings.");
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

const person = (page: Page, id: string) => page.getByTestId(`office-person-${id}`);
const ready = (page: Page) => expect(page.getByTestId("office")).toHaveAttribute("data-state", "ready", { timeout: 30_000 });

// Test only: puts a run in the middle of its work, on the LOCAL stack.
function setRunForTest(runId: string, status: string, questions: string[], steps: Record<string, string>) {
  if (![runId, ...Object.keys(steps), ...Object.values(steps), status].every((v) => /^[a-z0-9:_-]+$/.test(v))) throw new Error("bad input");
  const rows = Object.entries(steps).map(([k, s]) => `((select agency_id from r), (select client_id from r), '${runId}', '${k}', '${s}')`);
  const sql =
    `delete from public.run_steps where run_id = '${runId}'; ` +
    `with r as (select agency_id, client_id from public.runs where id = '${runId}') insert into public.run_steps (agency_id, client_id, run_id, step_key, status) values ${rows.join(",")}; ` +
    `update public.runs set status = '${status}', questions = '${JSON.stringify(questions)}' where id = '${runId}'`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

test("the team is on a break until a deliverable is run, then goes back to work", async ({ page }) => {
  test.setTimeout(150_000);
  const asked: string[] = [];
  page.on("request", (r) => {
    if (/\/office\/.+\.glb/.test(r.url())) asked.push(r.url());
  });
  const { clientUrl } = await owner(page);
  await page.goto(clientUrl);
  // Nothing 3D is downloaded for people who never open the office.
  await expect(page.getByTestId("office-switch")).toHaveText("Open the office");
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);

  await page.getByTestId("office-switch").click();
  await ready(page);
  expect(asked.length).toBeGreaterThan(0);
  await expect(page.getByTestId("office-now")).toHaveText("The team is on a break. They go back to work when you run a deliverable.");
  await expect(page.getByTestId("office-people").locator('[data-mood="break"]')).toHaveCount(16);

  // The office stays open on this device: the run's page opens in it, with the Director called back.
  const runId = await startRun(page, clientUrl);
  await ready(page);
  await expect(person(page, "commercial_director")).toHaveAttribute("data-mood", "ready");
  await expect(person(page, "strategy")).toHaveAttribute("data-mood", "break");
  await person(page, "seo").click();
  await expect(page.getByTestId("office-not-in-run")).toContainText("SEO is not part of this deliverable");

  // On the project's page the same office shows the run and leads to it.
  await page.goto(clientUrl);
  await expect(page.getByTestId("project-office")).toContainText("Working on:");
  await expect(person(page, "commercial_director")).toHaveAttribute("data-mood", "ready");
  await page.getByTestId("office-open-run").click();
  await expect(page).toHaveURL(new RegExp(`/runs/${runId}$`));

  // The page follows the run by itself.
  setRunForTest(runId, "waiting_for_input", ["What is the budget?"], { plan: "completed", "brief:marketing": "completed", "brief:sales": "completed" });
  await expect(person(page, "commercial_director")).toHaveAttribute("data-mood", "asking", { timeout: 20_000 });
  await expect(page.getByTestId("office-now")).toHaveText("Commercial Director needs your answers.");
  await person(page, "commercial_director").click();
  await expect(page.getByTestId("run-questions")).toBeInViewport();
});

test("a finished run in the office: details, the diagram, Arabic, and the choice is remembered", async ({ page }) => {
  test.setTimeout(150_000);
  const { agencyId, clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl);
  expect(runLocalJob("run", runId)).toBe("done");
  await page.goto(`/en/app/${agencyId}/runs/${runId}`);
  // The diagram comes first.
  await expect(page.getByTestId("flow-canvas")).toBeVisible();
  await page.getByTestId("office-switch").click();
  await ready(page);
  await expect(page.getByTestId("flow-canvas")).toHaveCount(0);
  await expect(page.getByTestId("office-now")).toHaveText("The work is finished and the team is on a break.");
  await expect(person(page, "paid_media")).toHaveAttribute("data-mood", "done");
  await expect(person(page, "seo")).toHaveAttribute("data-mood", "break");
  // Clicking a person shows what clicking their box shows.
  await person(page, "paid_media").click();
  await expect(page.getByTestId("flow-details")).toHaveAttribute("data-step", "spec:paid_media");
  await expect(page.getByTestId("flow-details-narrative")).toContainText("FAKE-MODEL-OUTPUT narrative");

  await page.goto(`/ar/app/${agencyId}/runs/${runId}`);
  await ready(page);
  await expect(page.getByTestId("office-now")).toHaveText("انتهى العمل والفريق في استراحة.");
  await expect(person(page, "quality_reviewer")).toContainText("مراجع الجودة");
  await page.getByTestId("office-switch").click();
  await expect(page.getByTestId("flow-canvas")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("flow-canvas")).toBeVisible();

  // Someone who asked their device for less motion keeps the diagram, whatever was chosen before.
  await page.getByTestId("office-switch").click();
  await expect(page.getByTestId("office")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.getByTestId("flow-canvas")).toBeVisible();
  await expect(page.getByTestId("office-switch")).toHaveCount(0);
});

test("a finished run is watched again from the start to the end", async ({ page }) => {
  test.setTimeout(150_000);
  const { agencyId, clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl);
  await page.getByTestId("office-switch").click();
  await ready(page);
  // Only finished work can be replayed.
  await expect(page.getByTestId("replay-open")).toHaveCount(0);
  expect(runLocalJob("run", runId)).toBe("done");
  await expect(page.getByTestId("replay-open")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("replay-open").click();
  await expect(page.getByTestId("replay-label")).toHaveText("Replay");
  await expect(person(page, "commercial_director")).toHaveAttribute("data-mood", "working");
  await expect(person(page, "strategy")).toHaveAttribute("data-mood", "break");
  // Pausing keeps the moment; the bar goes to another one.
  await page.getByTestId("replay-play").click();
  await page.getByTestId("replay-time").fill("44");
  await expect(person(page, "strategy")).toHaveAttribute("data-mood", "done");
  await expect(page.getByTestId("office-now")).not.toHaveText("The work is finished and the team is on a break.");
  await page.getByTestId("replay-speed-4").click();
  await page.getByTestId("replay-play").click();
  await expect(page.getByTestId("office-now")).toHaveText("The work is finished and the team is on a break.");
  await expect(page.getByTestId("replay-play")).toHaveAccessibleName("Play again");
  await page.getByTestId("replay-close").click();
  await expect(page.getByTestId("replay-label")).toHaveCount(0);
  // The same in Arabic.
  await page.goto(`/ar/app/${agencyId}/runs/${runId}`);
  await ready(page);
  await page.getByTestId("replay-open").click();
  await expect(page.getByTestId("replay-label")).toHaveText("إعادة عرض");
});
