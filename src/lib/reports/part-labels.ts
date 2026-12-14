// What a part of a post is called, which some channels name their own way: a TikTok's on-screen
// text is its hook, a YouTube caption its description.
export type PartLabels = { part: Record<string, string>; channelPart: Record<string, Record<string, string>> };

export const partLabel = (labels: PartLabels, channel: string | undefined, part: string): string =>
  (channel ? labels.channelPart[channel]?.[part] : undefined) ?? labels.part[part] ?? part;
