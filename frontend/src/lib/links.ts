/** A run of free text: plain, or a web address written in it. */
export interface TextPart {
  text: string
  /** Where the address leads, for one that is: `www.` ones over HTTPS. */
  href?: string
}

/** What starts a web address in free text, up to the next space. */
const ADDRESS = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi

/** What usually ends a sentence rather than an address. */
const TRAILING = /[.,;:!?'"*_]+$/

/** Cuts off the end of an address that belongs to the sentence around it:
 * a full stop, a comma, or a closing bracket that opens nowhere inside it,
 * as in "(see https://example.com)". */
function trimAddress(address: string) {
  let end = address
  for (;;) {
    const before = end
    end = end.replace(TRAILING, '')
    for (const [open, close] of [['(', ')'], ['[', ']']]) {
      if (end.endsWith(close) && end.split(close).length > end.split(open).length) end = end.slice(0, -1)
    }
    if (end === before) return end
  }
}

/** Whether `text` has a web address in it. */
export function hasLinks(text: string) {
  return splitLinks(text).some((part) => part.href)
}

/** `text` cut into plain runs and the web addresses written in it, in
 * order: joined back together, the parts are `text` again. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = []
  let last = 0
  for (const match of text.matchAll(ADDRESS)) {
    const address = trimAddress(match[0])
    // "www." alone, or "http://" with nothing after it.
    if (!/[^/.:]\.[^/.:]/.test(address.replace(/^https?:\/\//i, ''))) continue
    if (match.index > last) parts.push({ text: text.slice(last, match.index) })
    parts.push({ text: address, href: /^www\./i.test(address) ? `https://${address}` : address })
    last = match.index + address.length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}
