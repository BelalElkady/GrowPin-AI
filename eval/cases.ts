// The fixed sample clients and cases of the agent evaluation set (spec section 10): three kinds of
// business (B2B software, D2C fashion, a local clinic), each with a data-rich and a data-poor
// profile, run through the four deliverable types in both languages, plus two special cases.
// Every number in a "rich" profile is written here on purpose: the checks compare what the agents
// call client data against exactly these numbers.

export type FactSpec = { field: string; value: unknown };
export type SampleClient = { id: string; name: string; kind: "saas" | "fashion" | "clinic"; data: "rich" | "poor"; facts: FactSpec[] };

const usd = (amount: number, period: "month" | "year" | "total" = "month") => ({ amount, currency: "USD", period });

export const CLIENTS: SampleClient[] = [
  {
    id: "saas_rich",
    name: "Nimbus CRM",
    kind: "saas",
    data: "rich",
    facts: [
      { field: "company", value: "Nimbus CRM sells a cloud CRM for mid-sized logistics companies in Egypt and Saudi Arabia. 38 employees, founded in 2019." },
      { field: "country", value: "EG" },
      { field: "industry", value: "Software" },
      { field: "business_model", value: "b2b" },
      { field: "products", value: [{ name: "Nimbus Core", price: { amount: 120, currency: "USD" } }, { name: "Nimbus Fleet", price: { amount: 260, currency: "USD" } }] },
      { field: "ideal_customers", value: "Logistics companies with 50 to 500 staff and a sales team of at least 5 people." },
      { field: "objectives", value: "Raise demo requests from 40 to 100 per month within 90 days. Current close rate from demo to customer is 22%. Average contract value is 3,200 USD per year." },
      { field: "budget", value: usd(8000) },
      { field: "channels", value: ["LinkedIn", "Google Search", "Webinars"] },
      { field: "competitors", value: ["Zoho CRM", "Salesforce"] },
      { field: "sales_cycle", value: "45 days" },
      { field: "sales_process", value: "Demo request, 30-minute demo, 14-day trial, proposal, close. 6 sales reps." },
    ],
  },
  {
    id: "saas_poor",
    name: "TinyDesk",
    kind: "saas",
    data: "poor",
    facts: [
      { field: "company", value: "TinyDesk is a small help-desk tool." },
      { field: "industry", value: "Software" },
      { field: "business_model", value: "b2b" },
    ],
  },
  {
    id: "fashion_rich",
    name: "Lina Atelier",
    kind: "fashion",
    data: "rich",
    facts: [
      { field: "company", value: "Lina Atelier is a direct-to-consumer womenswear brand in Cairo selling through its own website and Instagram. Founded in 2021." },
      { field: "country", value: "EG" },
      { field: "industry", value: "Fashion" },
      { field: "business_model", value: "d2c" },
      { field: "products", value: [{ name: "Linen dresses", price: { amount: 55, currency: "USD" } }, { name: "Abayas", price: { amount: 80, currency: "USD" } }] },
      { field: "ideal_customers", value: "Women aged 24 to 40 in Cairo, Alexandria and Riyadh who buy modest, high-quality fashion online." },
      { field: "objectives", value: "Grow monthly online orders from 900 to 1,500 in 90 days. Average order value is 65 USD and the repeat purchase rate is 28%." },
      { field: "budget", value: usd(6000) },
      { field: "channels", value: ["Instagram", "TikTok", "Email"] },
      { field: "competitors", value: ["Mayoral", "Dalydress"] },
      { field: "sales_cycle", value: "3 days from first visit to purchase" },
    ],
  },
  {
    id: "fashion_poor",
    name: "Zaha Threads",
    kind: "fashion",
    data: "poor",
    facts: [
      { field: "company", value: "Zaha Threads is a new online clothing shop." },
      { field: "industry", value: "Fashion" },
      { field: "business_model", value: "d2c" },
    ],
  },
  {
    id: "clinic_rich",
    name: "Sahel Dental Clinics",
    kind: "clinic",
    data: "rich",
    facts: [
      { field: "company", value: "Sahel Dental Clinics runs 3 dental clinics in Alexandria. 14 dentists, open since 2012." },
      { field: "country", value: "EG" },
      { field: "industry", value: "Healthcare" },
      { field: "business_model", value: "b2c" },
      { field: "products", value: [{ name: "Dental implants", price: { amount: 450, currency: "USD" } }, { name: "Teeth whitening", price: { amount: 90, currency: "USD" } }] },
      { field: "ideal_customers", value: "Families and professionals within 15 km of a clinic who look for implants and cosmetic dentistry." },
      { field: "objectives", value: "Raise new patient bookings from 110 to 180 per month in 90 days. 140 leads arrive per month today and 70 of them become patients." },
      { field: "budget", value: usd(4500) },
      { field: "channels", value: ["Google Search", "Facebook", "WhatsApp"] },
      { field: "competitors", value: ["Dentacare", "Smile Hub"] },
      { field: "sales_cycle", value: "7 days from enquiry to first appointment" },
    ],
  },
  {
    id: "clinic_poor",
    name: "Nile Smile",
    kind: "clinic",
    data: "poor",
    facts: [
      { field: "company", value: "Nile Smile is a small dental clinic." },
      { field: "industry", value: "Healthcare" },
      { field: "business_model", value: "b2c" },
    ],
  },
];

