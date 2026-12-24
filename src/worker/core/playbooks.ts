// The go-to-market playbooks: what a strategy covers when the client sells to companies, to consumers,
// or to both. Each step is given only its own part. Written for any agency's project: no agency's names,
// fees or tools. Numbers here are starting points, and RULES says how they may be used.
import type { Manager } from "@/lib/runs/departments";
import type { PlaybookKey } from "@/lib/runs/playbook";
import type { SPECIALIST_KEYS } from "@/lib/runs/validate";
import { section } from "./section";

type Specialist = (typeof SPECIALIST_KEYS)[number];
type Role = Specialist | Manager;
type Parts = Partial<Record<Role, string[]>>;

const NAME: Record<PlaybookKey, string> = {
  b2b: "B2B: the client sells to companies",
  b2c: "B2C: the client sells to consumers",
  hybrid: "HYBRID: the client sells to companies and to consumers",
};

const RULES = [
  "The project's own data, answers and brief always win over this playbook. Where a point does not fit this client, leave it out and say why in a few words.",
  'Every number written in this playbook is a starting point, not a fact about the client. When you use one, tag it "assumption" (or "target" for a goal), call it a planning figure, and say it is to be corrected with real results after 30 days.',
  "Compare only the competitors the input names, with what the input says about them. You cannot search the web: list what is not known about them as a data gap.",
  "Plan for the client's own country and the markets the brief names: they decide the channels, the language and the rules that apply.",
  "Never price the agency's own services, fees, discounts or payment terms. The only money in this plan is the client's budget and the client's prices.",
  "Name a kind of tool before a brand, and never write as if the client already uses one the input does not mention.",
];

const B2B: Parts = {
  marketing: [
    "Give one answer to who the client targets, what it promises and which channels carry it. Every campaign has one offer and one landing page.",
    "Agree with Sales on what counts as a qualified lead, so that marketing's numbers and the sales funnel use the same stages.",
  ],
  strategy: [
    "Ideal customers: 3 to 4 company profiles, each with size, revenue band, sectors, who decides, the main pain, what they would buy, and the filters that find them in a contact database.",
    "Decision-makers: one short persona per role that decides, with what triggers a purchase, what they care about and what worries them.",
    "Message: the value proposition, 3 to 5 messaging pillars with one line of proof each, and the client's position against the named competitors.",
    "Channel mix in three groups: owned (website, search content, email, WhatsApp), earned (LinkedIn expertise, case studies, directories, press) and paid (search for people already looking, lead forms, retargeting). Say which come first and why.",
    "Rules and events in the target market that make companies buy, only where the input supports them.",
    "Phases over the plan's period: start (prove it works), improve, then grow, with what must be true to move on.",
  ],
  paid_media: [
    "Search ads for people already looking come first, then lead forms and retargeting. Propose LinkedIn ads only when the deal value can carry their cost.",
    "Split the media budget by platform from a target cost per lead, and show the blended cost per lead and the leads it should bring.",
    "3 to 4 main campaigns, each with one offer and one landing page.",
  ],
  content_social: [
    "Expert content for decision-makers: LinkedIn posts from the client's own people, case studies, and articles that answer buying questions.",
    "Lead magnets worth a work email, such as a checklist, an audit or a calculator, and a webinar topic for each main customer profile.",
  ],
  seo: [
    "Review the website from the text given: titles, headings, language versions, contact details for the target market, forms and WhatsApp.",
    "Pages by buying intent: one per service, per sector and per problem, and comparison pages.",
  ],
  b2b_sales: [
    "A named-account programme: how to choose the first 100 target companies, the people to reach in each, and what is made for them.",
    "The outreach sequence: 5 touches across LinkedIn, email and WhatsApp, and 5 emails: day 1 an observation, day 4 an insight, day 8 proof, day 13 another angle, day 18 a polite close. Say what each one does and give a sample opening line.",
    "Volume: start from 150 to 200 touches a week for the whole team, lowered when the team is smaller.",
    "Discovery questions for each decision-maker, and the qualification check: budget, authority, need and timing.",
  ],
  crm_automation: [
    "Lead stages with a definition and an owner. Lead: any response. Marketing qualified: fits the profile and scores 50 or more. Sales accepted: Sales takes it within 24 hours. Sales qualified: budget, authority, need and timing confirmed and a quote sent. Won: signed, with the first payment received.",
    "The scoring rules behind that score: points for fit and points for behaviour.",
    "Response times: alert within 5 minutes of a qualified lead, first contact within 15 minutes, accept or reject within 24 hours, quote within 48 hours. Say what happens when one is missed.",
    "The nurture track for leads that are not ready, and the CRM fields and alerts all of this needs.",
  ],
  sales_planner: [
    "Work back from the target: pipeline value and deals won, then sales qualified, sales accepted and marketing qualified leads, then leads, by month. Show the conversion rate used at each stage and its origin.",
    "Place the first deals where the client's own sales cycle allows: with a long cycle, early months are measured by pipeline, not revenue.",
  ],
  sales: [
    "The sales playbook: a discovery script for each decision-maker, the demo or meeting plan, what a proposal contains, and replies to the usual objections (the current supplier, a cheaper option, the price, no time).",
    "How a new salesperson is brought up to speed, week by week.",
    "The agreement between marketing and sales: the stages, the response times, and one weekly meeting that looks at both.",
  ],
  bizdev: [
    "Partners who already serve the same companies: vendor directories, chambers of commerce, associations, and complementary suppliers for joint marketing. Rank them and give the first step for each.",
  ],
  analytics: [
    "Three views: marketing (leads and cost by source), pipeline (stage conversion, value and age) and management (target against actual). Say who looks at each, and how often.",
  ],
  cro: ["The landing page for each main campaign: one offer, proof near the form, a short form, and WhatsApp or a call as the second choice."],
  creative: ["Concepts that show proof and expertise to a decision-maker, one for each messaging pillar."],
  commercial: [
    "Check that deal value, margin and conversion rates can carry the cost of winning a customer, and how long that cost takes to come back given the sales cycle.",
    "The four usual risks, each with a fix: a long sales cycle, low awareness against the leading supplier, slow follow-up, and currency moves.",
  ],
};

