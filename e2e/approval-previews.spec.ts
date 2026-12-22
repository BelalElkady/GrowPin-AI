import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { ageObjectsForTest, localServiceClient, runLocalJob, uniqueEmail } from "./helpers";

// The worker's approval-link job through the real store against the LOCAL stack's Storage and
// database. No page shows a link yet, so everything is set up through the API.
const url = () => process.env.E2E_LOCAL_SUPABASE_URL!;
const newClient = () => createClient(url(), process.env.E2E_LOCAL_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWmjowAAAABJRU5ErkJggg==", "base64");
const pdf = Buffer.from("%PDF-1.4\n%offer\n");
const mp4 = readFileSync("e2e/fixtures/sample.mp4");
const words = Buffer.from("these are only some words");

function ok<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

test("the worker copies a link's files, signs them until the link ends, and clears them afterwards", async () => {
  test.setTimeout(180_000);
  const owner = newClient();
  ok(await owner.auth.signUp({ email: uniqueEmail("previews"), password: "Passw0rd!x", options: { data: { full_name: "Previews Owner" } } }));
  const agency = ok(await owner.rpc("create_agency", { _name: "Previews Agency" })) as string;
  const client = ok(await owner.rpc("create_client", { _agency: agency, _name: "Nakhla" })) as string;
  ok(await owner.rpc("save_brand_kit", { _agency: agency, _display_name: "Previews", _primary: "#112233", _accent: "#445566", _contact: "", _footer: "", _logo_light: null, _logo_dark: null }));
  const contact = ok(await owner.rpc("save_client_contact", { _client: client, _id: null, _name: "Mona", _role: "", _language: "en", _email: null, _phone: null })) as string;

  // Each file is uploaded and registered under a stated type, which the worker does not take on trust.
  async function post(files: { name: string; stated: string; bytes: Buffer }[]) {
    const id = ok(await owner.rpc("create_post", { _client: client, _channel: "instagram", _language: "en", _content: { topic: "Winter" }, _on: null, _time: null })) as string;
    for (const f of files) {
      const path = `${agency}/${client}/${randomUUID()}.${f.name.split(".").pop()}`;
      ok(await owner.storage.from("work-files").upload(path, f.bytes, { contentType: f.stated }));
      ok(await owner.rpc("register_work_file", { _post: id, _path: path, _name: f.name, _mime: f.stated }));
    }
    return id;
  }
  async function send(postId: string) {
    const { edit_version } = ok(await owner.from("posts").select("edit_version").eq("id", postId).single())!;
    const link = ok(await owner.rpc("create_approval_link", { _contact: contact, _posts: [postId], _bases: [edit_version] })) as string;
    const token = ok(await owner.rpc("approval_link_token", { _link: link })) as string;
    return { link, token };
  }
  type Page = { preparing: boolean; items: { files: { name: string; url: string }[] }[] };
  const page = async (token: string) => ok(await newClient().rpc("get_approval_page", { _token: token })) as unknown as Page;

  // The first is a PNG that says it is a JPEG.
  const files = [
    { name: "design.jpg", stated: "image/jpeg", bytes: png, mime: "image/png", ext: "png" },
    { name: "clip.mp4", stated: "video/mp4", bytes: mp4, mime: "video/mp4", ext: "mp4" },
    { name: "offer.pdf", stated: "application/pdf", bytes: pdf, mime: "application/pdf", ext: "pdf" },
  ];
  const { link, token } = await send(await post(files));
  expect((await page(token)).preparing).toBe(true);
  expect(runLocalJob("previews", link)).toBe("ready");

  const ready = await page(token);
  expect(ready.preparing).toBe(false);
  const shown = ready.items[0]!.files;
  expect(shown.map((f) => f.name)).toEqual(files.map((f) => f.name));
  const expiresAt = Date.parse(ok(await owner.from("approval_links").select("expires_at").eq("id", link).single())!.expires_at as string);
  for (const [i, f] of files.entries()) {
    const address = shown[i]!.url;
    expect(address).toMatch(new RegExp(`^/storage/v1/object/sign/approval-previews/${link}/[0-9a-f-]{36}\\.${f.ext}\\?token=`));
    const got = await fetch(url() + address);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe(f.mime);
    expect(Buffer.from(await got.arrayBuffer()).equals(f.bytes)).toBe(true);
    // The signature lasts as long as the link, not less and hardly more.
    const signature = new URL(address, url()).searchParams.get("token")!;
    const { exp } = JSON.parse(Buffer.from(signature.split(".")[1]!, "base64url").toString()) as { exp: number };
    expect(Math.abs(exp * 1000 - expiresAt)).toBeLessThan(10_000);
    // And the copy opens no other way.
    expect((await fetch(url() + address.split("?")[0]!.replace("/sign/", "/public/"))).ok).toBe(false);
  }

  // Withdrawn: everything under the link's folder goes, more than one page of a Storage listing too.
  const service = localServiceClient();
  for (let i = 0; i < 105; i += 15)
    await Promise.all(Array.from({ length: 15 }, async () => ok(await service.storage.from("approval-previews").upload(`${link}/${randomUUID()}.png`, png, { contentType: "image/png" }))));
  const count = async (folder: string) => ok(await service.storage.from("approval-previews").list(folder, { limit: 1000 }))!.length;
  expect(await count(link)).toBe(108);
  ok(await owner.rpc("withdraw_approval_link", { _link: link }));
  expect(runLocalJob("previews", link)).toBe("ready");
  expect(await count(link)).toBe(0);
  expect((await fetch(url() + shown[0]!.url)).ok).toBe(false);
  expect(ok(await owner.from("approval_links").select("previews_deleted_at").eq("id", link).single())!.previews_deleted_at).not.toBeNull();

  // A file whose bytes are of no allowed type fails the link at once, on the first attempt.
  const bad = await send(await post([{ name: "notes.png", stated: "image/png", bytes: words }]));
  expect(runLocalJob("previews", bad.link)).toBe("failed");
  expect(ok(await owner.from("approval_links").select("attempts").eq("id", bad.link).single())!.attempts).toBe(1);
  expect((await page(bad.token)).preparing).toBe(true);
  expect(await count(bad.link)).toBe(0);

  // Orphans leave both buckets through the Storage API.
  const originals = `${agency}/${client}/${randomUUID()}.png`;
  const copy = `${randomUUID()}/${randomUUID()}.png`;
  ok(await service.storage.from("work-files").upload(originals, png, { contentType: "image/png" }));
  ok(await service.storage.from("approval-previews").upload(copy, png, { contentType: "image/png" }));
  ageObjectsForTest("work-files", [originals]);
  ageObjectsForTest("approval-previews", [copy]);
  runLocalJob("previews", bad.link);
  expect((await service.storage.from("work-files").download(originals)).error).not.toBeNull();
  expect((await service.storage.from("approval-previews").download(copy)).error).not.toBeNull();
});
