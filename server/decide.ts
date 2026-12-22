// Starfall intent engine — Gemini Decision 2 reads intent from all tracking
// signals together and decides the interaction. Tracking only senses; the
// model decides. Local intent scorer is only a labelled fallback for $0 demo.
//
// Verified against official Google docs (2026-12-20):
// https://docs.cloud.google.com/gemini/platform/models/capabilities/decisions
// https://docs.cloud.google.com/gemini/platform/models/capabilities/decisions/developer-guide
// Request:  { model: "gemini-decision-2", input, questions: { key: { type, instructions, criteria } } }
// Response: { answers: { key: { type, noul|choice|score, probabilities?, confidence } }, usage }
// AI Studio REST route: POST https://generativelanguage.googleapis.com/v1beta/decisions
// with header x-goog-api-key (from Google's blog/guides; not live-verified in this
// build because no API key was available — failures fall back honestly).

// Inline deadline fetch: this module also runs as a Vercel Edge Function,
// which rejects .ts-extension imports from src/ (deploy ERROR 2026-12-21).
async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface IntentState {
  gazeTarget: string | null;
  gazePoint: { x: number; y: number };
  dwellMs: number;
  blink: "none" | "single" | "double" | "long";
  mouth: { open: number; smile: number; speaking: boolean };
  voice: { transcript: string; isFinal: boolean; msSinceSpeechEnd: number | null };
  screen: { openApp: string; scrollMode: boolean; recentActions: string[] };
  trigger: string; // what changed: gaze_settle | blink | mouth_gesture | voice_phrase | manual
}

export interface DecideRequest {
  state: IntentState;
  candidates: string[];
  /** Dispatcher lane: descriptions for dynamic candidate ids (tools etc). */
  candidateDescriptions?: Record<string, string>;
  /** Dispatcher lane: memory summary + schedule/event context. */
  contextText?: string;
}

export interface DecideResponse {
  action: string;
  confidence: number;
  probabilities: Record<string, number>;
  /** noul: probability the user intends to interact now (vs just looking/talking). */
  intentNow: number;
  /** noul: probability it is safe to proceed without confirmation. */
  safeToProceed: number;
  /** score 0..3: intent urgency/confidence rubric. */
  urgency: number;
  source: "gemini-decision-2" | "local-fallback";
  note: string;
  /** Why Decision 2 did not decide — "no-key" is the ONLY case that may
   *  ask the person for a key; "api" means a key exists but the call
   *  failed, and the person must hear that plainly instead. */
  failure?: { kind: "no-key" | "api"; status?: number; message: string };
}

export const ACTION_DESCRIPTIONS: Record<string, string> = {
  use_tool: "Use a paired MCP tool to do what the user asked",
  click: "Click / activate the element under the user's gaze",
  double_click: "Double-click the element under the user's gaze",
  right_click: "Open context actions for the element under the user's gaze",
  drag_start: "Start dragging / enter scroll-drag mode",
  drag_end: "End dragging / leave scroll-drag mode",
  scroll_down: "Scroll the reading pane down",
  scroll_up: "Scroll the reading pane up",
  open_notes: "Open the Notes app",
  open_browser: "Open the Browser app",
  open_music: "Open the Music app",
  open_files: "Open the Files app",
  open_settings: "Open the Settings app",
  dictate: "Type the spoken words into Notes as dictation",
  confirm: "Confirm the pending action",
  cancel: "Cancel / stop the current action or listening",
  do_nothing: "Wait — the user is just looking around or talking naturally, not commanding",
  save_memory: "Save this durable fact to the user's memory",
  use_memory: "Use a remembered fact to help right now",
  forget_memory: "Forget a remembered fact the user asked to remove",
  schedule_action: "Create or run a scheduled reminder/action the user wants",
  other: "None of the other actions match the user's intent",
};

export const DEFAULT_CANDIDATES = Object.keys(ACTION_DESCRIPTIONS);