const B2C: Parts = {
  marketing: [
    "Build one path from awareness to a repeat purchase, and give each channel one job on it.",
    "Say plainly when a target is ambitious: paid media carries the first 90 days, and search takes 4 to 6 months to matter.",
  ],
  strategy: [
    "Customer groups: 3 to 4, each with who they are, what they buy, the usual basket, the main pain and the share of the budget they deserve.",
    "Message: 4 to 5 messaging pillars, each with a line of copy and the kind of proof that supports it.",
    "Position against the named competitors on what consumers compare: price, payment by instalments, delivery, guarantees and trust.",
    "Channel mix: owned (website, WhatsApp, social profiles, email), earned (customer content, reviews, creators), paid (Meta, TikTok, Google, and Snapchat in the Gulf) and partners (instalment providers, marketplaces, delivery).",
    "When the client sells many products, tiers: A for the products that lead campaigns, B for the core range, C for the rest, ranked again every 2 weeks from sales.",
    "Phases over the plan's period: start (prove it works), grow, then scale, with what must be true to move on.",
  ],
  paid_media: [
    "Split the budget across the funnel, starting from 40% awareness, 35% consideration and 25% conversion, and change it to fit what the client already has.",
    "A table by channel: monthly budget, target cost per lead or order, and the leads or orders expected. Use catalogue ads when there are many products.",
    "A weekly loop: measure, find the weak point, test 2 creatives and 1 offer, then scale or stop.",
  ],
  content_social: [
    "Content pillars with the share of each: educate, community, trust and convert.",
    "A monthly rhythm of posts, short videos and stories the client can keep up, in three phases over the plan's period.",
    "Formats that sell to consumers: before and after, guides to choosing, customer content, and myths answered. Never invent a testimonial or a result.",
  ],
  seo: [
    "Review the website from the text given: headings, titles, product or service names, consistent spelling in Arabic, and image descriptions. What cannot be seen from the text, such as speed and structured data, is a check to do, not a finding.",
    "Local search: the Google Business Profile, reviews and directories, when the client has a branch or serves an area.",
    "Category and product or service pages by what people search for.",
  ],
  cro: [
    "The path from visit to order or booking: where people are likely to stop, and the fix for each point.",
    "Trust at the moment of buying: delivery promise, returns, guarantees, reviews and payment choices, cash on delivery and instalments among them where they fit.",
  ],
  crm_automation: [
    "Lead scoring from 0 to 100. Hot, 70 and over: a call or WhatsApp within 5 minutes, with a price and a date. Warm, 40 to 69: catalogue and payment options, then a follow-up within 48 hours. Cold, under 40: retargeting and a monthly message.",
    "The first reply on WhatsApp within 1 minute, automatic, asking for the need, the budget and the area, then handing over to a person.",
    "After the sale: review request, repeat purchase and referral messages.",
  ],
  sales_planner: [
    "Work back from the target: revenue divided by average order value gives orders; orders divided by the lead-to-order rate gives qualified leads; leads divided by the site's conversion rate gives visits. Show each rate and its origin.",
    "Build it up month by month instead of dividing the target equally.",
  ],
  sales: [
    "The path of a lead: captured, first automatic reply, scored, contacted in time, quoted, closed. Name who owns each step.",
    "Replies to the usual objections: price, instalments, delivery and trust.",
    "A 5-day start for the people who answer customers.",
  ],
  bizdev: ["Partners that make buying easier or reach the same consumers: instalment providers, marketplaces, delivery companies, creators and nearby businesses. Rank them and give the first step for each."],
  analytics: [
    "One weekly view: orders or bookings, media spend, cost per order, and revenue for each unit of media spend, by channel.",
    "The events to track from first visit to purchase, and from message to sale when people buy on WhatsApp.",
  ],
  creative: ["Short-video-first concepts for each messaging pillar, with the hook in the first 2 seconds, and a weekly supply of new ones so that ads do not tire."],
  commercial: [
    "Cost and value per customer at the target: the media cost of a new customer, the average order value, the gross profit a customer brings over 24 months, and how long the cost takes to come back. Mark each unknown input instead of guessing it.",
    "The usual risks, each with a fix: site or checkout problems, stock, delivery, tired ads, price competition and currency moves.",
  ],
};

