import { expect, test } from "@playwright/test";
import {
  acceptInvite,
  createAgency,
  createClient,
  inviteMember,
  signUp,
  uniqueEmail,
} from "./helpers";

const password = "Passw0rd!x";
const csvName = "تقرير الحملة.csv";

test("client documents and data files: upload, parse, mask, cite, delete", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const owner = await (await browser.newContext()).newPage();
  const viewer = await (await browser.newContext()).newPage();

  await signUp(owner, {
    name: "Sara Owner",
    email: uniqueEmail("owner"),
    password,
  });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Delta Digital" });
  const clientUrl = `${await createClient(owner, agencyId, "Delta Foods")}?tab=profile`;
  await owner.goto(clientUrl);

  // A server call that fails mid-flight surfaces an error instead of failing silently
  const dropActions = (route: import("@playwright/test").Route) =>
    route.request().method() === "POST" &&
    route.request().headers()["next-action"]
      ? route.abort()
      : route.continue();
  await owner.route("**/projects/**", dropActions);
  await owner.getByTestId("doc-upload").setInputFiles({
    name: "lost.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("never registered"),
  });
  await expect(owner.getByTestId("upload-error")).toContainText(
    "Something went wrong",
  );
  await owner.unroute("**/projects/**", dropActions);

  // A text document is parsed and shown as ready
  await owner.getByTestId("doc-upload").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Brand voice: warm"),
  });
  await expect(owner.getByTestId("doc-status-notes.txt")).toHaveText("Ready");

  // A corrupt document ends failed with a readable reason, and can be deleted
  await owner.getByTestId("doc-upload").setInputFiles({
    name: "broken.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from([1, 2, 3]),
  });
  await expect(owner.getByTestId("doc-status-broken.docx")).toContainText(
    "could not read",
  );
  await owner.getByTestId("doc-delete-broken.docx").click();
  await expect(owner.getByTestId("doc-row-broken.docx")).toHaveCount(0);

  // An unsupported type is refused before anything is uploaded
  await owner.getByTestId("doc-upload").setInputFiles({
    name: "deck.key",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("x"),
  });
  await expect(owner.getByTestId("upload-error")).toContainText(
    "This file type is not supported",
  );
  await expect(owner.getByTestId("doc-row-deck.key")).toHaveCount(0);

  // A data file with an Arabic name and a spreadsheet MIME: summary, masked email
  await owner.getByTestId("data-kind").selectOption("crm");
  await owner.getByTestId("data-upload").setInputFiles({
    name: csvName,
    mimeType: "application/vnd.ms-excel",
    buffer: Buffer.from(
      "Campaign name,Email,Spend\nSummer,a@x.com,100\nWinter,b@y.com,50",
    ),
  });
  await expect(owner.getByTestId(`data-summary-${csvName}`)).toContainText(
    "2 rows",
  );
  await expect(owner.getByTestId(`data-summary-${csvName}`)).toContainText(
    "150",
  );
  await expect(owner.getByTestId(`data-masked-${csvName}`)).toContainText(
    "Email",
  );
  expect(await owner.locator("body").innerText()).not.toContain("a@x.com");
  expect(await owner.content()).not.toContain("b@y.com");

  // A fact can cite the document; the label names it
  await owner.getByTestId("profile-field-industry").fill("Food delivery");
  await owner.getByTestId("profile-source-industry").selectOption("from_document");
  await expect(
    owner.getByTestId("profile-ref-industry").locator("option"),
  ).toHaveText(["notes.txt"]);
  await owner.getByTestId("client-save").click();
  await expect(owner.getByTestId("profile-saved-industry")).toBeVisible();
  await expect(owner.getByTestId("profile-label-industry")).toContainText(
    "From document · notes.txt",
  );
  // Re-saving keeps the citation instead of failing
  await owner.getByTestId("profile-field-industry").fill("Food and drink");
  await owner.getByTestId("client-save").click();
  await expect(owner.getByTestId("profile-saved-industry")).toBeVisible();
  await owner.reload();
  await expect(owner.getByTestId("profile-label-industry")).toContainText(
    "From document · notes.txt",
  );

  // A viewer assigned to the client sees the lists, not the controls
  const email = uniqueEmail("viewer");
  const link = await inviteMember(owner, { agencyId, email, role: "viewer" });
  await signUp(viewer, { name: "Viewer User", email, password });
  await viewer.waitForURL(/\/en\/app\/new-agency$/);
  await acceptInvite(viewer, link);
  await owner.goto(clientUrl);
  await owner.getByTestId("assign-open").click();
  await owner.getByRole("checkbox", { name: /Viewer User/ }).click();
  await owner.getByTestId("assign-submit").click();
  await expect(owner.getByTestId("assign-dialog")).toBeHidden();
  await viewer.goto(clientUrl);
  await expect(viewer.getByTestId("doc-row-notes.txt")).toBeVisible();
  await expect(viewer.getByTestId(`data-row-${csvName}`)).toBeVisible();
  await expect(viewer.getByTestId("doc-upload")).toHaveCount(0);
  await expect(viewer.getByTestId("data-upload")).toHaveCount(0);
  await expect(viewer.getByTestId("doc-delete-notes.txt")).toHaveCount(0);
  expect(await viewer.content()).not.toContain("a@x.com");

  // Arabic: rtl page, the same rows, no raw email
  await owner.goto(clientUrl.replace("/en/", "/ar/"));
  await expect(owner.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(owner.getByTestId("doc-status-notes.txt")).toContainText(
    /[\u0600-\u06FF]/,
  );
  // The size uses the page language's unit, not a hardcoded Latin one
  await expect(owner.getByTestId("doc-row-notes.txt")).toContainText("بايت");
  await expect(owner.getByTestId("doc-row-notes.txt")).not.toContainText("KB");
  expect(await owner.content()).not.toContain("a@x.com");

  // Deleting the cited document turns the fact outdated
  await owner.goto(clientUrl);
  await owner.getByTestId("doc-delete-notes.txt").click();
  await expect(owner.getByTestId("doc-row-notes.txt")).toHaveCount(0);
  await expect(owner.getByTestId("profile-label-industry")).toContainText(
    "Outdated",
  );
  await expect(owner.getByTestId("profile-label-industry")).not.toContainText(
    "notes.txt",
  );
  await owner.getByTestId(`data-delete-${csvName}`).click();
  await expect(owner.getByTestId(`data-row-${csvName}`)).toHaveCount(0);
});
