import { beforeEach, describe, expect, it, vi } from "vitest";
import { sameProjectName } from "@/lib/clients/delete";
import { toErrorCode } from "@/lib/errors";
import en from "../../messages/en.json";
import ar from "../../messages/ar.json";

const rpc = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ rpc }) }));

const { deleteProjectAction, projectContentsAction } = await import("@/lib/clients/actions");
const id = "00000000-0000-4000-8000-000000000001";

describe("sameProjectName", () => {
  it("accepts the name as it is shown", () => {
    expect(sameProjectName("Nile Café", "Nile Café")).toBe(true);
    expect(sameProjectName("  Nile Cafe\u0301 ", "Nile Café")).toBe(true);
    expect(sameProjectName("Two spaces", "Two  spaces")).toBe(true);
    expect(sameProjectName("مقهى النيل", "مقهى النيل")).toBe(true);
  });
  it("refuses anything else", () => {
    expect(sameProjectName("nile café", "Nile Café")).toBe(false);
    expect(sameProjectName("Nile", "Nile Café")).toBe(false);
    expect(sameProjectName("", "Nile Café")).toBe(false);
    expect(sameProjectName(" ", " ")).toBe(false);
  });
});

describe("delete errors", () => {
  it.each(["project_busy", "name_mismatch"])("has a code and both messages for %s", (code) => {
    expect(toErrorCode({ message: `GP:${code}` })).toBe(code);
    expect((en.errors as Record<string, string>)[code]?.length).toBeGreaterThan(20);
    expect((ar.errors as Record<string, string>)[code]?.length).toBeGreaterThan(10);
  });
});

describe("project actions", () => {
  beforeEach(() => rpc.mockReset());

  it("refuses bad input before the database", async () => {
    expect(await deleteProjectAction("nope", "A")).toEqual({ ok: false, error: "invalid_input" });
    expect(await deleteProjectAction(id, 5 as unknown as string)).toEqual({ ok: false, error: "invalid_input" });
    expect(await projectContentsAction("nope")).toEqual({ ok: false, error: "invalid_input" });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("passes the typed name on and reports a refusal", async () => {
    rpc.mockResolvedValueOnce({ error: { message: "GP:project_busy" } }).mockResolvedValueOnce({ error: null });
    expect(await deleteProjectAction(id, "A")).toEqual({ ok: false, error: "project_busy" });
    expect(await deleteProjectAction(id, "A")).toEqual({ ok: true, data: undefined });
    expect(rpc).toHaveBeenCalledWith("delete_project", { _client: id, _name: "A" });
  });
  it("returns the counts, and an error when there is no row", async () => {
    const row = { reports: 1, posts: 2, approvals: 3, files: 4, contacts: 5, accounts: 6, busy: false };
    rpc.mockResolvedValueOnce({ data: [row], error: null }).mockResolvedValueOnce({ data: [], error: null });
    expect(await projectContentsAction(id)).toEqual({ ok: true, data: row });
    expect(await projectContentsAction(id)).toEqual({ ok: false, error: "not_found" });
  });
});
