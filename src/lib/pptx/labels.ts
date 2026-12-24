import type en from "../../../messages/en.json";

// The deck is written in the report's language, which need not be the language the app is in, so
// its words come straight from that language's messages.
export function deckLabels(m: typeof en) {
  return {
    summary: m.reports.narrative,
    headline: m.share.pptx.headline,
    moreFigures: m.reports.moreFigures,
    roadmap: m.reports.roadmap,
    activities: m.reports.activities,
    calendar: m.reports.calendar,
    limitations: m.reports.clientEvidence.title,
    gaps: m.reports.evidence.gaps,
    assumptions: m.reports.evidence.assumptions,
    risks: m.reports.evidence.risks,
    appendices: m.share.public.appendices,
    needs: m.reports.needs,
    weekOne: m.reports.weekOne,
    weekRange: m.reports.weekRange,
    origin: m.reports.clientOrigin,
    columns: m.share.pptx.columns,
    continued: m.share.pptx.continued,
    posts: m.reports.posts,
  };
}

export type DeckLabels = ReturnType<typeof deckLabels>;
