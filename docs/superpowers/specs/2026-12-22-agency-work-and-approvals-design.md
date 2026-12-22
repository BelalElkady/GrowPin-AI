# Agency work and client approvals: design

Date: 2026-12-22. Status: approved by the owner on 2026-12-22.

**[call]** marks a decision made while writing this; the owner approved them with the document.

## 1. Intent

GrowPin's agents write a content calendar, and then the work leaves GrowPin: posts are edited in a
sheet, designs are chased in chat, and the client approves over WhatsApp. This phase keeps that work
inside GrowPin, from finished calendar to client approval.

It is phase 1 of a larger direction that came from reviewing upcycle-crm.com. The owner decided
that GrowPin stays a product **for marketing agencies only**.

**Success:** an agency turns a finished AI calendar into posts, edits them, assigns the design work,
attaches the designs, and sends the client one link. The client approves or asks for changes from a
phone without signing in, and the agency can see what is waiting and on whom.

## 2. Goals, non-goals, anti-goals

**Goals**

1. Editable posts, added by hand or from a finished AI calendar, on a month calendar and a list.
2. Client approval by link, with every decision kept against the exact version the client saw.
3. Tasks with assignees and due dates, optionally grouped in projects, with reusable templates.
4. Hours logged on tasks, so a later phase can work out profit per client.
5. Fuller client records: contacts, account owner, status, monthly retainer, renewal date, and
   import from CSV.

**Non-goals (this phase)**

- Publishing to social platforms. People post by hand and mark the post as posted.
- Client logins. Approval links are the only client access.
- Leads, quotes, contracts, invoices, WhatsApp sending, automations, ads management, SEO tools.
- AI rewriting of a single post, and AI-suggested tasks.
- Task timelines, dependencies, sub-projects, custom fields.
- Work that belongs to no client.

**Never planned:** real estate, retail or point of sale, software-company tools, payroll, full
accounting. The agency-only decision rules out the industry versions; payroll and accounting are
excluded because their rules differ by country.

**Anti-goals (a failure even if it works)**

- A post shown as approved when its content changed after the client approved it.
- A post marked as posted without the client's approval of that version.
- Opening a link, or a chat app previewing it, being recorded as a decision.
- One client's link exposing another client's work, or any internal note, task or logged time.
- An AI calendar that failed the quality check reaching a client without the audited override.
- GrowPin branding on a page the client sees.

## 3. Approaches

- **A. Posts and tasks as their own records in GrowPin (recommended).** A finished calendar is
  copied into posts; the report never changes. It fits the existing access rules, worker and brand
  kit. It costs the most new screens.
- **B. Make the report's calendar editable.** Less to build, but reports are deliberately
  versioned and mostly read-only. Per-post status, files and decisions do not fit inside one
  report version, and posts written by hand would have no home.
- **C. Connect an existing tool such as ClickUp or Trello.** Fastest for tasks. But approvals,
  client access and Arabic layout would sit outside GrowPin, and that is the part worth owning.

## 4. What the agency sees

### 4.1 Navigation

Two new items after Clients: **Content** and **Tasks**, both across all clients the person can see,
with a client filter. The client page gets tabs: Overview, Content, Tasks and projects, Profile and
sources, Contacts. Today's sections move under those tabs unchanged.

### 4.2 Content

```
Content   [Client: Nakhla v] [Channel v] [Status v]   Month | List   [+ New post]
 Sun        Mon        Tue        Wed        Thu
            4 IG       5          6 IG       7
            Reel                  Carousel
            Approved              With client (3 days)
No date yet: [Launch teaser]
```

- Dragging a post to another day changes its date. On a phone the month shows as a list by day.
- A finished channel calendar has an **Add to content calendar** button. The person chooses which
  posts to add, and posts already added are shown as added. Adding again never duplicates.
- If the calendar is re-run and its posts are rewritten, the new posts can be added as new ones.
  Posts added earlier stay as they are, and the person is told they came from the earlier run. **[call]**
- Only calendars made for one channel can be added. Older mixed calendars cannot. **[call]**

### 4.3 A post

