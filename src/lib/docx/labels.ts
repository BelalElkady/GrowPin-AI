import type en from "../../../messages/en.json";

// The document is written in the report's language, so its words come from that language's
// messages, whatever language the app is in.
export function blogDocumentLabels(m: typeof en) {
  return {
    ...m.share.docx,
    categories: { engagement: m.reports.posts.engagement, lead_generation: m.reports.posts.leadGeneration },
    part: m.reports.posts.part,
    channelPart: m.reports.posts.channelPart,
  };
}

export type BlogDocumentLabels = ReturnType<typeof blogDocumentLabels>;
