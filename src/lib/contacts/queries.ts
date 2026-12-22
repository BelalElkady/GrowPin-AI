import { isUuid } from "@/lib/agency/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ContactLanguage } from "./schema";

export type Contact = {
  id: string;
  name: string;
  role: string;
  language: ContactLanguage;
  email: string | null;
  phone: string | null;
};

// Anyone who can see the client reads the contacts. RLS returns email and phone only to editors,
// so for everyone else they are null.
export async function listContacts(clientId: string): Promise<Contact[]> {
  if (!isUuid(clientId)) return [];
  const supabase = await createSupabaseServerClient();
  const [contacts, details] = await Promise.all([
    supabase.from("client_contacts").select("id, name, role, language").eq("client_id", clientId).order("created_at", { ascending: true }),
    supabase.from("client_contact_details").select("contact_id, email, phone").eq("client_id", clientId),
  ]);
  // A failed read must not look like no contacts, or like a contact without details: saving such a
  // form would erase the stored email and phone. Rows hidden by RLS are not an error.
  if (contacts.error) throw contacts.error;
  if (details.error) throw details.error;
  const byContact = new Map(details.data.map((d) => [d.contact_id, d]));
  return contacts.data.map((c) => ({
    id: c.id,
    name: c.name,
    role: c.role,
    language: c.language as ContactLanguage,
    email: byContact.get(c.id)?.email ?? null,
    phone: byContact.get(c.id)?.phone ?? null,
  }));
}
