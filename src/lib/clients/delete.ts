export type ProjectContents = {
  reports: number;
  posts: number;
  approvals: number;
  files: number;
  contacts: number;
  accounts: number;
  /** A run is queued, working or waiting for an answer, so the project cannot be deleted yet. */
  busy: boolean;
};

export const COUNTED = ["reports", "posts", "approvals", "files", "contacts", "accounts"] as const;

// Keep in step with private.typed_name() in the database, which decides.
const typedName = (name: string) => name.normalize("NFC").replace(/\s+/g, " ").trim();

/** Whether a person typed the project's name as the screen shows it. */
export const sameProjectName = (typed: string, name: string): boolean =>
  typedName(typed) !== "" && typedName(typed) === typedName(name);
