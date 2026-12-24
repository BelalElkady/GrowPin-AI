import { z } from "zod";
import { LEGACY_FIELDS, type PostField } from "@/lib/reports/calendar-options";
import { CHANNELS } from "@/lib/reports/channels";
import { websiteOutput } from "@/lib/website/answers";

export const AGENT_KINDS = [
  "planner",
  "specialist",
  "consolidator",
  "qa",
  "digest",
  "calendar",
  "analyst",
  "website",
] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];

export const AGENT_ORIGINS = [
  "client_data",
  "target",
  "assumption",
  "benchmark",
  "unknown",
] as const;
export const origin = z.enum(AGENT_ORIGINS);
// An agency editing a figure marks it "edited"; agents can never claim it (spec 7.6).
export const reportOrigin = z.enum([...AGENT_ORIGINS, "edited"]);
export const sourceRef = z.object({
  kind: z.enum(["profile", "document", "data_file", "website", "system", "none"]),
  ref: z.string().nullable(),
});

const buildMetric = (o: typeof origin | typeof reportOrigin) =>
  z
    .object({
      label: z.string().min(1),
      value: z.number().nullable(),
      unit: z.string().nullable(),
      period: z.string().nullable(),
      origin: o,
      source: sourceRef,
      rationale: z.string().nullable(),
      needs: z.string().nullable(),
    })
    .refine((m) => m.origin !== "unknown" || !!m.needs, {
      message: "unknown origin needs `needs`",
      path: ["needs"],
    })
    .refine(
      (m) =>
        !["target", "assumption", "benchmark"].includes(m.origin) ||
        !!m.rationale,
      {
        message: "target, assumption and benchmark need a rationale",
        path: ["rationale"],
      },
    );

export const metric = buildMetric(origin);

const buildChart = (o: typeof origin | typeof reportOrigin) =>
  z.object({
    type: z.enum(["funnel", "bar", "stacked_bar", "line", "donut", "table"]),
    title: z.string().min(1),
    series: z.array(
      z.object({
        name: z.string(),
        origin: o,
        points: z.array(
          z.object({ label: z.string(), value: z.number().nullable() }),
        ),
      }),
    ),
  });

export const chart = buildChart(origin);

export const roadmapItem = z
  .object({
    workstream: z.string(),
    item: z.string(),
    start_week: z.number().int().min(1).max(52),
    end_week: z.number().int().min(1).max(52),
    owner: z.string(),
    depends_on: z.string().nullable(),
  })
  .refine((r) => r.end_week >= r.start_week, {
    message: "end_week before start_week",
    path: ["end_week"],
  });

// A figure of an activity: what it costs, or what it should bring.
const buildFigure = (o: typeof origin | typeof reportOrigin) =>
  z.object({
    value: z.number().nullable(),
    unit: z.string().nullable(),
    origin: o,
    // How it was worked out, or what is needed when it is unknown.
    note: z.string().nullable(),
  });

const buildActivity = (o: typeof origin | typeof reportOrigin) =>
  z
    .object({
      activity: z.string().min(1),
      owner: z.string(),
      start_week: z.number().int().min(1).max(52),
      end_week: z.number().int().min(1).max(52),
      cost: buildFigure(o),
      kpi: z.string(),
      result: buildFigure(o),
    })
    .refine((a) => a.end_week >= a.start_week, {
      message: "end_week before start_week",
      path: ["end_week"],
    });

export const calendarItem = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  channel: z.string(),
  format: z.string(),
  topic: z.string(),
});

export const POST_CATEGORIES = ["engagement", "lead_generation"] as const;
const written = z.string().min(1);

