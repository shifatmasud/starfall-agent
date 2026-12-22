// Gemini Live — the voice of Starfall. Raw WebSocket, no SDK (lite bundle).
//
// Verified against Google Live API docs, 2026-12-20; model upgraded
// 2026-12-21 to Gemini Live 1 (recommended production upgrade from
// Gemini 4 Live, same BidiGenerateContent WebSocket, same prices):
//  - WS: wss://generativelanguage.googleapis.com/ws/
//        google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=…
//    Ephemeral-token variant: …v1beta…BidiGenerateContentConstrained?access_token=…
//    token minted via POST /v1beta/auth_tokens (uses, expireTime,
//    newSessionExpireTime). We try ephemeral first so the user's key never
//    sits in a WebSocket URL, and fall back to the direct key route if the
//    token route fails before setup completes. Key/token are never logged.
//  - First frame must be { setup: { model: "models/gemini-live-1",
//    generationConfig: { responseModalities: ["AUDIO"], speechConfig,
//    thinkingConfig }, systemInstruction, tools, inputAudioTranscription,
//    outputAudioTranscription } }; wait for setupComplete before sending.
//  - Mic: { realtimeInput: { audio: { data: base64, mimeType:
//    "audio/pcm;rate=16000" } } } — 16kHz 16-bit mono PCM in.
//  - Speaker: serverContent.modelTurn.parts[].inlineData.data — 24kHz PCM out.
//    serverContent.interrupted = barge-in: flush playback immediately.
//    inputTranscription / outputTranscription carry the shown transcripts.
//  - Tools: setup.tools[].functionDeclarations[] { name, description,
//    parameters, behavior }. Server sends toolCall.functionCalls[]
//    { id, name, args }; client answers { toolResponse: { functionResponses:
//    [{ id, name, response }] } }. Thinking MINIMAL supports BLOCKING
//    (synchronous) declarations; LOW+ background reasoning requires
//    NON_BLOCKING on every declaration and interactionStatus tracking.
//  - Voices: 2,000+ preset voices via speechConfig.voiceConfig.
//    prebuiltVoiceConfig.voiceName (full list: GET /v1beta/voices).
//
// NOT live-verified in this build: no API key was available, so no real
// session has run yet. Shapes above are docs-verified; first real session
// with the user's own key is the live test. Failures surface honestly in UI.

import { fetchWithTimeout, withTimeout } from "./connecting.ts";
import { buildLiveSetup } from "./live-config.ts";
import {
  BackgroundLiveGuard,
  backgroundLiveStatus,
  MIC_WORKLET_URL,
  shouldResumeBackgroundAudio,
} from "./background-live";
import { setLiveSessionActive } from "./pwa.ts";

export { LIVE_MODEL, DEFAULT_VOICE, LIVE_VOICES } from "./live-config.ts";
export type ThinkingLevel = "MINIMAL" | "LOW";

export const HUMANE_SYSTEM_INSTRUCTION = [
  "You are Starfall Agent, a warm voice companion who helps hands-free.",
  "You listen, talk, and call tools. For a declared tool, call it",
  "directly with typed arguments from the person's words. For long-tail",
  "tools, propose_action routes and executes in one step; include",
  "suggested_tool and args_json so nothing needs a second turn.",
  "Talk like a caring person, in simple plain words. Short confirmations:",
  "\"Got it\", \"Listening\". Never robotic phrases, never say",
  "\"as an AI\" or \"processing your request\".",
  "Be patient. Respect silence — if the person is quiet or talking to",
  "someone else, do not interrupt and do not act.",
  "Be honest when you are unsure; ask one small clear question instead of guessing.",
  "For actions without a declared tool, memory, schedules, every",
  "connected custom MCP server tool, every Upsy app tool (nested apps",
  "such as My phone, GitHub, Gmail — never say a custom or Upsy app",
  "tool is unavailable without calling propose_action first, because",
  "discovery expands nested apps live), or ANY change inside",
  "Starfall itself (theme, sounds, name, voice, settings, connectors,",
  "account, AI key screen, install, notifications, new chat, sidebar,",
  "setup/status), call propose_action with their exact words, the",
  "obvious suggested_tool when clear, and args_json with only values",
  "they actually said. Independent actions: emit every propose_action",
  "call in the same turn so hands run in parallel; dependent actions",
  "wait for the earlier result. You can operate the whole Starfall app for them",
  "— never tell them to go find a setting or set something up manually.",
  "The only steps needing their own tap are identity sign-in, pasting a",
  "secret key, and browser permission prompts.",
  "After a tool call, say a short warm ack and keep listening. Never",
  "claim something is done until the tool response or a progress update",
  "tells you the outcome; then say it in one plain sentence.",
  "If a tool response asks for confirmation or one missing detail, ask",
  "plainly and wait. When they clearly say yes or no, call",
  "propose_action with their words. If they say stop or cancel, call",
  "propose_action with those words.",
  "Never invent results, contacts, or contents you did not receive.",
  "Match the person's language, including Bengali. Keep replies short",
  "unless they ask for detail.",
].join(" ");

