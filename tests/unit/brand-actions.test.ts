import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrandKit } from "@/lib/brand/queries";

const PROJECT = "00000000-0000-4000-8000-0000000000c1";
const AGENCY = "00000000-0000-4000-8000-0000000000a1";
const FILE = "00000000-0000-4000-8000-0000000000f1.png";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);

const rpc = vi.fn();
const upload = vi.fn();
const download = vi.fn();
const remove = vi.fn();
let kit: (BrandKit & { own: boolean }) | null = null;
let row: Record<string, unknown> = {};

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/brand/queries", () => ({ getBrandKit: async () => kit, getProjectBrandKit: async () => kit }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }) }),
    rpc,
    storage: { from: () => ({ upload, download, remove }) },
  }),
}));

const { resetProjectBrandKitAction, saveBrandKitAction, saveProjectBrandKitAction } = await import("@/lib/brand/actions");

const form = (more: Record<string, string | File> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ displayName: "Sahel", primaryColor: "#112233", accentColor: "#ffaa00", ...more })) f.set(k, v);
  return f;
};
const png = () => new File([PNG], "logo.png");
const saved = (folder: string, own: boolean) => ({
  displayName: "Nile", primaryColor: "#112233", accentColor: "#ffaa00", contactLine: "", footerText: "", logoLight: `${folder}/${FILE}`, logoDark: null, own,
});
const inProject = expect.stringMatching(new RegExp(`^${PROJECT}/[0-9a-f-]{36}\\.png$`));

beforeEach(() => {
  kit = null;
  row = { agency_id: AGENCY };
  rpc.mockReset().mockResolvedValue({ error: null });
  upload.mockReset().mockResolvedValue({ error: null });
  download.mockReset().mockResolvedValue({ data: new Blob([PNG]) });
  remove.mockReset().mockResolvedValue({ error: null });
});

describe("saveProjectBrandKitAction", () => {
  it("copies the logo it starts with and leaves the agency's file alone", async () => {
    kit = saved(AGENCY, false);
    expect(await saveProjectBrandKitAction("en", PROJECT, form())).toEqual({ ok: true, data: undefined });
    expect(download).toHaveBeenCalledWith(`${AGENCY}/${FILE}`);
    expect(rpc).toHaveBeenCalledWith("save_project_brand_kit", expect.objectContaining({ _client: PROJECT, _display_name: "Sahel", _logo_light: inProject, _logo_dark: null }));
    expect(remove).not.toHaveBeenCalled();
  });

  it("takes an inherited logo off without deleting the agency's file", async () => {
    kit = saved(AGENCY, false);
    await saveProjectBrandKitAction("en", PROJECT, form({ removeLogoLight: "1" }));
    expect(rpc).toHaveBeenCalledWith("save_project_brand_kit", expect.objectContaining({ _logo_light: null }));
    expect(remove).not.toHaveBeenCalled();
  });

  it("keeps its own logo as it is, and deletes it once replaced", async () => {
    kit = saved(PROJECT, true);
    await saveProjectBrandKitAction("en", PROJECT, form());
    expect(rpc).toHaveBeenLastCalledWith("save_project_brand_kit", expect.objectContaining({ _logo_light: `${PROJECT}/${FILE}` }));
    expect(upload).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    await saveProjectBrandKitAction("en", PROJECT, form({ logoLight: png() }));
    expect(rpc).toHaveBeenLastCalledWith("save_project_brand_kit", expect.objectContaining({ _logo_light: inProject }));
    expect(remove).toHaveBeenCalledWith([`${PROJECT}/${FILE}`]);
  });

  it("saves nothing when the logo cannot be copied, and cleans up when the database refuses", async () => {
    kit = saved(AGENCY, false);
    download.mockResolvedValue({ data: null });
    expect(await saveProjectBrandKitAction("en", PROJECT, form())).toEqual({ ok: false, error: "unknown" });
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ error: { message: "GP:not_allowed" } });
    expect(await saveProjectBrandKitAction("en", PROJECT, form({ logoLight: png() }))).toEqual({ ok: false, error: "not_allowed" });
    expect(remove).toHaveBeenCalledWith([inProject]);
  });
});

describe("resetProjectBrandKitAction", () => {
  it("deletes the project's logos once its kit is gone, and not before", async () => {
    row = { logo_light: `${PROJECT}/${FILE}`, logo_dark: null };
    rpc.mockResolvedValue({ error: { message: "GP:brand_kit_missing" } });
    expect(await resetProjectBrandKitAction("en", PROJECT)).toEqual({ ok: false, error: "brand_kit_missing" });
    expect(remove).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ error: null });
    expect(await resetProjectBrandKitAction("en", PROJECT)).toEqual({ ok: true, data: undefined });
    expect(rpc).toHaveBeenLastCalledWith("reset_project_brand_kit", { _client: PROJECT });
    expect(remove).toHaveBeenCalledWith([`${PROJECT}/${FILE}`]);
  });
});

describe("saveBrandKitAction", () => {
  it("stores the agency's logo in the agency's folder", async () => {
    await saveBrandKitAction("en", AGENCY, form({ logoLight: png() }));
    expect(rpc).toHaveBeenCalledWith("save_brand_kit", expect.objectContaining({ _agency: AGENCY, _logo_light: expect.stringContaining(`${AGENCY}/`) }));
  });
});