// Everything one post needs to be published and designed, in both languages.
const postContent = {
  category: z.enum(POST_CATEGORIES),
  pillar: written,
  format: written,
  on_screen_ar: written,
  on_screen_en: written,
  caption_social_ar: written,
  caption_social_en: written,
  caption_linkedin_ar: written,
  caption_linkedin_en: written,
  cta: written,
  hashtags_ar: written,
  hashtags_en: written,
  // Only lead-generation posts have one: in Arabic, or in English for an English-only calendar.
  pinned_comment_ar: z.string(),
  pinned_comment_en: z.string(),
  visual_direction: written,
  image_prompt: written,
  aspect_ratio: written,
  // What the channels of a calendar made for one channel are made of (see reports/channels.ts).
  caption_ar: written,
  caption_en: written,
  script_ar: written,
  script_en: written,
  title_ar: written,
  title_en: written,
  meta_description_ar: written,
  meta_description_en: written,
  slug_ar: written,
  slug_en: written,
  focus_keyword_ar: written,
  focus_keyword_en: written,
  body_ar: written,
  body_en: written,
  sound: written,
};

// The calendar writer's answer: a batch of posts, each tied to its place in the plan by `ref`.
export const fullPost = z.object({ ref: z.number().int(), idea: written, ...postContent });
const pick = (fields: readonly PostField[]) => Object.fromEntries(["ref", "idea", ...fields].map((k) => [k, true])) as { ref: true };
// A calendar with no answers is written as the whole planning sheet.
export const calendarOutput = z.object({ posts: z.array(fullPost.pick(pick(LEGACY_FIELDS))) });
// The answer for a calendar that asked for only some parts of a post.
export function calendarOutputFor(fields: readonly PostField[]) {
  return z.object({ posts: z.array(fullPost.pick(pick(fields))) });
}

// A calendar entry in a saved report: the plan's four fields, plus the written post when there is
// one. Specialists and the consolidation answer with `calendarItem` alone.
export const calendarEntry = calendarItem
  .extend(z.object(postContent).partial().shape)
  .extend({ format: z.string(), channel_key: z.enum(CHANNELS).optional() });

const buildReportData = <C extends z.ZodType>(o: typeof origin | typeof reportOrigin, entry: C) =>
  z.object({
    metrics: z.array(buildMetric(o)).default([]),
    charts: z.array(buildChart(o)).default([]),
    roadmap: z.array(roadmapItem).default([]),
    activities: z.array(buildActivity(o)).default([]),
    calendar: z.array(entry).default([]),
    risks: z.array(z.string()).default([]),
    assumptions: z.array(z.string()).default([]),
    data_gaps: z.array(z.string()).default([]),
  });

export const reportData = buildReportData(origin, calendarItem);
// The shape of a saved report, including figures an agency has edited. The budget for the whole plan
// comes from the profile (reports/budget.ts), never from a model.
export const editableReportData = buildReportData(reportOrigin, calendarEntry).extend({
  budget: z.object({ value: z.number(), currency: z.string() }).nullable().default(null),
});

export const specialistOutput = z.object({
  narrative: z.string().min(1),
  data: reportData,
});
export const consolidatorOutput = specialistOutput;

export const plannerOutput = z.object({
  objective: z.string().min(1),
  gaps: z.array(z.string()).default([]),
  assumptions: z.array(z.string()).default([]),
  questions: z.array(z.string()).default([]),
  steps: z.array(
    z.object({
      agent: z.string(),
      task: z.string(),
      depends_on: z.array(z.string()).default([]),
      rationale: z.string(),
    }),
  ),
  omissions: z
    .array(z.object({ agent: z.string(), reason: z.string() }))
    .default([]),
});

export const qaOutput = z.object({
  verdict: z.enum(["pass", "needs_revision", "blocked"]),
  summary: z.string().min(1),
  issues: z.array(
    z.object({
      severity: z.enum(["critical", "major", "minor"]),
      location: z.string(),
      problem: z.string(),
      fix: z.string(),
    }),
  ),
  number_checks: z.array(
    z.object({
      label: z.string(),
      claimed_origin: z.string(),
      verified: z.boolean(),
      note: z.string(),
    }),
  ),
});

