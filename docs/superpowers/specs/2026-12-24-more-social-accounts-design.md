# Part 5: more social accounts

Status: approved by the owner on 24 Dec 2026, with approach 1 (plans first, then one platform at a time, TikTok first). Parent spec: `2026-12-23-projects-team-office-design.md`. Builds on `2026-12-15-account-check-design.md`.

**Why:** a connected account is read today only before an Instagram or Facebook content calendar. Strategies and marketing plans are still written without knowing how the client's accounts perform, and clients who live on TikTok cannot connect it at all.

**Goals:** plans start from what the client's accounts really show, with real starting figures; a client connects TikTok in one sign-in; Instagram, Facebook and TikTok are approved for every client, not only for our own accounts.
**Non-goals:** posting, replying or changing anything; reading comments; competitors' accounts; ads accounts; a social media dashboard; Snapchat; building LinkedIn, YouTube or X in these two releases.
**Anti-goals:** a figure the account did not give; a missing figure shown as zero; an account problem stopping a run; a connect button that fails for clients because a platform has not approved us yet.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **1 (chosen by the owner)** | Use connected accounts in plans first, then add one platform per release | The last platforms come later, but each release is useful alone and a slow approval blocks nothing else |
| 2 | Build all four platforms, then apply everywhere | One complete screen sooner, but much of the work may sit unused while we wait |
| 3 | A paid service that already connects to them | Less code and perhaps fewer approvals, for a monthly fee, and client data passes through another company |

## Releases

| | What | Waits for |
|---|---|---|
| **A** | Plans use the connected Instagram and Facebook accounts | Nothing to build and ship. Clients can connect only after Meta's approval |
| **B** | TikTok: connect, and use in TikTok calendars and in plans | Nothing to build and ship. Clients can connect only after TikTok's approval |
| Later | LinkedIn, then YouTube, then X | A short design each (see "Later platforms") |

---

# Release A: plans use the accounts

## What the user sees

- **Which deliverables:** any plan in which the Marketing Manager takes part: for example the go-to-market strategy, the lead generation plan and the paid ads plan, and a custom brief when marketing is needed. Plans without marketing are unchanged. Calendars work as today.
- **During the run:** a new step, "Checking the accounts", with one line for each connected account. In the office, the Content & Social specialist does it, as for calendars.
- **In the report:** the existing "account check" section, once for each account read, and a small table of starting figures.
- **Sharing:** the client sees these sections only if the agency turns them on. The existing switch covers all accounts of the report.
- **No connected account:** the run goes on, and the agency (never the client) sees one line with a link to connect one. An account that was not read says why.

Sketch of a report section:

```
Instagram  @brand            read 24 Dec 2026
Followers 12,480 · Views, last 28 days 96,300 · Unique viewers: not given by Instagram
Posts a week: 3.5
What the account shows
 1. Reels bring the most interaction. (posts 3, 7, 11)
 2. ...
```

## How it works

1. The Director's direction says which managers are needed. If Marketing is one of them, each connected account is checked, all at the same time, **before** the managers write their briefs. So the Marketing Manager can hand out work based on what the accounts show.
2. Each check is the existing one: the same agent, read-only tools, limits and number check. The step is saved once for each platform, so a restarted run does not pay for it twice.
3. **Starting figures** are new. Code, not the AI, copies followers, number of posts and the last 28 days' totals from the platform's answers. These are read for every check, whether or not the agent asks for them.
4. The result goes to the Marketing Manager, every specialist in the Marketing department and the Commercial Director's final sign-off. Sales and Business Development do not get it.
5. The quality check gets the starting figures too, so it can tell a real number from an invented one.
6. A number taken from an account carries the "From client data" tag, with a new source kind, `account`, naming the platform and the date read ("Instagram, 2026-12-24"). A target must be tagged as a target, never as account data.

**Rules for the agents:** use the starting figures as the baseline for social targets; say which finding a choice follows; never add followers or views of different platforms together, because the same person may be on both.

## Cost and time

- At most $0.15 of AI cost for each account, as today: up to $0.30 for a plan with Instagram and Facebook, and $0.45 with TikTok.
- The $2 limit for a run stays. A check that could take the run over its limit is skipped and says so. The runs on the live site so far cost between $0.002 and $0.042 each, far below the limit, so this should be rare. (Only one of them was a finished plan with managers.)
- Checks run together, so the plan waits for the slowest one. A check has a hard limit of about 9 minutes; how long it really takes is measured with a real account.

## Going live with Meta

No real Instagram or Facebook account has been read yet. In this order:

