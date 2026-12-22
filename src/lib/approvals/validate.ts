import { z } from "zod";

export const NOTE_MAX = 2000;
export const POSTS_PER_LINK = 60;

const ids = z
  .array(z.guid())
  .min(1)
  .max(POSTS_PER_LINK)
  .refine((v) => new Set(v).size === v.length);
const note = z.string().trim().max(NOTE_MAX);

const base = z.number().int().positive();

// A post to send, with the edit of it the sender saw.
export const sendSchema = z.object({
  contactId: z.guid(),
  posts: z
    .array(z.object({ id: z.guid(), base }))
    .min(1)
    .max(POSTS_PER_LINK)
    .refine((v) => new Set(v.map((p) => p.id)).size === v.length),
});

export const recordSchema = z.object({ postId: z.guid(), contactId: z.guid(), base, note });

export const decisionSchema = z
  .object({ itemIds: ids, decision: z.enum(["approved", "changes"]), note: note.nullable() })
  // Asking for changes is about one post, and says what to change.
  .refine((v) => v.decision === "approved" || (v.itemIds.length === 1 && !!v.note));

export type Decision = z.infer<typeof decisionSchema>["decision"];

const kit = z.object({
  display_name: z.string(),
  primary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  contact_line: z.string(),
  footer_text: z.string(),
  logo_light: z.string().nullable(),
});

const file = z.object({
  id: z.string(),
  kind: z.enum(["file", "link"]),
  name: z.string(),
  mime: z.string().nullable(),
  url: z.string().nullable(),
});

// What get_approval_page returns.
export const approvalPageSchema = z.object({
  brand: kit,
  client_name: z.string(),
  contact_name: z.string(),
  language: z.enum(["ar", "en"]),
  time_zone: z.string(),
  preparing: z.boolean(),
  team: z.boolean(),
  items: z.array(
    z.object({
      id: z.guid(),
      channel: z.string(),
      content: z.record(z.string(), z.string()),
      scheduled_on: z.string().nullable(),
      scheduled_time: z.string().nullable(),
      files: z.array(file),
      decision: z.enum(["approved", "changes"]).nullable(),
      note: z.string().nullable(),
    }),
  ),
});
