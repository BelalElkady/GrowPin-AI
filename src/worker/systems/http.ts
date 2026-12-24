import { fetch as undiciFetch } from "undici";
import { allowedAgent, checkedUrl, fetchAgent, GuardError, isAllowedHost } from "@/lib/website/guard";

export type SystemError =
  | "key_refused"
  | "access_missing"
  | "plan_excluded"
  | "blocked_address"
  | "unreachable"
  | "timeout"
  | "rate_limited"
  | "bad_answer";

// Why a client's system could not be read. It carries the code and nothing else: no address, no key and
// nothing the system said.
export class SystemFailure extends Error {
  constructor(
    readonly code: SystemError,
    readonly status: number | null = null,
  ) {
    super(code);
    this.name = "SystemFailure";
  }
}

export const REQUEST_TIMEOUT_MS = 15_000;
const MAX_BYTES = 10 * 1024 * 1024;

type Common = { headers: Record<string, string>; signal: AbortSignal; timeoutMs?: number };

export const getJson = (url: URL, o: Common): Promise<unknown> => request(url, o, "GET");
export const postJson = (url: URL, o: Common & { body: unknown }): Promise<unknown> =>
  request(url, o, "POST", JSON.stringify(o.body));

function ofStatus(status: number): SystemError | null {
  if (status >= 200 && status < 300) return null;
  if (status === 401) return "key_refused";
  if (status === 403) return "access_missing";
  if (status === 429) return "rate_limited";
  return status >= 500 ? "unreachable" : "bad_answer";
}

// One request to an address a person may have typed: checked like the website reader's, https only, and
// never redirected, because it carries the client's key.
async function request(raw: URL, o: Common, method: "GET" | "POST", body?: string): Promise<unknown> {
  let url: URL;
  try {
    url = checkedUrl(raw.href);
  } catch {
    throw new SystemFailure("blocked_address");
  }
  const allowed = isAllowedHost(url);
  if (url.protocol !== "https:" && !allowed) throw new SystemFailure("blocked_address");
  const signal = AbortSignal.any([o.signal, AbortSignal.timeout(o.timeoutMs ?? REQUEST_TIMEOUT_MS)]);
  let text: string;
  try {
    const res = await undiciFetch(url.href, {
      method,
      redirect: "manual",
      headers: { accept: "application/json", "user-agent": "GrowPin/1.0", ...(body ? { "content-type": "application/json" } : {}), ...o.headers },
      body,
      signal,
      dispatcher: allowed ? allowedAgent : fetchAgent,
    });
    const wrong = ofStatus(res.status);
    if (wrong) {
      await res.body?.cancel().catch(() => undefined);
      throw new SystemFailure(wrong, res.status);
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body ?? []) {
      size += (chunk as Uint8Array).byteLength;
      if (size > MAX_BYTES) throw new SystemFailure("bad_answer");
      chunks.push(chunk as Uint8Array);
    }
    text = Buffer.concat(chunks).toString("utf8");
  } catch (e) {
    if (e instanceof SystemFailure) throw e;
    if (signal.aborted) throw new SystemFailure("timeout");
    // undici wraps a refusal by the guarded lookup in an error of its own.
    for (let cur: unknown = e, i = 0; cur && i < 6; cur = (cur as { cause?: unknown }).cause, i++)
      if (cur instanceof GuardError) throw new SystemFailure("blocked_address");
    throw new SystemFailure("unreachable");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new SystemFailure("bad_answer");
  }
}
