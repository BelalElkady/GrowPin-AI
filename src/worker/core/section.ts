// A titled block of a model's input, set off by blank lines.
export function section(title: string, body: string): string {
  return `\n\n${title}\n${body}`;
}
