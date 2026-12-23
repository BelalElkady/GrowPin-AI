export type FieldType =
  | "text"
  | "longtext"
  | "select"
  | "list"
  | "products"
  | "money"
  | "target"
  | "links"
  | "country";

export type FieldDef = {
  key: string;
  type: FieldType;
  required: boolean;
  options?: readonly string[];
};

// The currencies a project can work in; the first is the default for a money field.
export const CURRENCIES = ["EGP", "USD", "EUR", "GBP", "SAR", "AED", "KWD", "QAR", "BHD", "OMR", "JOD"] as const;
export const TARGET_MEASURES = ["leads", "customers", "orders", "bookings", "revenue", "followers"] as const;

// The required fields are also listed in private.setup_required_facts (a unit test compares them).
// Labels and hints live in messages under knowledge.fields.<key>.
export const FIELDS: readonly FieldDef[] = [
  { key: "company", type: "longtext", required: true },
  { key: "country", type: "country", required: true },
  { key: "industry", type: "text", required: true },
  { key: "sub_industry", type: "text", required: false },
  {
    key: "business_model",
    type: "select",
    required: true,
    options: ["b2b", "b2c", "d2c", "marketplace", "hybrid"],
  },
  { key: "products", type: "products", required: true },
  { key: "ideal_customers", type: "longtext", required: true },
  { key: "objectives", type: "longtext", required: true },
  { key: "currency", type: "select", required: true, options: CURRENCIES },
  { key: "target", type: "target", required: false },
  { key: "budget", type: "money", required: false },
  {
    key: "plan_period",
    type: "select",
    required: false,
    options: ["1_month", "3_months", "6_months", "12_months"],
  },
  { key: "channels", type: "list", required: false },
  { key: "social_profiles", type: "links", required: false },
  { key: "competitors", type: "list", required: false },
  { key: "sales_cycle", type: "text", required: false },
  { key: "sales_process", type: "longtext", required: false },
];

export const fieldByKey = (key: string): FieldDef | undefined =>
  FIELDS.find((f) => f.key === key);