export const digestOutput = z.object({
  facts: z.array(
    z.object({
      text: z.string().min(1),
      source: z.object({
        page: z.number().int().nullable(),
        sheet: z.string().nullable(),
        column: z.string().nullable(),
        url: z.string().nullable(),
      }),
    }),
  ),
});

// What the account analyst submits through its submit_findings tool. The worker checks each finding's
// numbers against what the tools returned before anything is kept.
export const analystOutput = z.object({
  summary: z.string().min(1).max(600),
  findings: z
    .array(z.object({ text: z.string().min(1).max(400), post_ids: z.array(z.string()).max(10) }))
    .min(1)
    .max(6),
  missing: z.array(z.string().max(200)).max(6),
});

const SCHEMAS: Record<AgentKind, z.ZodType> = {
  planner: plannerOutput,
  specialist: specialistOutput,
  consolidator: consolidatorOutput,
  qa: qaOutput,
  digest: digestOutput,
  calendar: calendarOutput,
  analyst: analystOutput,
  website: websiteOutput,
};

export function outputSchemaFor(kind: AgentKind): z.ZodType {
  return SCHEMAS[kind];
}

// Providers' strict structured-output modes reject these keywords (Anthropic returns 400). Zod
// still enforces them when the answer is parsed; only the schema sent on the wire is trimmed.
const UNSUPPORTED = new Set([
  "$schema",
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "multipleOf",
  "pattern",
  "format",
]);

// `properties` maps field names (a field may be called "format"), so its keys are never filtered.
export function sanitize(node: unknown, isPropertyMap = false): unknown {
  if (Array.isArray(node)) return node.map((n) => sanitize(n));
  if (node && typeof node === "object")
    return Object.fromEntries(
      Object.entries(node as Record<string, unknown>)
        .filter(([k]) => isPropertyMap || !UNSUPPORTED.has(k))
        .map(([k, v]) => [
          k,
          sanitize(v, !isPropertyMap && k === "properties"),
        ]),
    );
  return node;
}

export function jsonSchemaFor(
  kind: AgentKind,
  calendarFields?: readonly PostField[],
): {
  name: string;
  schema: object;
} {
  const schema = kind === "calendar" && calendarFields ? calendarOutputFor(calendarFields) : SCHEMAS[kind];
  return {
    name: `growpin_${kind}`,
    schema: sanitize(z.toJSONSchema(schema, { io: "output" })) as object,
  };
}

const FAKE_SPECIALISTS = [
  "strategy",
  "paid_media",
  "crm_automation",
  "commercial",
  "seo",
  "content_social",
  "b2b_sales",
  "analytics",
  "cro",
  "creative",
  "sales_planner",
  "sales_enablement",
  "partnerships",
];

const FAKE_SPECIALIST_METRICS = [
  { label: "Sample metric A", value: 10, unit: null, period: null, origin: "target", source: { kind: "none", ref: null }, rationale: "Fake", needs: null },
  { label: "Sample metric B", value: null, unit: null, period: null, origin: "unknown", source: { kind: "none", ref: null }, rationale: null, needs: "Real data" },
];
const FAKE_SPECIALIST_CHARTS = [
  { type: "bar", title: "Sample chart", series: [{ name: "Sample", origin: "target", points: [{ label: "A", value: 1 }, { label: "B", value: 2 }] }] },
];

const EMPTY_DATA = {
  metrics: [],
  charts: [],
  roadmap: [],
  activities: [],
  calendar: [],
  risks: [],
  assumptions: [],
  data_gaps: [],
};

