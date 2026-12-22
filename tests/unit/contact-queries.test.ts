import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { data: unknown; error: { message: string } | null };
let results: Record<string, Result>;

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        then: (resolve: (r: Result) => void) => resolve(results[table]),
      };
      return query;
    },
  }),
}));

const { listContacts } = await import("@/lib/contacts/queries");

const clientId = "00000000-0000-0000-0000-000000000001";
const row = { id: "k1", name: "Mona", role: "", language: "en" };

beforeEach(() => {
  results = {
    client_contacts: { data: [row], error: null },
    client_contact_details: { data: [{ contact_id: "k1", email: "mona@example.com", phone: "+201001234567" }], error: null },
  };
});

describe("listContacts", () => {
  it("joins each contact to its email and phone", async () => {
    await expect(listContacts(clientId)).resolves.toEqual([{ ...row, email: "mona@example.com", phone: "+201001234567" }]);
  });

  it("gives null email and phone when RLS hides the details", async () => {
    results.client_contact_details = { data: [], error: null };
    await expect(listContacts(clientId)).resolves.toEqual([{ ...row, email: null, phone: null }]);
  });

  // An empty list or blank details would look real, and saving the blank form would erase them.
  it.each(["client_contacts", "client_contact_details"])("throws when reading %s fails", async (table) => {
    results[table] = { data: null, error: { message: "boom" } };
    await expect(listContacts(clientId)).rejects.toMatchObject({ message: "boom" });
  });
});