// What joins the two tracks. The tracks' own parts come from the two playbooks above.
const JOINED: Parts = {
  marketing: ["Keep one brand and two engines: separate campaigns, landing pages and budgets for each track, so messages never mix."],
  strategy: [
    "Say which track leads in the first 3 months and why. The faster one, usually consumers, brings cash and data and helps to pay for the slower one.",
    "One value proposition and one position for the brand, then the customer profiles and messages of each track.",
    "How each track feeds the other: staff of business customers who buy for themselves, consumers who own a business, and proof used in both.",
  ],
  paid_media: ["Split the budget between the two tracks first, then by channel inside each. Give the rule for moving money: review it every month and move it towards the track that wins a customer at the better cost for what that customer is worth."],
  content_social: ["Say which channels and pillars serve companies, which serve consumers, and which serve both."],
  seo: ["One website with a clear path for each audience, sharing the same search base."],
  cro: ["Separate landing pages and calls to action for companies and for consumers."],
  crm_automation: ["One CRM with two pipelines, and a rule that sends each new lead to the right one."],
  sales_planner: ["A target and a funnel for each track, then the combined total by month."],
  sales: ["Two ways of selling: who handles each track, and how a small team protects time for the slower one."],
  bizdev: ["Say which track each partner serves."],
  analytics: ["One management view with revenue and pipeline by track, and one working view for each track."],
  commercial: [
    "Judge each track by itself, then together: which one makes money first, and what the other needs until it does.",
    "The risks of running two tracks, each with a fix: a team spread too thin, mixed messages, and money drifting to the faster track.",
  ],
};

const PARTS: Record<Exclude<PlaybookKey, "hybrid">, Parts> = { b2b: B2B, b2c: B2C };

// The specialists a playbook needs beside the deliverable's own. They join when they are on the project's team.
const AGENTS: Record<PlaybookKey, Specialist[]> = {
  b2b: ["b2b_sales", "crm_automation"],
  b2c: ["paid_media", "content_social", "seo", "cro"],
  hybrid: ["b2b_sales", "crm_automation", "paid_media", "content_social", "seo", "cro"],
};