const none = { kind: "none", ref: null } as const;
// Ten activities. A cost names no currency, as the fake model cannot know the project's; one is unknown.
const FAKE_ACTIVITIES = [
  ["Fix call tracking", "Analytics lead", 1, 3, 0, "Calls tracked", 95, "%"],
  ["Launch search ads", "Paid media lead", 3, 12, 900, "Leads", 180, "leads"],
  ["Run social lead forms", "Paid media lead", 4, 12, 600, "Leads", 90, "leads"],
  ["Rewrite the booking page", "Web lead", 2, 4, 300, "Booking rate", 8, "%"],
  ["Publish service pages", "SEO lead", 2, 10, 250, "Organic visits", 2400, "visits"],
  ["Film patient questions", "Content lead", 3, 9, 400, "Video views", 30000, "views"],
  ["Answer leads in 10 minutes", "Sales lead", 1, 12, 0, "Reply time", 10, "minutes"],
  ["Email past customers", "CRM lead", 5, 11, 100, "Bookings", 25, "bookings"],
  ["Collect reviews", "Front desk", 2, 12, 0, "New reviews", 60, "reviews"],
  ["Sign two referral partners", "Partnerships lead", 6, 12, null, "Referred leads", null, "leads"],
].map(([activity, owner, start_week, end_week, cost, kpi, result, unit]) => ({
  activity,
  owner,
  start_week,
  end_week,
  cost: { value: cost, unit: null, origin: cost == null ? "unknown" : "assumption", note: cost == null ? "The partners' terms" : "Fake estimate" },
  kpi,
  result: { value: result, unit, origin: result == null ? "unknown" : "target", note: result == null ? "The partners' size" : null },
}));

const FAKE_REPORT_DATA = {
  metrics: [
    {
      label: "Monthly leads now",
      value: 140,
      unit: null,
      period: "month",
      origin: "client_data",
      source: { kind: "profile", ref: "goals" },
      rationale: null,
      needs: null,
    },
    {
      label: "90-day lead target",
      value: 320,
      unit: null,
      period: "month",
      origin: "target",
      source: none,
      rationale: "Doubling is realistic with paid search",
      needs: null,
    },
    {
      label: "Budget",
      value: 6000,
      unit: "USD",
      period: "month",
      origin: "assumption",
      source: none,
      rationale: "Typical for the segment",
      needs: null,
    },
    {
      label: "Cost per lead",
      value: null,
      unit: "USD",
      period: null,
      origin: "unknown",
      source: none,
      rationale: null,
      needs: "Ad account export",
    },
    {
      label: "Lead to booking rate",
      value: 34,
      unit: "%",
      period: null,
      origin: "assumption",
      source: none,
      rationale: "From the lead funnel",
      needs: null,
    },
    {
      label: "Bookings target",
      value: 110,
      unit: null,
      period: "month",
      origin: "target",
      source: none,
      rationale: "From the lead funnel",
      needs: null,
    },
  ],
  charts: [
    {
      type: "funnel",
      title: "Lead funnel",
      series: [
        {
          name: "Target",
          origin: "target",
          points: [
            { label: "Visitors", value: 18000 },
            { label: "Leads", value: 320 },
            { label: "Booked", value: 110 },
          ],
        },
      ],
    },
    {
      type: "bar",
      title: "Budget split",
      series: [
        {
          name: "Share",
          origin: "assumption",
          points: [
            { label: "Search", value: 40 },
            { label: "Social", value: 30 },
            { label: "SEO", value: 20 },
          ],
        },
      ],
    },
    {
      type: "donut",
      title: "Lead sources",
      series: [
        {
          name: "Share",
          origin: "client_data",
          points: [
            { label: "Referral", value: 60 },
            { label: "Walk-in", value: 40 },
          ],
        },
      ],
    },
  ],
  roadmap: [
    {
      workstream: "Tracking",
      item: "Fix call tracking",
      start_week: 1,
      end_week: 3,
      owner: "analytics",
      depends_on: null,
    },
    {
      workstream: "Paid",
      item: "Launch search ads",
      start_week: 3,
      end_week: 12,
      owner: "paid_media",
      depends_on: "Tracking",
    },
    {
      workstream: "Review",
      item: "Review the first quarter",
      start_week: 12,
      end_week: 13,
      owner: "strategy",
      depends_on: "Paid",
    },
  ],
  activities: FAKE_ACTIVITIES,
  calendar: [
    {
      date: "2026-12-03",
      channel: "Instagram",
      format: "Reel",
      topic: "Implants explained",
    },
  ],
  risks: ["Ad costs may rise"],
  assumptions: ["Budget stays flat"],
  data_gaps: ["Cost per lead needs an ad account export"],
};

