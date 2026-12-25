// A read that failed must not look like an empty list: the page would hide buttons, show raw keys or say
// "no access" as if that were true. Throwing shows the error page, which offers to try again. Rows hidden
// by RLS are not an error.
export function loaded<T extends { error: { message: string; code?: string } | null }>(result: T): T {
  if (result.error) throw new Error(`A read failed: ${result.error.message}`, { cause: result.error });
  return result;
}

// The same for one page of a list. A page past the end is an empty page, though PostgREST calls it an error.
export function loadedPage<T extends { error: { message: string; code?: string } | null }>(result: T): T {
  return result.error?.code === "PGRST103" ? result : loaded(result);
}