/** Local intent scorer — same input/output shape as the model, clearly a fallback. */
function localIntent(req: DecideRequest): DecideResponse {
  const s = req.state;
  const t = s.voice.transcript.toLowerCase().trim();
  const scores: Record<string, number> = {};
  for (const c of req.candidates) scores[c] = 0.015;
  const bump = (id: string, v: number) => {
    if (id in scores) scores[id] += v;
  };

  // Intent vs noise: natural looking/talking should mostly do nothing.
  let intent = 0.12;
  if (s.dwellMs > 700 && s.gazeTarget) intent += 0.3;
  if (s.blink !== "none") intent += 0.35;
  if (s.mouth.open > 0.35) intent += 0.2;
  if (t && s.voice.isFinal) intent += 0.45;
  if (s.mouth.speaking && !t) intent -= 0.1; // talking to someone, not commanding
  intent = Math.min(0.97, Math.max(0.03, intent));

  if (/\bstop\b|\bcancel\b/.test(t)) bump("cancel", 0.9);
  if (/\bremember\b|\bmy name is\b|\bi prefer\b|\bcall me\b/.test(t)) bump("save_memory", 1.2);
  if (/\bforget\b/.test(t)) bump("forget_memory", 1.2);
  if (/what do you remember|do you remember/.test(t)) bump("use_memory", 1.2);
  if (/\b(remind me|schedule|every (day|morning|evening|weekday)|tomorrow at|at \d{1,2}(:\d{2})?\s*(am|pm))\b/.test(t)) bump("schedule_action", 1.1);
  if (t && s.voice.isFinal && t.split(" ").length >= 2) bump("use_tool", 0.85);
  if (/scroll down|go down/.test(t)) bump("scroll_down", 0.9);
  if (/scroll up|go up/.test(t)) bump("scroll_up", 0.9);
  if (/open notes|notes app/.test(t)) bump("open_notes", 0.85);
  if (/open browser|browser app/.test(t)) bump("open_browser", 0.85);
  if (/open music|music app/.test(t)) bump("open_music", 0.85);
  if (/open files|files app/.test(t)) bump("open_files", 0.85);
  if (/open settings|settings/.test(t)) bump("open_settings", 0.85);
  if (/^type\b|^write\b|^dictate\b/.test(t)) bump("dictate", 0.88);
  if (/\bclick\b|\bselect\b|\bopen this\b/.test(t)) bump("click", 0.85);
  if (/\byes\b|\bconfirm\b/.test(t)) bump("confirm", 0.8);
  if (s.blink === "double") bump("double_click", 0.8);
  else if (s.blink === "long") bump("right_click", 0.78);
  else if (s.blink === "single" && s.gazeTarget) bump("click", 0.72);
  if (s.mouth.open > 0.4 && s.trigger === "mouth_gesture") {
    bump(s.screen.scrollMode ? "drag_end" : "drag_start", 0.6);
  }
  if (s.dwellMs > 1100 && s.gazeTarget && s.blink === "none" && !t) bump("click", 0.45);
  bump("do_nothing", (1 - intent) * 0.95);
  // Dispatcher candidates (tool_*, internal_*): score by word overlap
  // between the person's words and the candidate description.
  if (req.candidateDescriptions) {
    const words = new Set(t.split(/[^a-z0-9]+/).filter((w) => w.length > 2));
    for (const [id, desc] of Object.entries(req.candidateDescriptions)) {
      if (!(id in scores)) continue;
      const hay = desc.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
      const hits = hay.filter((w) => words.has(w)).length;
      if (hits) bump(id, hits * 0.55);
    }
    if (/\b(yes|yeah|confirm|go ahead|do it)\b/.test(t)) bump("internal_confirm", 1.4);
    if (/\b(stop|cancel|never mind|forget it)\b/.test(t)) bump("internal_cancel", 1.4);
  }

  const total = Object.values(scores).reduce((a, b) => a + b, 0) || 1;
  const probabilities: Record<string, number> = {};
  let best = "do_nothing";
  for (const [k, v] of Object.entries(scores)) {
    probabilities[k] = v / total;
    if (probabilities[k] > (probabilities[best] ?? 0)) best = k;
  }
  const risky = ["cancel", "drag_start"].includes(best);
  return {
    action: best,
    confidence: probabilities[best] ?? 0,
    probabilities,
    intentNow: intent,
    safeToProceed: risky ? 0.55 : 0.93,
    urgency: Math.round(intent * 3 * 100) / 100,
    source: "local-fallback",
    note: "Local fallback — add your free Gemini key in the app for Decision 2. Same shape, weaker brain.",
  };
}

