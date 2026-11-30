/**
 * Tags as typed into the picker: split on whitespace, commas and colons (so
 * org's `:a:b:` reads as a and b), empties dropped, duplicates dropped
 * keeping the first.
 */
export function parseTags(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split(/[\s,:]+/)) {
    const tag = raw.trim()
    if (tag && !out.includes(tag)) out.push(tag)
  }
  return out
}