1. **Try our own accounts.** People with a role on the Meta app can connect before any approval. We confirm the open points in the README's hosted setup, step 9, and compare the figures with what Instagram and Facebook show.
2. **One permission to settle.** Meta's reference now lists `pages_read_user_content` as something `instagram_basic` depends on, and we do not ask for it. We first try without it. Only if Meta refuses do we add it, and GrowPin still never reads comments or visitors' posts.
3. **Business Verification, then App Review,** with a recording for each permission. I write the review texts and the recording script; the owner records and submits.
4. **Open it to clients** once Meta approves.

**Test agencies.** Today, once the Meta settings are on the server, every agency sees the Connect button, though Meta would refuse most of them. A new server setting for each platform lists the agencies that may connect while approval is pending. Others see "Not available yet". An empty list means everyone. The connect address checks it too, not only the button.

---

# Release B: TikTok

## What the user sees

- **Connect TikTok** beside the Facebook button, in the setup's Accounts step and on the project page. The person signs in at TikTok and returns to where they were.
- It connects the account the person is signed in to. TikTok's page is always shown, so a social media manager can check which account it is, and GrowPin then shows the account's name.
- **Connected, Needs reconnecting, Reconnect and Disconnect** work as for the others.
- TikTok calendars get the account check, and plans get TikTok beside Instagram and Facebook.

## What GrowPin reads

| Read | TikTok permission |
|---|---|
| Name shown on the account | `user.info.basic` |
| Username | `user.info.profile` |
| Followers, total likes, number of videos | `user.info.stats` |
| Public videos: date, caption, length, views, likes, comments (count only), shares | `video.list` |

- **Not found in TikTok's documents:** reach, watch time, audience and account totals for a period. The agent is told so, the tool for account totals is not offered to it, and the report says "not given by TikTok".
- The check reads up to 40 of the newest videos.
- Every TikTok post is a video, so a ranking by format says little. Code ranks **video lengths** instead (under 15 seconds, 15 to 60, over 60) by the middle value of their views, for groups with at least two videos.
- The person can refuse single permissions. Without `video.list` nothing is connected, and the page says why. Without `user.info.stats` or `user.info.profile` the account connects, and those figures are "not given".

## The sign-in

- TikTok's access lasts 2 hours and its renewal key 180 days. Each renewal returns a new key and the old one stops working, so two renewals at once would lock us out. The worker therefore renews under a lock on that account and saves the new key before using it.
- If the worker stops between TikTok's answer and saving, the account needs reconnecting. This should be rare, and it is shown, not hidden.
- Housekeeping renews an account that has not been used for 30 days. If TikTok's answer shows that the sign-in ends within 14 days whatever we do, the person who connected it is notified once.
- **Disconnect** also withdraws the access at TikTok. The worker does it and then deletes the key; if TikTok does not answer within a day, the key is deleted anyway.
- If the client removes GrowPin inside TikTok, the next read is refused and the account shows "Needs reconnecting".

## Approval

- **Before approval:** TikTok's sandbox allows up to 10 named accounts. That is enough to test on the live site with the "test agencies" setting.
- TikTok refuses apps that are unfinished or for private use, and wants a demonstration recorded in the sandbox. So we apply only after release B is live and works with our own account. TikTok states no review time.
- **Two points to settle before applying.** TikTok's terms limit showing its data to our users, and say nothing about AI. GrowPin sends the account's figures and captions to the AI provider, and an agency may share findings with its client. The application says both openly. If TikTok objects to sharing, TikTok sections stay visible to the agency only.

---

# Both releases

## Privacy and safety

- Everything in README rule 27 stays: keys only in Supabase Vault and read only by the worker, tools that only read, captions treated as data, comment text never read, findings checked for invented numbers, and a failed check never fails a run.
- GrowPin keeps findings and totals with the run, not a copy of the posts.
- Disconnecting deletes the access. Finished reports keep what they already say, as today. Deleting the project deletes everything.
- The privacy page is updated in both languages **before** each release: A says plans use the accounts too, B adds TikTok.
- Connecting, disconnecting and expiring are written to the audit log, without the key.

## How it is built

- **Accounts table:** `client_accounts` also accepts `tiktok`. Meta's user id becomes a general one, and Meta's deletion requests touch only Meta accounts. Existing rows are unchanged.
- **Readers:** the shape in `src/worker/meta/reader.ts` moves to a neutral place, and TikTok adds one reader. A reader says which tools it supports and which figures its platform never gives.
- **Sign-in:** `src/lib/tiktok/` and `/api/tiktok/connect` and `/api/tiktok/callback`, following the Meta ones: the request is tied to the user, the project and 10 minutes.
- **Steps:** plans use `check:instagram`, `check:facebook` and `check:tiktok`. Calendars keep `check:account`, so old reports and shared links still open. The report, the shared page's database function, the diagram and the office read both forms.
- **Saved results:** starting figures and video lengths are optional fields, so earlier results still open.
- **Settings:** `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` and one "test agencies" list for each platform. Without them TikTok is off and everything else works.
- **README:** rule 27, the hosted setup and the settings list are updated.