// Small valid output per kind. The literal FAKE-MODEL-OUTPUT lets e2e find it.
export function cannedOutput(kind: AgentKind): unknown {
  switch (kind) {
    case "planner":
      return {
        objective: "FAKE-MODEL-OUTPUT objective",
        gaps: [],
        assumptions: [],
        questions: [],
        // Every specialist, independent, so the plan validates for every deliverable type.
        steps: FAKE_SPECIALISTS.map((agent) => ({
          agent,
          task: `Cover ${agent}`,
          depends_on: [],
          rationale: "Fake plan",
        })),
        omissions: [],
      };
    case "qa":
      return {
        verdict: "pass",
        summary: "FAKE-MODEL-OUTPUT summary",
        issues: [],
        number_checks: [],
      };
    case "digest":
      return {
        facts: [
          {
            text: "FAKE-MODEL-OUTPUT fact",
            source: { page: 1, sheet: null, column: null, url: null },
          },
        ],
      };
    case "analyst":
      return {
        summary: "FAKE-MODEL-OUTPUT summary",
        findings: [{ text: "FAKE-MODEL-OUTPUT finding", post_ids: ["1"] }],
        missing: [],
      };
    case "website":
      return {
        company: "FAKE-MODEL-OUTPUT company",
        industry: "Food delivery",
        sub_industry: "Meal plans",
        business_model: "hybrid",
        products: [{ name: "Weekly meal plans", price: { amount: 400, currency: "EGP" } }, { name: "Office catering", price: null }],
        ideal_customers: "Offices and homes in Cairo",
        competitors: [],
        sales_cycle: null,
        sales_process: null,
      };
    case "calendar":
      return {
        posts: [
          {
            ref: 1,
            category: "engagement",
            pillar: "Myth-Busting",
            format: "Reel (IG/FB) + LinkedIn text post",
            idea: "FAKE-MODEL-OUTPUT post idea",
            on_screen_ar: "موقعك بيبيع ولا بس موجود؟",
            on_screen_en: "Does your website sell, or just exist?",
            caption_social_ar: "فيه فرق كبير بين موقع شكله حلو وموقع بيبيع خلال 3-5 أيام.",
            caption_social_en: "A site that looks nice is not a site that sells.",
            caption_linkedin_ar: "موقع الشركة غالبًا أول نقطة تواصل مع العميل المحتمل.",
            caption_linkedin_en: "Your website is often the first touchpoint with a client.",
            cta: "احجز مكالمة / Book a call",
            hashtags_ar: "#تسويق #مواقع",
            hashtags_en: "#Marketing #Web",
            pinned_comment_ar: "",
            pinned_comment_en: "",
            visual_direction: "Browser mock-up on a dark background",
            image_prompt: "A browser window floating on black, no text",
            aspect_ratio: "4:5 (feed) / 9:16 (Reel cover)",
          },
        ],
      };
    case "consolidator":
      // A small but complete report, so e2e can see tiles, charts, roadmap, activities and calendar.
      return {
        narrative:
          "FAKE-MODEL-OUTPUT narrative\n\n## Plan\n\n- **First** step\n- Second step",
        data: FAKE_REPORT_DATA,
      };
    default:
      // A specialist answer with the figures and the chart a real one must carry.
      return { narrative: "FAKE-MODEL-OUTPUT narrative", data: { ...EMPTY_DATA, metrics: FAKE_SPECIALIST_METRICS, charts: FAKE_SPECIALIST_CHARTS, calendar: FAKE_REPORT_DATA.calendar } };
  }
}

export function kindFromSchemaName(name: string): AgentKind | null {
  const k = name.replace(/^growpin_/, "");
  return (AGENT_KINDS as readonly string[]).includes(k)
    ? (k as AgentKind)
    : null;
}