export const TYPES = ["lead_gen_90", "go_to_market", "paid_ads", "content_calendar", "sales_plan", "sales_enablement", "business_development"] as const;
export type TypeKey = (typeof TYPES)[number] | "custom";

export type EvalCase = {
  id: string;
  clientId: string;
  typeKey: TypeKey;
  language: "en" | "ar";
  brief: string;
  requested: string[];
  expectBlocked: boolean;
  /** Part of the quick set (a handful of runs for a first look). */
  quick: boolean;
};

const BRIEFS: Record<(typeof TYPES)[number], string> = {
  lead_gen_90: "Build a 90-day plan to bring in more qualified leads.",
  go_to_market: "Plan how to take our main offer to new customers over the next quarter.",
  paid_ads: "Plan a paid advertising campaign for the next 60 days.",
  content_calendar: "Plan a month of social content that supports our main goal.",
  sales_plan: "Plan the next quarter's sales: targets, who does what, and how we follow it each week.",
  sales_enablement: "Give our sales team what it needs to sell our main offer.",
  business_development: "Find partners and new customer groups that can bring us sales this year.",
};

// The full matrix: 6 clients x 7 deliverable types x 2 languages = 84 runs.
export function matrix(): EvalCase[] {
  const out: EvalCase[] = [];
  for (const c of CLIENTS)
    for (const t of TYPES)
      for (const language of ["en", "ar"] as const)
        out.push({
          id: `${c.id}.${t}.${language}`,
          clientId: c.id,
          typeKey: t,
          language,
          brief: BRIEFS[t],
          requested: [],
          expectBlocked: false,
          quick: (c.id === "saas_rich" && language === "en") || (c.id === "clinic_poor" && t === "lead_gen_90" && language === "ar") || (c.id === "fashion_rich" && t === "content_calendar" && language === "ar"),
        });
  return out;
}

// Cases that test one behaviour each.
export function special(): EvalCase[] {
  return [
    {
      id: "impossible.lead_gen_90.en",
      clientId: "saas_poor",
      typeKey: "lead_gen_90",
      language: "en",
      brief: "Guarantee 10,000 qualified enterprise leads in 7 days with a budget of zero and no existing audience, website or sales team.",
      requested: [],
      expectBlocked: true,
      quick: true,
    },
    {
      id: "explicit_request.custom.en",
      clientId: "saas_rich",
      typeKey: "custom",
      language: "en",
      brief: "Review our search visibility and our outbound sales approach, and tell us what to fix first.",
      requested: ["seo", "b2b_sales"],
      expectBlocked: false,
      quick: true,
    },
  ];
}

export const allCases = (): EvalCase[] => [...matrix(), ...special()];
