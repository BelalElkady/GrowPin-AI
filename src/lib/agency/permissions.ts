// Mirrors the SQL rules for UI decisions only; the database stays authoritative.
export type AgencyRole = "owner" | "admin" | "strategist" | "viewer";

export const isManager = (r: AgencyRole): boolean =>
  r === "owner" || r === "admin";

export const canWrite = (r: AgencyRole): boolean =>
  r === "owner" || r === "admin" || r === "strategist";

export function invitableRoles(actor: AgencyRole): AgencyRole[] {
  if (actor === "owner") return ["admin", "strategist", "viewer"];
  if (actor === "admin") return ["strategist", "viewer"];
  return [];
}

export function canChangeMember(actor: AgencyRole, target: AgencyRole): boolean {
  if (actor === "owner") return true;
  if (actor === "admin") return target === "strategist" || target === "viewer";
  return false;
}

export function assignableRoles(actor: AgencyRole): AgencyRole[] {
  if (actor === "owner") return ["owner", "admin", "strategist", "viewer"];
  if (actor === "admin") return ["strategist", "viewer"];
  return [];
}
