// Stored-source mojibake repair (2026-12-26 audit): Upsy catalog
// text arrives double-encoded ("â€”" for an em dash, "Â·" for a
// middot) and was stored verbatim in toolIndex/nestedCache, so
// every later read re-showed garbage. Repair at ingest (sanitize)
// and at output, never guess: only re-decode when markers exist
// and the result has strictly fewer of them.
const MARKERS = /â|Â|Ã/g;
export function fixMojibake(input: unknown): string {
  let text = String(input ?? "");
  for (let pass = 0; pass < 2; pass++) {
    const before = (text.match(MARKERS) ?? []).length;
    if (!before) break;
    try {
      // Double-encoding usually passed through Windows-1252, so
      // smart punctuation must map back to its cp1252 byte first.
      const CP1252: Record<number, number> = { 0x20ac:0x80,0x201a:0x81,0x0192:0x83,0x201e:0x84,0x2026:0x85,0x2020:0x86,0x2021:0x87,0x02c6:0x88,0x2030:0x89,0x0160:0x8a,0x2039:0x8b,0x0152:0x8c,0x017d:0x8e,0x2018:0x91,0x2019:0x92,0x201c:0x93,0x201d:0x94,0x2022:0x95,0x2013:0x96,0x2014:0x97,0x02dc:0x98,0x2122:0x99,0x0161:0x9a,0x203a:0x9b,0x0153:0x9c,0x017e:0x9e,0x0178:0x9f };
      const bytes = Uint8Array.from(text, (c) => CP1252[c.charCodeAt(0)] ?? (c.charCodeAt(0) & 0xff));
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if ((decoded.match(MARKERS) ?? []).length >= before) break;
      text = decoded;
    } catch { break; }
  }
  return text;
}