const SECTIONS: Record<PlaybookKey, string[]> = {
  b2b: [
    "Executive summary",
    "Objectives and lead targets (stages, definitions and numbers)",
    "Digital presence today",
    "Competitors and positioning",
    "Target companies, decision-makers and messages",
    "Channels and partners",
    "Demand generation and outreach",
    "Sales process, response times and playbooks",
    "Measurement and tools",
    "Risks and fixes",
    "Phases and calendar",
    "Client budget and next steps",
  ],
  b2c: [
    "Executive summary",
    "Objectives and the sums behind them (revenue, orders, leads, visits)",
    "Website and search today",
    "Competitors and where the client can win",
    "Customer groups and messages",
    "Channels, offer and partners",
    "Campaigns, content and budget split",
    "Handling leads and closing sales",
    "Measurement, and cost and value per customer",
    "Tools",
    "Risks and fixes",
    "Phases and calendar",
    "Client budget and next steps",
  ],
  hybrid: [
    "Executive summary (and which track leads)",
    "Objectives for each track and combined",
    "Digital presence today",
    "Competitors in each track and positioning",
    "Business customers, consumers and shared messages",
    "The two tracks, their channels and partners",
    "Campaigns, budget split between the tracks and the rule for moving money",
    "Two sales funnels and how each is handled",
    "How each track feeds the other",
    "Measurement, and cost and value per customer",
    "Tools",
    "Risks and fixes",
    "Phases and calendar",
    "Client budget and next steps",
  ],
};

const lines = (l: readonly string[]) => l.map((x) => `- ${x}`).join("\n");
const title = (key: PlaybookKey, what: string) => `GO-TO-MARKET PLAYBOOK, ${what} (${NAME[key]})`;
const rules = `Rules for using it:\n${lines(RULES)}`;
const MARKETPLACE = "When the client is a marketplace, its sellers are the business track and its buyers are the consumer track.";

function partText(key: PlaybookKey, role: string): string {
  const of = (p: Parts) => p[role as Role] ?? [];
  if (key !== "hybrid") return lines(of(PARTS[key]));
  const blocks: [string, string[]][] = [
    ["For both tracks together:", of(JOINED)],
    ["For the business track:", of(B2B)],
    ["For the consumer track:", of(B2C)],
  ];
  const text = blocks.filter(([, l]) => l.length).map(([t, l]) => `${t}\n${lines(l)}`);
  return text.length ? [MARKETPLACE, ...text].join("\n") : "";
}

export const playbookAgents = (key: PlaybookKey | null): string[] => (key ? AGENTS[key] : []);

/** For the Commercial Director's direction: what the strategy has to cover. */
export function playbookRoute(key: PlaybookKey | null): string {
  if (!key) return "";
  return section(
    title(key, "WHAT IT COVERS"),
    `The strategy covers these, in this order:\n${lines(SECTIONS[key])}\n` +
      (key === "hybrid" ? `${MARKETPLACE} Say in your direction which track leads in the first 3 months.\n` : "") +
      `Each manager and specialist is given their own part of the playbook, so give the direction and do not list its points.\n${rules}`,
  );
}

/** For a manager's brief: its own part, which its specialists' tasks must serve. */
export function playbookBrief(key: PlaybookKey | null, manager: Manager): string {
  if (!key) return "";
  return section(
    title(key, "YOUR DEPARTMENT'S PART"),
    `${partText(key, manager)}\nEach of your specialists is given their own part when they work. Make their tasks specific to this client, and do not repeat the playbook in them.\n${rules}`,
  );
}

/** For whoever does the work, a specialist or a manager. Nothing for a role the playbook does not name. */
export function playbookPart(key: PlaybookKey | null, role: string): string {
  const text = key ? partText(key, role) : "";
  return key && text ? section(title(key, "YOUR PART"), `Cover each of these for this client:\n${text}\n${rules}`) : "";
}

/** For the final writer: the sections, in order. */
export function playbookReport(key: PlaybookKey | null): string {
  if (!key) return "";
  return section(
    title(key, "REPORT SECTIONS"),
    `Write the narrative under exactly these Markdown headings, in this order, translated into the report's language and without the notes in brackets:\n${SECTIONS[key].map((s, i) => `${i + 1}. ${s}`).join("\n")}\n` +
      "Give each two to five short sentences or bullets that decide something, about 900 words in all, and point to the department's part for the detail. " +
      `Where the evidence is missing, keep the heading and say in one line what is needed.\n${rules}`,
  );
}

/** For the quality check. */
export function playbookCheck(key: PlaybookKey | null): string {
  if (!key) return "";
  return section(
    title(key, "WHAT TO CHECK"),
    `The narrative must have a section for each of these, under this or a translated heading:\n${lines(SECTIONS[key])}\n` +
      "A missing section is a major issue. A section that says what information is needed is not missing. The sections are short on purpose: the departments' full parts are added to the report after this check, so do not ask for their detail here.\n" +
      `Also raise a major issue when one of these rules is broken:\n${lines(RULES)}`,
  );
}
