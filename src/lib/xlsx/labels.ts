import type en from "../../../messages/en.json";

// The spreadsheet is written in the report's language, so its words come from that language's
// messages, whatever language the app is in.
export function workbookLabels(m: typeof en) {
  return {
    ...m.share.xlsx,
    categories: { engagement: m.reports.posts.engagement, lead_generation: m.reports.posts.leadGeneration },
    mix: m.reports.posts.mix,
    month: m.reports.posts.month,
    total: m.reports.posts.total,
    part: m.reports.posts.part,
    channelPart: m.reports.posts.channelPart,
  };
}

export type WorkbookLabels = ReturnType<typeof workbookLabels>;
