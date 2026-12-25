// Canonical secret-value detection, shared server + client.
// Values only, never plain words: "token ranking bug" and "the token
// is used for ranking" are normal chats; "api key: abc...", "OTP
// 482910", key prefixes and bearer tokens are secrets. Broad word
// matching tombstoned real chats/memories (2026-12-26 e2e).
export const SECRET_RE =
  /\b(api[_ -]?key|password|passwd|secret|token|otp|one[- ]time code|verification code|pin code|private key|seed phrase|recovery code)\b(?:\s*[:=]\s*\S{6,}|\s+(?:is\s+)?(?=\S*\d)\S{6,})|\b(sk-|AIza|ghp_|github_pat_|xox[bap]-|AKIA)[A-Za-z0-9_-]{8,}|\bbearer\s+[A-Za-z0-9._-]{12,}/i;

export function looksSecret(text: string): boolean {
  return SECRET_RE.test(text) || /\b(?:\d[ -]?){13,19}\b/.test(text);
}
