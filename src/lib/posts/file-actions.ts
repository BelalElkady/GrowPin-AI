"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { SNIFF_BYTES, sniffWorkFile } from "@/lib/files/sniff";
import { type ActionResult, type ErrorCode, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// One action per RPC on a post's items. The database checks the right to edit the client, the
// post's status, the path, the size, the post's ten places and the plan's storage.

const PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|webp|gif|mp4|pdf)$/;
// Counted in characters, as the database counts.
const fileName = z.string().refine((s) => s.trim() !== "" && [...s].length <= 255);
const linkUrl = z.string().trim().max(2000).regex(/^https:\/\/\S+$/).refine((s) => URL.canParse(s));

type Client = Awaited<ReturnType<typeof createSupabaseServerClient>>;

async function run(rawLocale: Locale, valid: boolean, change: (supabase: Client) => Promise<ErrorCode | null>): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!valid) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const error = await change(supabase);
  if (error) return { ok: false, error };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

// The first bytes of a stored object, read under the user's own session. Null if it cannot be read.
async function storedHead(supabase: Client, path: string): Promise<Uint8Array | null> {
  const { data, error } = await supabase.storage.from("work-files").createSignedUrl(path, 60);
  if (error) return null;
  const res = await fetch(data.signedUrl, { headers: { Range: `bytes=0-${SNIFF_BYTES - 1}` }, cache: "no-store" });
  return res.ok ? new Uint8Array(await res.arrayBuffer()).subarray(0, SNIFF_BYTES) : null;
}

// The browser has uploaded the object. What it is, is read from its bytes here; a refused object
// gets no row and is swept up later.
export async function registerWorkFileAction(locale: Locale, postId: string, path: string, name: string): Promise<ActionResult> {
  const ext = typeof path === "string" ? PATH.exec(path)?.[1] : undefined;
  return run(locale, isUuid(postId) && !!ext && fileName.safeParse(name).success, async (supabase) => {
    const head = await storedHead(supabase, path);
    if (!head) return "not_found";
    const file = sniffWorkFile(head);
    if (!file || file.ext !== ext) return "unsupported_type";
    const { error } = await supabase.rpc("register_work_file", { _post: postId, _path: path, _name: name, _mime: file.mime });
    return error ? toErrorCode(error) : null;
  });
}

// A link with no name is called after its site.
export async function addWorkLinkAction(locale: Locale, postId: string, url: string, name: string): Promise<ActionResult> {
  const parsed = linkUrl.safeParse(url);
  const given = typeof name === "string" ? name.trim() : null;
  const label = given === "" && parsed.success ? new URL(parsed.data).hostname : given;
  return run(locale, isUuid(postId) && parsed.success && fileName.safeParse(label).success, async (supabase) => {
    const { error } = await supabase.rpc("add_work_link", { _post: postId, _url: parsed.data!, _name: label! });
    return error ? toErrorCode(error) : null;
  });
}

export async function removeWorkFileAction(locale: Locale, fileId: string): Promise<ActionResult> {
  return run(locale, isUuid(fileId), async (supabase) => {
    const { error } = await supabase.rpc("remove_work_file", { _id: fileId });
    return error ? toErrorCode(error) : null;
  });
}
