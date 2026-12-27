/** Takes emails, phone numbers, links and long keys out of a message that may end up in a public log. */
export function scrub(s: string): string {
  return s
    .replace(/[\w.%+'-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]")
    .replace(/\b[a-z]{2,8}:\/\/[^\s"'|)]+/gi, "[link]")
    .replace(/\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/g, "[phone]")
    .replace(/\b[A-Za-z0-9_-]{28,}\b/g, "[key]");
}
