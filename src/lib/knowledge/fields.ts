export type FieldType =
  | "text"
  | "longtext"
  | "select"
  | "list"
  | "products"
  | "money"
  | "country";

export type FieldDef = {
  key: string;
  type: FieldType;
  required: boolean;
  options?: readonly string[];
};

// Labels and hints live in messages under knowledge.fields.<key>.
export const FIELDS: readonly FieldDef[] = [
  { key: "company", type: "longtext", required: true },
  { key: "country", type: "country", required: false },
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
  { key: "budget", type: "money", required: false },
  { key: "channels", type: "list", required: false },
  { key: "competitors", type: "list", required: false },
  { key: "sales_cycle", type: "text", required: false },
  { key: "sales_process", type: "longtext", required: false },
];

export const fieldByKey = (key: string): FieldDef | undefined =>
  FIELDS.find((f) => f.key === key);