A post has a client, channel, date and time (optional, in the agency's time zone), the channel's own text parts, files or
outside links (Drive, Figma), internal comments, linked tasks and a history.

The text parts and limits come from the existing channel guides. A draft that breaks a limit shows a
warning; it cannot be sent to the client until fixed. **[call]**

| Status | Meaning | Moves on when |
|---|---|---|
| Draft | Being written | Sent for internal review, or to the client |
| Internal review | Waiting on an owner or admin | Approved internally (Ready to send), or returned to draft |
| Ready to send | Can go to the client | Sent to the client, or edited (back to Draft) |
| With client | Waiting for an answer in a live approval link | The client decides, or the link is withdrawn or expires (Ready to send) |
| Changes requested | Client left a note | Edited and sent again |
| Approved | Client approved this version | Marked as posted |
| Posted | Someone published it by hand | Final; can be undone (back to Approved) |

- **Client approval is required before posting** (owner's decision, 2026-12-22). Only an Approved
  post can be marked as posted, and the database enforces this. There is no override in this phase.
- A post waits for an answer in one live link at a time. Withdrawal or expiry changes only the posts
  the client has not answered. **[call]**
- **Internal review is off by default** and can be turned on per client. **[call]**
- Editing the text or files of a post that is with the client is blocked until it is withdrawn.
- Editing the text or files of an approved post returns it to Draft, after a warning. Changing only
  its date does not. **[call]**
- A person can record an approval given by phone. It is stored as "recorded by" that person, never
  as the client's own click. It counts as the client's approval.

### 4.4 Client approval

The agency selects one or more posts of one client, picks a contact, and creates a link. It can copy
the link or open WhatsApp with a ready message in the contact's language.

```
[Agency logo]            Nakhla: 4 posts for your approval
 Instagram, Sun 4 Jan
 [design]  caption...
 [Approve]  [Request changes]
                          1 of 4 answered      [Approve all remaining]
```

- The page uses the agency brand kit and a light theme, in Arabic or English. No GrowPin branding.
- Requesting changes needs a note. Each post is answered once per version.
- A link lasts 14 days **[call]**, can be withdrawn at any time, and shows only its own posts.
- The page says decisions are recorded under the contact's name. Whoever holds the link can answer,
  so the history says "through the link sent to Mona", not that Mona's identity was verified.
- When the client answers, the person who sent the link is notified.
- If no brand kit exists, creating a link asks for one first, as report sharing does.

### 4.5 Tasks, projects and time

- A task has a client (required), title, description, assignees, due date, priority, status (To do,
  In progress, In review, Done), a checklist, comments and files. It may link to a project or a post.
- Views: **My tasks** (the default), a board by status, and a list with filters. Late tasks are marked.
- From a post, **Request design** creates a linked task with the post's topic and design notes.
- A project has a client, name, manager, start and end dates, and status. Progress is done tasks
  over all tasks. It is late when its end date has passed and it is not finished or cancelled.
- Templates are a named list of tasks with due dates counted in days from the project start. Two are
  provided, in both languages: Monthly social media, and New client onboarding. **[call]**
- Time is logged by hand on a task: date, duration (15 minutes to 24 hours), a note, and whether it
  is billable. Never in the future. There is no running timer. **[call]**

### 4.6 Clients

- Contacts: name, role, email, phone, preferred language. An approval link needs a contact.
- Account owner, status (Potential, Active, Paused, Ended), monthly retainer with currency, and
  renewal date.
- CSV import with a downloadable template, Arabic or English headings, a preview, and warnings for
  possible duplicates. It adds clients and never overwrites existing ones. **[call]** If the plan's
  client limit does not cover the whole file, nothing is imported.

## 5. Who can do what

The four roles stay as they are.

| | Owner, admin | Strategist (assigned clients) | Viewer (assigned clients) |
|---|---|---|---|
| See posts, tasks, projects | All clients | Yes | Yes |
| Create and edit them, send to client | Yes | Yes | No |
| Approve internal review | Yes | No | No |
| Be assigned tasks, log time | Yes | Yes | No |
| See time | Everyone's | Own only | None |
| See retainer amounts | Yes | No | No |
| Import clients, edit templates | Yes | No | No |
| See contact names and roles | Yes | Yes | Yes |
| See contact emails and phones **[call]** | Yes | Yes | No |

Designers join as strategists on the clients they work for, and use a seat. A narrower "contributor"
role is left for later. **[call]** GrowPin support access stays read-only and never sees retainers,
time, or contact emails and phones.

## 6. How it is built

### 6.1 Data

New tables, each with `agency_id` and `client_id` where it belongs to a client:

- `posts`: channel, scheduled time, `content` (JSON, validated against the channel guide), status,
  revision number, source run, calendar version and position.
- `post_revisions`: the content and files as sent, one per send. Never changed afterwards.
- `approval_links` and `approval_items`: contact, token, expiry; one item per post revision with
  its decision, note, time and how it was given.
- `projects`, `project_templates`, `tasks`, `task_assignees`, `time_entries`.
- `work_files` (attached to a post or a task) and `work_comments` (internal only).
- `client_contacts` for names, roles and language; `client_contact_details` for email and phone; and
  `client_commercials` for retainer and renewal date. The last two are separate because access rules
  apply to whole rows: viewers and support must not read contact details, nor strategists amounts.

`clients` gains status and account owner. `agencies` gains a time zone, set in the agency settings;
until it is set, UTC is used and the calendar asks for it. **[call]**

A finished run can be re-run in place, which replaces its calendar under the same run. `runs` therefore
gains a calendar version that goes up each time a re-run rewrites the posts, but not when only the
summary or the quality check is repeated. A unique key on source run, calendar version and position
makes adding a calendar twice safe. Report edits do not change the calendar.

### 6.2 Rules it must keep

- Access goes through the existing `can_access_client` and `can_edit_client` checks, and writes go
  through database functions that raise `GP:` codes. New codes are added to README rule 10 and both
  message files.
- Every status change locks the row and checks the current status, so two people or a double click
  cannot record two outcomes. Sending, withdrawing and deciding are written to the audit log.
- Adding posts from a calendar follows report sharing: never when blocked; an audited override when
  the quality check did not pass or was switched off.
- Client pages have two public functions: read a link and record a decision. An unknown, withdrawn
  or expired link gives the same answer. Reading never changes a post. Decisions happen only on a
  button press, so message previews cannot approve anything.
- Public pages keep `noindex`, `no-referrer` and the existing security headers.

### 6.3 Files

- A new private bucket for PNG, JPEG, WebP, GIF, MP4 and PDF, up to 50 MB each **[call]**,
  checked by content and not by name. SVG is refused. So is MOV,
  because it often fails to play on Android; the upload message asks for MP4 or an outside link. **[call]**
- The security policy (README rule 24) blocks video from file storage today. `media-src` must allow the
  Supabase address, for the post page and the client page.
- The website holds no service key, so it cannot hand a private file to an unsigned visitor.
  Creating a link therefore queues a worker job that copies that revision's files into a separate
  preview area and signs their addresses. The link shows "Preparing" until this is done.
- Withdrawal and expiry stop the page at once, and the worker then deletes the preview copies. A
  copy the visitor already opened may stay cached for a short time.
- Storage has a limit per plan, editable in the admin panel: 5 GB to start with. **[call]**

### 6.4 Notifications

The notifications table currently requires a run and allows only run events, and its email query
reads the run. Both must be widened. New events: task assigned, post needs internal review, client
approved, client requested changes, link expiring in 2 days with posts unanswered. Decisions on one
link are grouped, so approving 12 posts sends one email.

## 7. Order of work

Each part gets its own plan and is usable when finished.

1. **Posts and approvals:** contacts, posts, files, adding from calendars, links, notifications.
2. **Tasks, projects and time:** including Request design.
3. **Client records:** account owner, status, retainer, renewal date, CSV import.

`feat-account-check`, which contains the channel calendars this design builds on, is already merged into
`main` on GitHub (pull request 2); part 1 starts from there. The unfinished client assistant branch also
touches plans and the worker queue. It is paused until part 1 is merged **[call]**, and its migrations
must then be re-dated, because they are older than ones already on `main`.

The original SaaS design lists task boards, editable calendars and publishing as outside the first
release. This document replaces that for boards and calendars. The README gains rules for approval
links and post versions.

## 8. How we know it works

- **Access tests:** another agency, an unassigned strategist, a viewer and a support visitor cannot
  read or change what section 5 denies. A link returns only its own posts and no internal data.
- **Approval tests:** a decision applies to one version; editing afterwards removes the approval; a
  second decision, an expired link and a withdrawn link are refused; loading the page changes nothing.
- **Posting tests:** a post in any status other than Approved cannot be marked as posted, even by a
  direct database call; an approval recorded by a person counts.
- **Status tests:** internal approval, withdrawal and expiry all lead to Ready to send; a post cannot
  wait in two live links.
- **Adding from calendars:** every channel, including a two-language blog; adding twice; adding after a
  re-run; blocked and overridden reports.
- **Files:** a disguised file type is refused; an MP4 plays on the client page; previews are deleted after withdrawal and expiry; a
  stopped worker leaves the link on "Preparing" and never shows a broken page.
- **End to end, in Arabic and English, at phone width for the client page:** calendar, edit, design
  task, attach, send, request changes, fix, resend, approve, mark as posted.

## 9. Left to the builder

Column details, component structure, drag-and-drop library, wording, and the exact layout within the
existing design system. Dragging needs a keyboard alternative and must work right to left.

## 10. Later phases

Sales (leads, quotes, contracts); invoices and profit per client; client portal, automations and
WhatsApp; publishing, inbox, ads and SEO; an assistant that can act, and a Claude connector. Each
gets its own design. The request for Meta's publishing permissions can start during this phase.