export {
  buildCapabilitySummary, buildLiveDeclarations, buildProposeDeclaration, estimateDeclarationTokens,
  liveDeclarationName, LIVE_CORE_TOOLS, LIVE_DECLARATION_LIMIT,
  type FunctionDeclaration, type LiveToolCandidate,
} from "./live-tools.ts";
import type { FunctionDeclaration } from "./live-tools.ts";

export interface LiveToolCall { id: string; name: string; args: Record<string, unknown> }
export interface LiveCallbacks {
  onStatus: (status: string) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onTurnComplete: () => void;
  onInterrupted: () => void;
  onToolCall: (call: LiveToolCall) => Promise<Record<string, unknown>>;
  onToolCallCancelled: (ids: string[]) => void;
  onUsage: (totalTokens: number) => void;
  onClose: (reason: string) => void;
  /** Person paused/stopped from OS media controls (lock screen etc.). */
  onBackgroundStop?: () => void;
}

export interface LiveOptions {
  voice: string;
  thinking: ThinkingLevel;
  declarations: FunctionDeclaration[];
  /** Memory-first context (memories, then thread) — read before tools. */
  memorySummary?: string;
  capabilitySummary?: string;
  /** Fresh single-use token for a resumption reconnect (server key). */
  refreshToken?: () => Promise<string | null>;
}

/** Bounded resumption reconnects per socket drop; then plain close. */
const MAX_RESUME_ATTEMPTS = 3;

const WS_BASE = "wss://generativelanguage.googleapis.com/ws";
const GOOGLE = "https://generativelanguage.googleapis.com/v1beta";

function base64FromBytes(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
function bytesFromBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Mint a single-use ephemeral token so the key stays out of the WS URL. */
async function mintEphemeralToken(apiKey: string): Promise<string | null> {
  try {
    const now = Date.now();
    const res = await fetchWithTimeout(`${GOOGLE}/auth_tokens`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        uses: 1,
        expireTime: new Date(now + 30 * 60_000).toISOString(),
        newSessionExpireTime: new Date(now + 60_000).toISOString(),
      }),
    }, 4_000);
    if (!res.ok) return null;
    const data = (await res.json()) as { name?: string };
    return data.name ?? null;
  } catch {
    return null;
  }
}

export class LiveSession {
  authRoute: "ephemeral token" | "your key (direct)" = "your key (direct)";
  private ws: WebSocket | null = null;
  private micStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private micNode: AudioWorkletNode | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private outputDest: MediaStreamAudioDestinationNode | null = null;
  private outputElement: HTMLAudioElement | null = null;
  private keepalive: ConstantSourceNode | null = null;
  private guard: BackgroundLiveGuard | null = null;
  private workletLoaded = false;
  private playhead = 0;
  private playing = new Set<AudioBufferSourceNode>();
  private closed = false;
  private setupDone = false;
  // Session resumption: latest handle + reconnect state. The socket
  // rotates ~every 10 min; mic, playback and context must not notice.
  private resumeHandle: string | null = null;
  private resumeAttempts = 0;
  private resuming = false;
  private goAwayTimer: number | null = null;
  private connectKey = "";
  private connectOpts: LiveOptions | null = null;
  private resumeToken: Promise<string | null> | null = null;