export async function decide(req: DecideRequest, apiKey: string | undefined): Promise<DecideResponse> {
  const candidates = [...new Set(req.candidates.length ? req.candidates : DEFAULT_CANDIDATES)].slice(0, 255);
  const clean: DecideRequest = { state: req.state, candidates, candidateDescriptions: req.candidateDescriptions, contextText: req.contextText };
  if (!apiKey) {
    const fallback = localIntent(clean);
    fallback.failure = { kind: "no-key", message: "No AI key saved on this device." };
    return fallback;
  }

  const criteria: Record<string, string> = {};
  for (const c of candidates) criteria[c] = req.candidateDescriptions?.[c] ?? ACTION_DESCRIPTIONS[c] ?? c.replaceAll("_", " ");
  const s = req.state;

  const body = {
    model: "gemini-decision-2",
    input:
      `A person who cannot use a mouse or keyboard is controlling a computer with eyes, mouth and voice. ` +
      `Read their intent from all signals together. Trigger for this decision cycle: ${s.trigger}. ` +
      `Gaze target: ${s.gazeTarget ?? "nothing specific"}, gaze point (${s.gazePoint.x.toFixed(2)}, ${s.gazePoint.y.toFixed(2)}), ` +
      `dwell on target ${s.dwellMs}ms. Blink pattern: ${s.blink}. ` +
      `Mouth openness ${s.mouth.open.toFixed(2)} (0 closed, 1 wide), smile ${s.mouth.smile.toFixed(2)}, mouth moving as if speaking: ${s.mouth.speaking}. ` +
      `Voice transcript: "${s.voice.transcript || "(none)"}" (final: ${s.voice.isFinal}` +
      `${s.voice.msSinceSpeechEnd != null ? `, ended ${s.voice.msSinceSpeechEnd}ms ago` : ""}). ` +
      `Screen: open app ${s.screen.openApp}, scroll/drag mode ${s.screen.scrollMode ? "on" : "off"}, ` +
      `recent actions: ${s.screen.recentActions.join(", ") || "none"}. ` +
      `Natural looking around or talking to another person is NOT a command. Only act on real intent.` +
      (req.contextText ? ` Context in memory-first order (saved memories, then chat thread, then task): ${req.contextText.slice(0, 6000)}` : ""),
    questions: {
      intended_action: {
        type: "choice",
        instructions:
          "Which single candidate action should the dispatcher execute now? Candidates include MCP tools and internal memory/schedule actions. Choose do_nothing or wait if no action is clearly intended, ask_confirm if intent is real but risky/unclear.",
        criteria,
      },
      intending_to_interact: {
        type: "noul",
        instructions:
          "Is the user intending to interact with the computer right now, rather than just looking around or talking naturally?",
        criteria: {
          true_description: "Signals together show a deliberate command intent",
          false_description: "Natural looking, blinking, smiling or conversation with no command intent",
        },
      },
      safe_to_proceed: {
        type: "noul",
        instructions:
          "Is it safe to perform the intended action immediately without asking the user to confirm first?",
        criteria: {
          true_description: "Action is reversible and intent is clear",
          false_description: "Action is risky or irreversible, or intent is unclear",
        },
      },
      intent_strength: {
        type: "score",
        instructions: "How strong and urgent is the user's interaction intent?",
        criteria: ["No intent, just looking or talking", "Weak or ambiguous intent", "Clear intent", "Strong, urgent intent"],
      },
    },
  };

  try {
    const res = await fetchWithTimeout("https://generativelanguage.googleapis.com/v1beta/decisions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
    }, 12_000);
    if (!res.ok) {
      // Surface Google's own error (status + message) for diagnosis —
      // a bare "brain hit a problem" hid the real cause on 2026-12-21.
      // Error bodies never contain the key.
      let detail = "";
      try {
        const body = (await res.json()) as { error?: { status?: string; message?: string } };
        detail = [body.error?.status, body.error?.message].filter(Boolean).join(": ").slice(0, 220);
      } catch { /* non-JSON error body */ }
      const err = new Error(
        `Decisions API HTTP ${res.status}${detail ? ` ${detail}` : ""}`,
      ) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    const data = (await res.json()) as {
      answers?: Record<
        string,
        {
          choice?: string;
          probabilities?: Record<string, number>;
          confidence?: number;
          noul?: number;
          score?: number;
        }
      >;
    };
    const choice = data.answers?.intended_action;
    // Lenient: if the top choice field is absent, take the highest
    // probability option instead of failing the whole decision.
    if (choice && !choice.choice && choice.probabilities) {
      choice.choice = Object.entries(choice.probabilities)
        .filter(([k]) => candidates.includes(k))
        .sort((a, b) => b[1] - a[1])[0]?.[0];
    }
    if (!choice?.choice || !candidates.includes(choice.choice)) {
      throw new Error("Unexpected Decisions response shape");
    }
    return {
      action: choice.choice,
      confidence: choice.confidence ?? choice.probabilities?.[choice.choice] ?? 0,
      probabilities: choice.probabilities ?? {},
      intentNow: data.answers?.intending_to_interact?.noul ?? 0.5,
      safeToProceed: data.answers?.safe_to_proceed?.noul ?? 0.5,
      urgency: data.answers?.intent_strength?.score ?? 0,
      source: "gemini-decision-2",
      note: "Gemini Decision 2 read intent from eye + mouth + voice + screen in one call ($0 output tokens).",
    };
  } catch (err) {
    const fallback = localIntent(clean);
    const message = err instanceof Error ? err.message : "unknown error";
    fallback.note = `Decision 2 call failed (${message}); local fallback used.`;
    fallback.failure = {
      kind: "api",
      status: (err as { status?: number })?.status,
      message,
    };
    return fallback;
  }
}
