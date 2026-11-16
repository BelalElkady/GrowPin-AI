import { describe, expect, it } from "vitest";
import {
  assignableRoles,
  canChangeMember,
  canWrite,
  invitableRoles,
  isManager,
} from "@/lib/agency/permissions";

describe("permissions", () => {
  it("invitableRoles", () => {
    expect(invitableRoles("owner")).toEqual(["admin", "strategist", "viewer"]);
    expect(invitableRoles("admin")).toEqual(["strategist", "viewer"]);
    expect(invitableRoles("strategist")).toEqual([]);
    expect(invitableRoles("viewer")).toEqual([]);
  });
  it("canChangeMember", () => {
    expect(canChangeMember("admin", "admin")).toBe(false);
    expect(canChangeMember("admin", "viewer")).toBe(true);
    expect(canChangeMember("owner", "admin")).toBe(true);
    expect(canChangeMember("strategist", "viewer")).toBe(false);
  });
  it("assignableRoles", () => {
    expect(assignableRoles("owner")).toEqual(["owner", "admin", "strategist", "viewer"]);
    expect(assignableRoles("admin")).toEqual(["strategist", "viewer"]);
    expect(assignableRoles("viewer")).toEqual([]);
  });
  it("isManager / canWrite", () => {
    expect(isManager("admin")).toBe(true);
    expect(isManager("strategist")).toBe(false);
    expect(canWrite("strategist")).toBe(true);
    expect(canWrite("viewer")).toBe(false);
  });
});