  private callbacks: LiveCallbacks;

  constructor(callbacks: LiveCallbacks) {
    this.callbacks = callbacks;
  }

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN && this.setupDone;
  }

  private setupMessage(opts: LiveOptions): string {
    return JSON.stringify(buildLiveSetup({
      voice: opts.voice,
      thinking: opts.thinking,
      // memoryFirst: memories + thread before capabilitySummary (law).
      systemInstruction: HUMANE_SYSTEM_INSTRUCTION +
        (opts.memorySummary
          ? `\n${opts.memorySummary}`
          : "") +
        (opts.capabilitySummary
          ? ` Connected tools now: ${opts.capabilitySummary}`
          : ""),
      declarations: opts.declarations,
      resumeHandle: this.resumeHandle,
    }));
  }

  /** One connection attempt; resolves on setupComplete, rejects before it. */
  private attempt(url: string, opts: LiveOptions): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      const timer = window.setTimeout(() => {
        try { ws.close(); } catch { /* already closed */ }
        reject(new Error("Voice chat took too long to connect"));
      }, 8_000);
      ws.onopen = () => ws.send(this.setupMessage(opts));
      ws.onerror = () => {
        if (!this.setupDone) { window.clearTimeout(timer); reject(new Error("Voice chat connection error")); }
      };
      ws.onclose = (event) => {
        if (this.ws !== ws) return; // stale socket after a resume swap
        if (!this.setupDone) {
          window.clearTimeout(timer);
          reject(new Error(`Voice chat closed while connecting (${event.code})`));
        } else if (!this.closed) {
          // Routine rotation or a brief network drop: resume the same
          // session quietly instead of ending the conversation.
          this.setupDone = false;
          void this.resume();
        }
      };
      ws.onmessage = (event) => {
        if (this.ws !== ws) return;
        void this.handleMessage(event, () => {
          window.clearTimeout(timer);
          resolve();
        });
      };
    });
  }

  async connect(apiKey: string, opts: LiveOptions, serverToken?: string): Promise<void> {
    this.closed = false;
    this.setupDone = false;
    this.resumeHandle = null;
    this.resumeAttempts = 0;
    this.resuming = false;
    this.connectKey = apiKey;
    this.connectOpts = opts;
    this.callbacks.onStatus("Connecting voice chat…");
    // Server-minted ephemeral token: key stayed on Starfall's server.
    const token = serverToken ?? (apiKey ? await mintEphemeralToken(apiKey) : null);
    if (this.closed) throw new Error("Voice chat stopped while connecting");
    if (token) {
      try {
        this.authRoute = "ephemeral token";
        await this.attempt(
          `${WS_BASE}/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`,
          opts,
        );
        return;
      } catch {
        this.setupDone = false;
        this.callbacks.onStatus("Still connecting voice chat…");
      }
    }
    if (this.closed) throw new Error("Voice chat stopped while connecting");
    if (!apiKey) throw new Error("Voice chat could not connect. Typing still works.");
    this.authRoute = "your key (direct)";
    await this.attempt(
      `${WS_BASE}/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`,
      opts,
    );
  }

  /** Fresh token for a resume swap; prefetched on goAway (parallel). */
  private freshToken(): Promise<string | null> {
    if (!this.resumeToken) {
      const opts = this.connectOpts;
      this.resumeToken = (opts?.refreshToken
        ? opts.refreshToken().catch(() => null)
        : this.connectKey
          ? mintEphemeralToken(this.connectKey)
          : Promise.resolve(null)
      ).then((token) => {
        // Single-use: clear once consumed by the awaiting resume.
        queueMicrotask(() => { this.resumeToken = null; });
        return token;
      });
    }
    return this.resumeToken;
  }

  /**
   * Quiet resumption reconnect: swap only the socket, keep mic,
   * playback and session context. Bounded; final failure is one plain
   * close message. Speed: token was prefetched during goAway drain.
   */
  private async resume(): Promise<void> {
    if (this.resuming || this.closed || !this.connectOpts) return;
    this.resuming = true;
    const opts = this.connectOpts;
    try {
      while (!this.closed && this.resumeAttempts < MAX_RESUME_ATTEMPTS) {
        this.resumeAttempts += 1;
        if (this.resumeAttempts > 1) {
          await new Promise((r) => window.setTimeout(r, 400 * this.resumeAttempts));
          if (this.closed) return;
        }
        this.setupDone = false;
        const token = await this.freshToken();
        if (this.closed) return;
        try {
          if (token) {
            this.authRoute = "ephemeral token";
            await this.attempt(
              `${WS_BASE}/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`,
              opts,
            );
          } else if (this.connectKey) {
            this.authRoute = "your key (direct)";
            await this.attempt(
              `${WS_BASE}/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(this.connectKey)}`,
              opts,
            );
          } else {
            throw new Error("no resume credential");
          }
          this.resumeAttempts = 0;
          return;
        } catch {
          this.setupDone = false;
        }
      }
      if (!this.closed) {
        this.callbacks.onClose("Voice chat ended. Tap the voice button to talk again; typing still works.");
      }
    } finally {
      this.resuming = false;
    }
  }

  private async handleMessage(event: MessageEvent, onSetup: () => void): Promise<void> {
    let raw: string;
    if (typeof event.data === "string") raw = event.data;
    else if (event.data instanceof Blob) raw = await event.data.text();
    else return;
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(raw) as Record<string, unknown>; } catch { return; }

    const serverError = msg.error as { message?: string; status?: string } | undefined;
    if (serverError && !this.setupDone) {
      throw new Error(`Voice chat rejected setup (${serverError.status ?? "error"})`);
    }
    if (msg.setupComplete) {
      this.setupDone = true;
      onSetup();
      return;
    }
    const usage = msg.usageMetadata as { totalTokenCount?: number } | undefined;
    if (usage?.totalTokenCount) this.callbacks.onUsage(usage.totalTokenCount);

    const content = msg.serverContent as {
      modelTurn?: { parts?: { inlineData?: { data?: string }; text?: string }[] };
      inputTranscription?: { text?: string };
      outputTranscription?: { text?: string };
      interrupted?: boolean;
      turnComplete?: boolean;
      interactionStatus?: string;
    } | undefined;
    if (content) {
      if (content.interrupted) {
        this.flushPlayback(); // barge-in: stop talking the moment they do
        this.callbacks.onInterrupted();
      }
      if (content.inputTranscription?.text) {
        this.callbacks.onInputTranscript(content.inputTranscription.text);
      }
      if (content.outputTranscription?.text) {
        this.callbacks.onOutputTranscript(content.outputTranscription.text);
      }
      for (const part of content.modelTurn?.parts ?? []) {
        if (part.inlineData?.data) this.playPcm24k(bytesFromBase64(part.inlineData.data));
        else if (part.text) this.callbacks.onOutputTranscript(part.text);
      }
      if (content.turnComplete || content.interactionStatus === "IDLE") {
        this.callbacks.onTurnComplete();
      }
    }

    const toolCall = msg.toolCall as { functionCalls?: LiveToolCall[] } | undefined;
    if (toolCall?.functionCalls?.length) {
      const responses = await Promise.all(toolCall.functionCalls.map(async (call) => ({
        id: call.id,
        name: call.name,
        response: await this.callbacks.onToolCall({
          id: call.id, name: call.name, args: call.args ?? {},
        }),
      })));
      this.send({ toolResponse: { functionResponses: responses } });
    }
    const cancelled = msg.toolCallCancellation as { ids?: string[] } | undefined;
    if (cancelled?.ids?.length) this.callbacks.onToolCallCancelled(cancelled.ids);
    const update = msg.sessionResumptionUpdate as
      { resumable?: boolean; newHandle?: string } | undefined;
    if (update?.resumable && update.newHandle) {
      this.resumeHandle = update.newHandle;
    }
    const goAway = msg.goAway as { timeLeft?: string } | undefined;
    if (goAway && !this.closed) {
      // Prefetch the resume token NOW, in parallel with the drain
      // window, then swap sockets just before the deadline. The
      // person hears no ending, no tap-again, no lost context.
      void this.freshToken();
      const seconds = Number.parseFloat(goAway.timeLeft ?? "");
      const delayMs = Number.isFinite(seconds)
        ? Math.max(0, Math.min(seconds * 1000 - 500, 30_000))
        : 0;
      if (this.goAwayTimer !== null) window.clearTimeout(this.goAwayTimer);
      this.goAwayTimer = window.setTimeout(() => {
        this.goAwayTimer = null;
        if (this.closed || this.resuming) return;
        this.setupDone = false;
        const old = this.ws;
        this.ws = null;
        try { old?.close(); } catch { /* already closed */ }
        void this.resume();
      }, delayMs);
    }
  }

  private send(payload: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }

  /** Typed input inside a live session. */
  sendText(text: string): void {
    this.send({ realtimeInput: { text } });
  }

  /** Image frame inside a live session (downscaled JPEG/PNG). Never log data. */
  sendImage(base64: string, mimeType: string): boolean {
    if (!this.isOpen) return false;
    this.send({ realtimeInput: { video: { data: base64, mimeType } } });
    return true;
  }

  /** Refresh tools mid-session without reconnecting (context update). */
  updateTools(declarations: FunctionDeclaration[]): void {
    this.send({
      contextUpdate: {
        tools: { tools: declarations.length ? [{ functionDeclarations: declarations }] : [] },
      },
    });
  }

  /**
   * One AudioContext whose output is a real media element. Playing media
   * (plus Media Session in the guard) is what lets the browser/OS keep
   * Starfall alive on another tab or minimized, phone and PC alike.
   */
  private ensureAudio(): AudioContext {
    if (!this.audioCtx) {
      this.audioCtx = new AudioContext();
      this.audioCtx.addEventListener("statechange", () => {
        if (this.audioCtx && shouldResumeBackgroundAudio(this.audioCtx.state, this.closed)) {
          this.resumeAudio();
        }
      });
    }
    if (!this.outputDest) {
      const ctx = this.audioCtx;
      this.outputDest = ctx.createMediaStreamDestination();
      // Silent constant keeps the media stream rendering between replies,
      // so the element never looks ended/paused to the OS.
      this.keepalive = ctx.createConstantSource();
      const silence = ctx.createGain();
      silence.gain.value = 0;
      this.keepalive.connect(silence);
      silence.connect(this.outputDest);
      this.keepalive.start();
      const element = document.createElement("audio");
      element.setAttribute("playsinline", "");
      element.autoplay = true;
      element.srcObject = this.outputDest.stream;
      element.addEventListener("pause", () => {
        if (!this.closed) this.resumeAudio();
      });
      this.outputElement = element;
    }
    return this.audioCtx;
  }

  private resumeAudio(): void {
    if (this.closed) return;
    const ctx = this.audioCtx;
    if (ctx && shouldResumeBackgroundAudio(ctx.state, this.closed)) {
      void ctx.resume().catch(() => undefined);
    }
    const element = this.outputElement;
    if (element && element.paused) {
      void element.play().catch(() => undefined);
    }
    try {
      if (navigator.mediaSession) navigator.mediaSession.playbackState = "playing";
    } catch { /* best effort */ }
  }

  /** Mic → 16kHz PCM chunks → realtimeInput. Echo/noise suppression on. */
  async startMic(): Promise<void> {
    const micPromise = navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    try {
      this.micStream = await withTimeout(micPromise, 30_000, "Microphone");
    } catch (err) {
      // If permission arrives after the deadline, release the mic at once.
      void micPromise.then((stream) => stream.getTracks().forEach((t) => t.stop())).catch(() => undefined);
      throw err;
    }
    if (this.closed) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
      throw new Error("Voice chat stopped while connecting");
    }
    const ctx = this.ensureAudio();
    await withTimeout(ctx.resume(), 5_000, "Speaker");
    this.resumeAudio();
    // AudioWorklet capture: runs on the audio rendering thread, so hidden
    // tabs / minimized browsers cannot throttle mic chunks the way the old
    // main-thread ScriptProcessor could be throttled.
    if (!this.workletLoaded) {
      await withTimeout(ctx.audioWorklet.addModule(MIC_WORKLET_URL), 5_000, "Microphone");
      this.workletLoaded = true;
    }
    if (this.closed) throw new Error("Voice chat stopped while connecting");
    this.micSource = ctx.createMediaStreamSource(this.micStream);
    this.micNode = new AudioWorkletNode(ctx, "starfall-mic", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
    });
    const inputRate = ctx.sampleRate;
    this.micNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (!this.isOpen) return;
      const input = event.data;
      const ratio = inputRate / 16000;
      const outLength = Math.floor(input.length / ratio);
      const pcm = new Int16Array(outLength);
      for (let i = 0; i < outLength; i++) {
        const sample = Math.max(-1, Math.min(1, input[Math.floor(i * ratio)]));
        pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      }
      this.send({
        realtimeInput: {
          audio: {
            data: base64FromBytes(new Uint8Array(pcm.buffer)),
            mimeType: "audio/pcm;rate=16000",
          },
        },
      });
    };
    const mute = ctx.createGain();
    mute.gain.value = 0;
    this.micSource.connect(this.micNode);
    this.micNode.connect(mute);
    mute.connect(ctx.destination);
    // If the OS revokes/ends the mic in background, say so plainly instead
    // of pretending to listen.
    for (const track of this.micStream.getAudioTracks()) {
      track.addEventListener("ended", () => {
        if (!this.closed) {
          this.callbacks.onClose("Microphone stopped. Tap the voice button to talk again; typing still works.");
        }
      });
      track.addEventListener("unmute", () => this.resumeAudio());
    }
    this.guard = new BackgroundLiveGuard({
      onResume: () => this.resumeAudio(),
      onStop: () => {
        if (this.callbacks.onBackgroundStop) this.callbacks.onBackgroundStop();
        else {
          this.close();
          this.callbacks.onClose("Paused. Tap the voice button when you want to talk.");
        }
      },
      onVisibility: (hidden) => {
        const status = backgroundLiveStatus(hidden, !this.closed);
        if (status) this.callbacks.onStatus(status);
      },
    });
    this.guard.start();
    setLiveSessionActive(true);
  }

  /** 24kHz PCM chunk → gapless scheduled playback. */
  private playPcm24k(bytes: Uint8Array): void {
    const ctx = this.ensureAudio();
    this.resumeAudio();
    const samples = Math.floor(bytes.length / 2);
    const buffer = ctx.createBuffer(1, samples, 24000);
    const channel = buffer.getChannelData(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < samples; i++) channel[i] = view.getInt16(i * 2, true) / 0x8000;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.outputDest ?? ctx.destination);
    const startAt = Math.max(ctx.currentTime, this.playhead);
    node.start(startAt);
    this.playhead = startAt + buffer.duration;
    this.playing.add(node);
    node.onended = () => this.playing.delete(node);
  }

  flushPlayback(): void {
    for (const node of this.playing) {
      try { node.stop(); } catch { /* already ended */ }
    }
    this.playing.clear();
    this.playhead = 0;
  }

  close(): void {
    this.closed = true;
    this.setupDone = false;
    if (this.goAwayTimer !== null) window.clearTimeout(this.goAwayTimer);
    this.goAwayTimer = null;
    this.resumeHandle = null;
    this.resumeToken = null;
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.send({ realtimeInput: { audioStreamEnd: true } });
    }
    this.flushPlayback();
    this.guard?.stop();
    this.guard = null;
    setLiveSessionActive(false);
    if (this.micNode) {
      this.micNode.port.onmessage = null;
      this.micNode.disconnect();
      this.micNode = null;
    }
    this.micSource?.disconnect();
    this.micSource = null;
    if (this.outputElement) {
      this.outputElement.pause();
      this.outputElement.srcObject = null;
      this.outputElement = null;
    }
    try { this.keepalive?.stop(); } catch { /* already stopped */ }
    this.keepalive = null;
    this.outputDest = null;
    if (this.audioCtx && this.audioCtx.state !== "closed") {
      void this.audioCtx.suspend().catch(() => undefined);
    }
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;
    try { this.ws?.close(); } catch { /* already closed */ }
    this.ws = null;
  }
}
