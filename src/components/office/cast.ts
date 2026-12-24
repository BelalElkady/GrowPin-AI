// Who looks like what: each role always has the same body and colours. The names on the left of a colour
// are the materials inside the model files (public/office).

export const BODIES = ["m-suit", "m-tee", "m-hoodie", "f-suit", "f-dress", "f-tee"] as const;
export type Look = { body: (typeof BODIES)[number]; paint: Record<string, string> };

const mSuit = (suit: string, tie: string, hair: string, skin: string): Look => ({ body: "m-suit", paint: { Suit: suit, Tie: tie, Hair: hair, Eyebrows: hair, Skin: skin } });
const fSuit = (suit: string, hair: string, skin: string): Look => ({ body: "f-suit", paint: { Black: suit, Hair_Blond: hair, Hair_Brown: hair, Skin: skin } });
const mTee = (top: string, legs: string, hair: string, skin: string): Look => ({ body: "m-tee", paint: { LightBrown: top, LightBlue: legs, Red_Dark: legs, Hair: hair, Eyebrows: hair, Skin: skin, Skin_Darker: skin } });
const mHoodie = (top: string, legs: string, hair: string, skin: string): Look => ({ body: "m-hoodie", paint: { Purple: top, LightBlue: legs, Hair: hair, Eyebrows: hair, Skin: skin } });
const fTee = (top: string, legs: string, hair: string, skin: string): Look => ({ body: "f-tee", paint: { White: top, Orange: legs, Hair_Blond: hair, Hair_Brown: hair, Skin: skin } });
const fDress = (dress: string, hair: string, belt: string, skin: string): Look => ({ body: "f-dress", paint: { LimeGreen: dress, Red: hair, Gold: belt, Skin: skin } });

const CAST: Record<string, Look> = {
  commercial_director: fSuit("#1f2a44", "#3a2a22", "#d9a273"),
  commercial: mSuit("#5b5147", "#a5573a", "#c9c5bd", "#e3b48f"),
  marketing_manager: mSuit("#2f6f6a", "#f0b84a", "#1d1815", "#a86b45"),
  sales_manager: fSuit("#7a2f3c", "#191514", "#8b5a3c"),
  bizdev_manager: mSuit("#3f4f7d", "#d8dde8", "#6b4327", "#efc6a4"),
  quality_reviewer: fSuit("#4c4f55", "#b8b2a8", "#efc6a4"),
  strategy: mTee("#2d8b84", "#39465f", "#5a3a24", "#c98d62"),
  paid_media: fTee("#f0b84a", "#39465f", "#2a1d17", "#c98d62"),
  seo: mHoodie("#2d8b84", "#39465f", "#4a2d1c", "#efc6a4"),
  content_social: fDress("#e07a5f", "#7b2d26", "#e8c987", "#d9a273"),
  creative: fTee("#7d5ba6", "#2b2b33", "#c4562f", "#f2cdb0"),
  cro: mTee("#e9e4d8", "#6d5b45", "#171312", "#6f4630"),
  analytics: fTee("#b9d3d6", "#4d5b52", "#171312", "#6f4630"),
  b2b_sales: mTee("#a33f4f", "#2b2f3a", "#a8742f", "#efc6a4"),
  crm_automation: mHoodie("#8c3b4a", "#2b2f3a", "#171312", "#a86b45"),
  sales_planner: fDress("#34506e", "#1f2a38", "#d8b46a", "#a86b45"),
  sales_enablement: fTee("#c65a6a", "#2b2f3a", "#d7b26d", "#efc6a4"),
  partnerships: mHoodie("#4a63a8", "#c8b48c", "#4a2d1c", "#d9a273"),
};

const OTHERS: Look[] = [mTee("#6c7a89", "#2b2f3a", "#4a2d1c", "#d9a273"), fTee("#8aa29e", "#39465f", "#3a2a22", "#c98d62"), mHoodie("#58633f", "#39465f", "#171312", "#8b5a3c")];

// An agent added later keeps one look too, picked from its name.
export function lookOf(id: string): Look {
  return CAST[id] ?? OTHERS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % OTHERS.length];
}
