// Retrieval analyzer — English, Bangla script, and roman Bangla.
//
// Pure and dependency-free. The same analysis runs on records at index
// time and on the query at search time, so variants meet in the middle:
// exact tokens, light stems, roman-folded forms, and character trigrams
// are separate fields, fused later by reciprocal rank fusion. Exact form
// is always retained; folding only adds recall, never replaces evidence.

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";

/** Unicode-normalize, fold Bangla digits, strip zero-width marks in keys. */
export function normalizeText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\u200c\u200d\ufeff]/g, "")
    .replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)))
    .toLowerCase();
}

const STOP = new Set([
  "i", "me", "my", "mine", "you", "your", "yours", "the", "a", "an", "is", "are",
  "was", "were", "be", "been", "am", "do", "does", "did", "what", "where", "when",
  "who", "how", "why", "which", "that", "this", "it", "its", "in", "on", "at",
  "to", "of", "for", "and", "or", "but", "if", "then", "now", "please", "tell",
  "know", "about", "with", "from", "have", "has", "had", "will", "would", "can",
  "could", "should", "there", "here", "before", "after",
  "ami", "amar", "amake", "tumi", "tomar", "tomake", "ekhon", "je", "ta", "ti",
  "na", "holo", "ache", "thaki", "thake", "thako", "kori", "kore", "korbo",
  "bolo", "nam", "mone", "rakho", "rekho", "kothay", "kemon", "ki", "keno",
  "ar", "o", "age", "pore",
  "আমি", "আমার", "আমাকে", "তুমি", "তোমার", "এখন", "যে", "টা", "টি", "না",
  "হলো", "আছে", "থাকি", "থাকে", "থাকো", "করি", "করে", "নাম", "মনে", "রেখো",
  "কোথায়", "কেমন", "কি", "কী", "কেন", "আর", "ও", "এবং", "হয়", "ছিল",
  "দিয়ে", "জন্য", "আগে", "পরে",
]);

/** Cross-language aliases, applied as extra index/query terms only. */
export const ALIASES: Record<string, string[]> = {
  cha: ["tea"], tea: ["cha"], basha: ["home", "live"], bari: ["home", "live"],
  home: ["live", "lives"], lives: ["live", "home"], pochondo: ["prefer", "like"], bhalo: ["like", "valo"],
  valo: ["like", "bhalo"], amma: ["mother", "mom"], mom: ["mother", "amma"],
  mother: ["amma", "mom"], abba: ["father", "dad"], baba: ["father", "dad"],
  dad: ["father", "abba"], father: ["abba", "dad"], bon: ["sister"],
  bhai: ["brother"], khulna: ["খুলনা"], "খুলনা": ["khulna"],
  dhaka: ["ঢাকা"], "ঢাকা": ["dhaka"], allergy: ["allergic"],
  allergic: ["allergy"], chakri: ["job", "work"], job: ["work", "chakri"],
  work: ["job"], thaki: ["live", "lives"], live: ["thaki", "lives", "home"],
};

/**
 * Roman Bangla spelling fold. Each rule collapses a known variant class;
 * applied only in the roman field, so exact matching is never weakened.
 */
export function foldRoman(word: string): string {
  if (!/^[a-z]+$/.test(word)) return word;
  return word
    .replace(/bh/g, "v").replace(/ph/g, "f").replace(/sh/g, "s")
    .replace(/ch/g, "c").replace(/jh/g, "j").replace(/kh/g, "k")
    .replace(/gh/g, "g").replace(/th/g, "t").replace(/dh/g, "d")
    .replace(/ee/g, "i").replace(/oo/g, "u").replace(/aa/g, "a")
    .replace(/(.)\1+/g, "$1")
    .replace(/y$/, "i");
}

function stemEn(word: string): string {
  if (!/^[a-z]+$/.test(word) || word.length <= 4) return word;
  if (word.endsWith("ing") && word.length > 6) return word.slice(0, -3);
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.endsWith("ed") && word.length > 5) return word.slice(0, -2);
  if (word.endsWith("es") && word.length > 5) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/** Light Bangla suffix strip for the auxiliary stem field only. */
function stemBn(word: string): string {
  if (!/[\u0980-\u09ff]/.test(word)) return word;
  return word
    .replace(/\u09df$|\u09af\u09bc$/, "") // locative -y
    .replace(/(গুলো|গুলি|দের|কে|তে|থেকে|দিয়ে|জন্য)$/u, "");
}

export interface Analyzed {
  /** Content tokens, exact form. */
  exact: string[];
  /** Light stems (English + Bangla auxiliary). */
  stem: string[];
  /** Roman-folded forms plus alias expansions. */
  roman: string[];
  /** Character trigrams of exact tokens (typo tolerance). */
  trigram: string[];
  /** Dates, numbers, and capitalized entities from the raw text. */
  exactEntity: string[];
}

const trigrams = (word: string): string[] => {
  const padded = `  ${word} `;
  const out: string[] = [];
  for (let i = 0; i + 3 <= padded.length; i++) out.push(padded.slice(i, i + 3));
  return out;
};

export function analyze(text: string): Analyzed {
  const entities = new Set<string>();
  for (const m of text.matchAll(/\b\d{4}-\d{2}-\d{2}\b|\b\d[\d,./-]*\d\b|\b\d+\b/g)) {
    entities.add(normalizeText(m[0]));
  }
  for (const m of text.matchAll(/(?<![.!?]\s|^)\b[A-Z][a-z]{2,}\b/g)) {
    entities.add(m[0].toLowerCase());
  }
  const raw = normalizeText(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  const exact: string[] = [];
  for (const w of raw) {
    if (STOP.has(w)) continue;
    if (w.length < 2 && !/^\d+$/.test(w)) continue;
    exact.push(w);
  }
  const stem = exact.map((w) => stemBn(stemEn(w)));
  const roman = new Set<string>();
  for (const w of exact) {
    roman.add(foldRoman(w));
    for (const a of ALIASES[w] ?? []) roman.add(foldRoman(a));
  }
  const trigram: string[] = [];
  for (const w of exact) if (w.length >= 4) trigram.push(...trigrams(w));
  return { exact, stem, roman: [...roman], trigram, exactEntity: [...entities] };
}
