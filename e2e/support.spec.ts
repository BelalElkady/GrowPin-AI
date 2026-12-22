import { createClient as createApi } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { createAgency, createClient, grantPlatformAdmin, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

// A post sent to the client through the API, as the agency's owner.
async function postWithClient(email: string, agency: string, client: string) {
  const api = createApi(process.env.E2E_LOCAL_SUPABASE_URL!, process.env.E2E_LOCAL_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const signedIn = await api.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  const call = async (name: string, args: object) => {
    const { data, error } = await api.rpc(name, args);
    if (error) throw new Error(error.message);
    return data as string;
  };
  await call("save_brand_kit", { _agency: agency, _display_name: "Nile Studio", _primary: "#0f766e", _accent: "#445566", _contact: "", _footer: "", _logo_light: null, _logo_dark: null });
  const contact = await call("save_client_contact", { _client: client, _id: null, _name: "Mona", _role: "", _language: "en", _email: null, _phone: null });
  const postId = await call("create_post", { _client: client, _channel: "instagram", _language: "en", _content: { topic: "Winter", caption_en: "Hello" }, _on: "2027-01-04", _time: null });
  const link = await call("create_approval_link", { _contact: contact, _posts: [postId], _bases: [1] });
  return { postId, token: await call("approval_link_token", { _link: link }) };
}

test("an owner lets support look at one client; support reads only that client, every view is logged, and revoking ends it", async ({ browser }) => {
  test.setTimeout(150_000);
  const owner = await (await browser.newContext()).newPage();
  const support = await (await browser.newContext()).newPage();

  const ownerEmail = uniqueEmail("supowner");
  await signUp(owner, { name: "Support Owner", email: ownerEmail, password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Support Agency" });
  const clientUrl = await createClient(owner, agencyId, "Visible Client");
  const otherUrl = await createClient(owner, agencyId, "Hidden Client");

  const supportEmail = uniqueEmail("supstaff");
  await signUp(support, { name: "GrowPin Support", email: supportEmail, password });
  await support.waitForURL(/\/en\/app\/new-agency$/);
  await grantPlatformAdmin(supportEmail);

  // Before any grant: support has no way in.
  await support.goto(clientUrl);
  await expect(support.getByTestId("no-access")).toBeVisible();
  await support.goto("/en/admin/support");
  await expect(support.getByTestId("support-none")).toBeVisible();

  // The owner grants access for 24 hours.
  await owner.goto(clientUrl);
  await expect(owner.getByTestId("support-panel")).toBeVisible();
  await owner.getByTestId("support-hours").selectOption("24");
  await owner.getByTestId("support-grant").click();
  await expect(owner.getByTestId("support-grant-row")).toHaveAttribute("data-status", "active");
  await expect(owner.getByTestId("support-views")).toContainText("Not opened yet");

  // Support finds it in the admin list and opens the client, read only.
  await support.goto("/en/admin/support");
  await expect(support.getByTestId("support-open-row")).toContainText("Visible Client");
  await support.getByTestId("support-open-link").click();
  await expect(support.getByTestId("support-banner")).toContainText("Visible Client");
  await expect(support.getByTestId("client-name")).toHaveText("Visible Client");
  await expect(support.getByTestId("run-open")).toHaveCount(0);
  await expect(support.getByTestId("assign-open")).toHaveCount(0);
  await expect(support.getByTestId("support-panel")).toHaveCount(0);
  // The agency's other client stays closed.
  await support.goto(otherUrl);
  await expect(support.getByTestId("client-not-found")).toBeVisible();

  // A post the client has: support follows its approval, and is never handed the link.
  const { token, postId } = await postWithClient(ownerEmail, agencyId, clientUrl.split("/").pop()!);
  await support.goto(`/en/app/${agencyId}/content/${postId}`);
  await expect(support.getByTestId("post-link")).toContainText("0 of 1 answered");
  await expect(support.getByTestId("post-version")).toContainText("Sent to Mona, waiting for an answer");
  const noActions = ["approval-link-url", "approval-link-copy", "approval-link-whatsapp", "approval-link-withdraw", "post-actions", "post-save", "schedule-save", "comment-add"];
  for (const id of noActions) await expect(support.getByTestId(id)).toHaveCount(0);
  expect(await support.content()).not.toContain(token);
  await support.goto(`/en/app/${agencyId}/content?month=2027-01`);
  await expect(support.getByTestId("post-card").filter({ visible: true })).toHaveCount(1);
  await expect(support.getByTestId("post-select")).toHaveCount(0);
  expect(await support.content()).not.toContain(token);
  // The owner, on the same page, has all of them.
  await owner.goto(`/en/app/${agencyId}/content/${postId}`);
  for (const id of noActions) await expect(owner.getByTestId(id)).toHaveCount(id === "post-save" ? 0 : 1);
  await owner.goto(clientUrl);

  // The owner sees the views in the audit trail.
  await owner.reload();
  await expect(owner.getByTestId("support-views")).toContainText(/Opened \d+ times?/);

  // Revoking ends access at once.
  await owner.getByTestId("support-grant-row").getByRole("button").click();
  await expect(owner.getByTestId("support-grant-row")).toHaveAttribute("data-status", "revoked");
  await support.goto(clientUrl);
  await expect(support.getByTestId("no-access")).toBeVisible();
  await support.goto("/en/admin/support");
  await expect(support.getByTestId("support-none")).toBeVisible();
});

test("the support panel shows for the owner, in English and Arabic", async ({ page }) => {
  await signUp(page, { name: "Panel Owner", email: uniqueEmail("panelowner"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Panel Agency" });
  const url = await createClient(page, agencyId, "Panel Client");
  await page.goto(url);
  await expect(page.getByTestId("support-panel")).toBeVisible();
  await page.goto(url.replace("/en/", "/ar/"));
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("support-panel")).toBeVisible();
});
