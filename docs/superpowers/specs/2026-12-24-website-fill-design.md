# Filling the Business step from the website

**Why:** in the guided setup, a person types what the project's website already says. The Business step should start filled in, and the person should stay in charge of every answer.

**Goals:** suggest answers from the website while the person can already type; say where each came from; never overwrite; never guess silently.
**Non-goals:** filling other steps, running scripts on a website, reading more than the five pages the reader reads today.
**Anti-goals:** a made-up price or competitor; a suggestion saved without the person pressing Next; a step that waits for the website.

## What the person sees

1. They enter the website in Basics and press Save and continue.
2. The Business step opens at once and says the website is being read. They can type meanwhile.
3. Answers appear in the fields nobody touched, marked "From the website". Business model and ideal customers are marked "Suggested, please check", because they are worked out and not read.
4. Changing an answer removes its mark. Next saves the step.
5. What the website does not say stays empty. A website that cannot be read gives its reason and a "Try again" button.

Answers are written in the language the screen is in.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Read the pages after the response, queue one small AI job for the worker, and let the page look for the result | The person never waits. Follows rule 17. Needs a small migration |
| B | Call the model from the page's own request | Less code, but the person waits up to a minute, and it breaks rule 17 |
| C | Copy the page's title and description without AI | Free, but fills one or two fields, often with slogans |

## How it works

- `start_website_read` records that a reading started (`website_reads`) and refuses a repeat: the same address within 30 seconds, any address within 15.
- `startWebsiteFillAction` reads the site after the response, stores the snapshot as today, and calls `request_website_answers`, which adds a row to `digests`.
- The worker runs the `website_reader` agent and keeps only valid answers. Code drops a price or competitor that is not in the website's text.
- `getWebsiteFill` says where the reading stands; the page asks every 3 seconds. After a minute without a reading, or three minutes without answers, it stops waiting and offers to try again.
- Saved sources: `from_website` with the snapshot, `assumption` for the two worked-out answers, `client_provided` for anything edited.
- A reading is one small AI call and does not count as one of the agency's runs.