## Tests

- **Unit:** which plans check accounts; the order of steps; starting figures copied exactly and missing ones never 0; one account failing beside one that works; the cost limit; the new source kind; TikTok's answers, paging, refused permissions, renewal and video lengths.
- **Database:** who may connect and disconnect; keys unreadable by signed-in users; one renewal at a time; Meta's deletion leaves TikTok alone; the shared page shows checks only when switched on.
- **Browser:** connect TikTok against a stand-in server, in English and Arabic; cancel; refuse a permission; an agency that is not on the test list; a plan's report with two accounts, and its shared page.
- All of it runs in GitHub Actions. Stand-ins prove our side only: **neither platform counts as working until real figures have been compared.**

## Done when

- **A:** a real plan for a project with our own Instagram and Facebook shows figures that match the apps, and its social targets start from them.
- **B:** the same with our own TikTok account, and a TikTok calendar that uses its findings.

## Needed from the owner

| When | What |
|---|---|
| Now | The state of the Meta app: is Business Verification done, and are the app's ids and secret on the server? |
| Release A | One Page with a linked Instagram business account that you manage, for the real test |
| After that | The App Review recording and submission |
| Release B | A TikTok developer account with an app for GrowPin, and a TikTok account to test with |
| Any time | Start the LinkedIn application (below) |

Keys and secrets go straight onto the server, never into this conversation.

## Later platforms

Each gets a short design of its own when we reach it. What is known now:

| | What matters |
|---|---|
| **LinkedIn** | Open only to registered companies, with a verified business email and Page. Two reviews; the second needs a working integration and is not guaranteed, and a refused app cannot apply again. It limits how long data is kept (for example six months for a connected company's posts, one year for follower counts), so findings need an end date. **The first review needs no finished product, so apply early.** |
| **YouTube** | Google estimates up to 10 days for its review. Its rules appear to forbid new figures worked out from its data, and need a check every 30 days that access is still allowed. Our posts-per-week and ranking figures would have to be left out unless Google agrees. |
| **X** | No review found, but every read is paid: about $0.16 to check 30 posts, on top of the AI cost. Build it only if clients ask for it. |

## Calls made for the owner (change any of these)

- Accounts are checked for marketing plans only, not for pure sales or business development plans.
- Every plan reads the accounts afresh, even if another plan read them the same day. Simpler, always current, and costs at most $0.15 for each account.
- One sharing switch covers all accounts of a report.
- LinkedIn comes after TikTok, then YouTube, and X last.
- Release A ships before Meta's approval, limited to the test agencies.

## Sources (official pages, read 24 Dec 2026)

- Meta: [access levels](https://developers.facebook.com/docs/graph-api/overview/access-levels), [permissions](https://developers.facebook.com/docs/permissions), [business verification](https://developers.facebook.com/docs/development/release/business-verification)
- TikTok: [scopes](https://developers.tiktok.com/doc/tiktok-api-scopes/), [user info](https://developers.tiktok.com/doc/tiktok-api-v2-get-user-info), [video list](https://developers.tiktok.com/doc/tiktok-api-v2-video-list), [tokens](https://developers.tiktok.com/doc/oauth-user-access-token-management), [web sign-in](https://developers.tiktok.com/doc/login-kit-web), [sandbox](https://developers.tiktok.com/doc/add-a-sandbox), [review guidelines](https://developers.tiktok.com/docs/en/app-review-guidelines), [terms](https://www.tiktok.com/legal/page/global/tik-tok-developer-terms-of-service/en)
- LinkedIn: [app review](https://learn.microsoft.com/en-us/linkedin/marketing/community-management-app-review), [access tiers](https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access), [data storage](https://learn.microsoft.com/en-us/linkedin/marketing/data-storage-requirements)
- YouTube: [review](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification), [developer policies](https://developers.google.com/youtube/terms/developer-policies)
- X: [prices](https://docs.x.com/x-api/getting-started/pricing.md)

**Not confirmed:** TikTok's video length field and how it withdraws access (one page did not list the field, the other refused to open); YouTube's rule on worked-out figures was read in a summary, not word for word. Both are checked before anything is built on them.
