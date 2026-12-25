# Links only, with a clear "less accurate" note

Status: approved by the owner on 25 Dec 2026.

**Why:** some clients will not connect an account. Work must go ahead with just their profile links, and nobody should mistake that for an analysis of the account.

**Goals:** a choice in the start window between connecting and links only; a plain note that links only is less accurate, there and in the finished report.
**Non-goals:** opening or reading the linked pages; connecting more platforms; a database change.
**Anti-goals:** a report that claims an account was analysed when it was not; making links or connecting required.

## Approaches

| Approach | Trade-off |
|---|---|
| **1 (chosen): the start window, using the links already in the profile** | Seen at the moment it matters; one place for links |
| 2: a separate setup screen | Easy to miss |
| 3: read public pages | Larger, unreliable, still no private results |

## Behaviour

- When the account the work reads is not connected (or its access ended), the window offers "Connect the account" (most accurate, chosen first) and "Use links only" (less accurate, with a warning).
- Where connecting is not possible (no permission, not set up, not approved yet) and for TikTok, LinkedIn, X, YouTube and Snapchat calendars, only the links are shown, with the same warning. A blog calendar shows neither.
- Links start from the profile's "Social profiles" and are saved back to it. Emptying saved links marks them as missing. Links typed and then left for "Connect" are not saved.
- Neither choice is required.
- The run's snapshot records that links were given (`socialLinks`). The agents are told nobody opened them.
- The report tells the agency, never the client, "Less accurate: made from links only". It replaces the "no account connected" lines, and stays beside other reasons (expired, budget, failed). It shows only when no account was read and the work has social content: a calendar that is not a blog, or a plan with Marketing.
- The "Social profiles" hint says the pages are not opened. Everything is in English and Arabic.
