import { createSupabaseServerClient } from "@/lib/supabase/server";

// The designs and links on a post, read through RLS. A removed item is kept only for what was sent,
// so it is not listed. A failed read throws, so it never looks like a post with no designs.

export type PostFile = {
  id: string;
  name: string;
  // A file's address is signed for one hour; null if its object is missing.
  url: string | null;
} & ({ kind: "link" } | { kind: "file"; mime: string; sizeBytes: number });

export async function listPostFiles(postId: string): Promise<PostFile[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("work_files")
    .select("id, kind, name, storage_path, mime, size_bytes, url")
    .eq("post_id", postId)
    .is("removed_at", null)
    .order("position");
  if (error) throw error;
  const paths = data.flatMap((f) => f.storage_path ?? []);
  const signed = new Map<string, string>();
  if (paths.length > 0) {
    const res = await supabase.storage.from("work-files").createSignedUrls(paths, 3600);
    if (res.error) throw res.error;
    for (const s of res.data) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }
  return data.map((f) =>
    f.kind === "link"
      ? { id: f.id, kind: "link", name: f.name, url: f.url }
      : { id: f.id, kind: "file", name: f.name, url: signed.get(f.storage_path!) ?? null, mime: f.mime!, sizeBytes: f.size_bytes! },
  );
}
