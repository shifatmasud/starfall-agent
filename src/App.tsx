import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "framer-motion";
import { gentleSpring, appearTransition, departTransition } from "./motion";
import { ArrowUp } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { Brain } from "@phosphor-icons/react/dist/csr/Brain";
import { CaretDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { Check } from "@phosphor-icons/react/dist/csr/Check";
import { Clock } from "@phosphor-icons/react/dist/csr/Clock";
import { Desktop } from "@phosphor-icons/react/dist/csr/Desktop";
import { DownloadSimple } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { File as FileIcon } from "@phosphor-icons/react/dist/csr/File";
import { FileAudio } from "@phosphor-icons/react/dist/csr/FileAudio";
import { FilePdf } from "@phosphor-icons/react/dist/csr/FilePdf";
import { FileText } from "@phosphor-icons/react/dist/csr/FileText";
import { FileVideo } from "@phosphor-icons/react/dist/csr/FileVideo";
import { Key } from "@phosphor-icons/react/dist/csr/Key";
import { MagnifyingGlass } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { Microphone } from "@phosphor-icons/react/dist/csr/Microphone";
import { Pause } from "@phosphor-icons/react/dist/csr/Pause";
import { PencilSimple } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { Play } from "@phosphor-icons/react/dist/csr/Play";
import { Plug } from "@phosphor-icons/react/dist/csr/Plug";
import { Plus } from "@phosphor-icons/react/dist/csr/Plus";
import { SidebarSimple } from "@phosphor-icons/react/dist/csr/SidebarSimple";
import { SignOut } from "@phosphor-icons/react/dist/csr/SignOut";
import { Stop } from "@phosphor-icons/react/dist/csr/Stop";
import { Trash } from "@phosphor-icons/react/dist/csr/Trash";
import { UserCircle } from "@phosphor-icons/react/dist/csr/UserCircle";
import { X } from "@phosphor-icons/react/dist/csr/X";
import upsyIcon from "./assets/connectors/upsy.png";
import instaboxIcon from "./assets/connectors/instabox.svg";
import droidpodIcon from "./assets/connectors/droidpod-dark.png";
import winpodIcon from "./assets/connectors/winpod-dark.png";
import browserpodIcon from "./assets/connectors/browserpod-dark.png";
// Official app icons for the Connectors list (reuse, never redrawn):
// Upsy/InstaBox from their sites, pods from their own repos. Pods use
// their official dark variant in BOTH themes (Shifat 2026-12-25:
// "Keep darkmode icons for lightmode too").
const CONNECTOR_ICONS: Record<string, string> = {
  upsy: upsyIcon, instabox: instaboxIcon,
  droidpod: droidpodIcon, winpod: winpodIcon, browserpod: browserpodIcon,
};
function ConnectorAppIcon({ catalogId }: { catalogId?: string }) {
  const icon = catalogId ? CONNECTOR_ICONS[catalogId] : undefined;
  return (
    <span className="settings-row-icon connector-app-icon" aria-hidden="true">
      {icon ? <img src={icon} alt="" /> : <Plug size={20} weight="bold" />}
    </span>
  );
}
// Starfall lite — humane voice agent.
// Gemini Live 1 listens, talks, and calls declared tools directly.
// Long-tail propose_action intents go to the deterministic local router
// over discovered top-level/nested/custom tools; the executor then calls
// MCP functions (pods/memory/scheduling) and
// progress events stream back for Live to speak. No pod code here. Eye/mouth tracking is deferred — voice alone
// is sufficient. Without a key: clearly labelled demo (typed + browser
// voice fallback + local tool matching).
import { loadGeminiKey, hasGeminiKey, saveGeminiKey, removeGeminiKey, maskKey, saveSecret, loadSecret, removeSecret } from "./byok";
import {
  startOAuth, discoverOAuth, completeOAuthIfReturning,
  refreshOAuthToken, clearOAuthTokens,
} from "./mcp-oauth";
import { savePendingIntent, takePendingIntent } from "./connect-resume";
import { fetchWithTimeout, withTimeout } from "./connecting";
import { argBool, argString, parseAppCommand, sectionFrom, themeFrom, urlFrom } from "./app-tools";
import {
  decide as decideDirect, testGeminiKey, matchToolLocally,
  SERVER_KEY, serverKeyStatus, saveServerKey, removeServerKey, fetchLiveToken,
  textReply,
} from "./gemini";
import {
  textSendRoute,
} from "./voice-ready";
import {
  LiveSession, buildLiveDeclarations, LIVE_VOICES,
  type ThinkingLevel, type LiveToolCall,
} from "./live";
import { DEFAULT_VOICE, resolveVoiceDefault } from "./live-config";
import { Dispatcher, type DispatchCandidate, type DispatchIntent } from "./dispatcher";
import { candidatesFromServers, dedupeCandidates } from "./tool-candidates";
import { buildCapabilitySummary } from "./live-tools";
import { plainToolError } from "./tool-args";
import { buildCloudToolIndex } from "./tool-index";
import {
  loadMemory, addMemory, updateMemory, deleteMemory, forgetEverything, replaceMemoryState,
  saveMemorySettings, saveSchedules, visibleRecords, recallMemories, memorySummary,
  exportMemory, extractDurableFact, isForgetRequest,
  findMemoryTools, memoryToolArgs, parseSyncedMemory,
  loadSyncSecret,
  syncCloudMemory, automationIdentity, syncAccountMemory,
  deleteAccountData, saveCloudOffAfterAccountDelete, MEMORY_KINDS, deviceId,
  type MemoryState, type MemoryKind, type ScheduleRecord, type SyncedConnector,
} from "./memory";
import { looksSecret } from "../api/_secret.ts";
import {
  optimizeMemoryDeterministic, classifyAmbiguousMemories,
} from "./memory-optimizer";
import {
  parseScheduleWords, makeSchedule, makeEventSchedule, computeNextRun,
  describeSchedule, scheduleCardLine, formatScheduleMoment, inQuietHours,
} from "./schedule";
import {
  MCP_PRESETS, listMcpTools, callMcpTool, callMcpToolWithOutputs, disconnectMcp, preloadMcpSdk,
  newMcpServer, isDestructive, inferScope, type McpServerConfig,
} from "./mcp";
import {
  connectorConfigKey, isLatestConnectionAttempt, mergeLoadedServers,
  connectedWithoutTools, mergeSyncedServer, patchServer, upsertUpsyServer, upsyDisplayStatus } from "./mcp-state";
import { registerServiceWorker, acquireWakeLock, isStandalone, isIos, type InstallPromptEvent } from "./pwa";
import {
  AUTO_SYNC_INTERVAL_MS, acquireSyncLock, completeSyncJob, enqueueSync,
  failSyncJob, loadSyncQueue, nextSyncRetryAt, registerBackgroundSync,
  releaseSyncLock, type SyncJobKind,
} from "./auto-sync";
import {
  SYNC_AFTER_LIVE_MS, createSyncFence, projectionChanged,
  shouldDeferSyncForRealtime, syncDrainAfterLive,
} from "./sync-realtime";
import {
  FILE_ACCEPT,
  buildContextPayload,
  formatFileSize,
  validateAndBuildAttachments,
  type AttachmentKind,
  type AttachmentMeta,
  type PendingAttachment,
} from "./attachments";
import { Button } from "./components/core/Button";
import { InstantText } from "./components/core/SwapText";
import SegmentedTab from "./components/core/SegmentedTab";
import { AnimatedCopyIcon } from "./components/core/AnimatedCopyIcon";
import ShadeInput from "./components/core/Input";
import ShadeSelect from "./components/core/Select";
import ShadeTextArea from "./components/core/TextArea";
import { HoverLayerGroup, HoverPillRows } from "./components/core/HoverPillRows";
import { MagneticGlowButton } from "./components/MagneticGlowButton";
import { McpIcon } from "./components/McpIcon";
import { MorphIcon } from "./components/MorphIcon";
import { HomeGreeting, deriveFirstName } from "./components/HomeGreeting";
import { ToastStack } from "./components/ToastStack";
import { GenUiCard } from "./components/GenUiCard";
import { OutputView } from "./components/OutputView";
import { sanitizeOutputs, type OutputPart } from "./output";
import { parseGenUi } from "./genui";
import {
  HOME_STATUS_KEY, classifyActivityToast, classifyStatusToast, enqueueToast,
  homeStatusText, isHomepageStatusSurface, makeToast, toastKey, toastTone,
  type ToastItem, type ToastNotice,
} from "./toasts";
import { connectivityNotice, voiceStartErrorMessage } from "./edge";
import { parseInstantLink, expandMacro, enqueueOutbox, drainableOutbox, TokenPrewarm, type OutboxItem } from "./instant";
import {
  catalogForServer, cloudLabel, POD_PRESETS, needsKeyBeforeConnect, isCloudUploadable, remoteMcpUrlError, unifyServers, zeroToolsNote,
  UPSY_CONNECT_PATH, UPSY_DISCONNECT_PATH, UPSY_MCP_URL, UPSY_STATUS_PATH,
} from "./connectors";
import { parseRoute, routeHash, routesEqual, type Route, type SettingsSection } from "./route";
import { mapPool } from "./pool";
import { validateCustomHeaders } from "./mcp-headers";
import { needsServerAuth, plainRouteLabel, plainServerStatus } from "./labels";
import { AccordionBody, LabelSlot, MoreDisclosure, PageSwap, MorphPresence, MorphSwap, RowButton, SwitchRow, useMorphItemProps } from "./components/primitives";
import { isReducedMotion } from "./route-motion";
import { STORAGE_KEYS } from "./storage-keys";
import { stampLocalPrefs, readLocalPrefs, type CloudPrefs } from "./cloud-prefs";
import { GEMINI_MODELS, sanitizeAiSettings, type AiSettings } from "./ai-settings";
import { API_CATALOG, apiCallGate, apiCallUrl } from "./api-catalog";
import {
  activeChatStorageKey, chatSessions, deleteChatMessages,
  mergeThreadMessages, newChatId, newThreadMessageId, parseThreadState,
  restoreDeletedChat,
  sanitizeThread, searchChatSessions, serializeThread, threadSignature,
  threadStorageKey, visibleThreadMessages, type ThreadMessage,
} from "./thread";
import {
  assembleMemoryFirstContext, type ContextLane,
} from "./context-assembly";
// Settings is off the home path: lazy chunk, preloaded on idle below.
const loadSettings = () => import("./components/SettingsView");
const SettingsView = lazy(() => loadSettings().then((m) => ({ default: m.SettingsView })));
import { Spring } from "./designTokens.js";
import {
  applyShadeTokens,
  shadeTokens,
  subscribeSystemShadeTheme,
  type ShadeResolvedTheme,
  type ShadeThemeMode,
} from "./theme";
import {
  isSoundsEnabled,
  playUiSound,
  playTypingUiSound,
  setSoundsEnabled,
  setVoiceListening,
  unlockUiSounds,
} from "./ui-sounds";

interface FeedItem { id: number; text: string; source: string; at: string }
interface ChatMsg {
  id: number; uid: string; chatId: string; role: "user" | "assistant"; text: string;
  attachments?: AttachmentMeta[]; createdAt: number; updatedAt: number; deviceId?: string;
  /** Tool/card media shown in chat this session; sync keeps meta only. */
  outputs?: OutputPart[];
}
interface PendingCall {
  server: McpServerConfig; tool: string; args: Record<string, unknown>; why: string;
}
function readNotifPermission(): NotificationPermission | "unsupported" {
  try {
    return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
  } catch {
    return "unsupported";
  }
}

const DEFAULT_PRESET_NOTES = new Set([
  ...MCP_PRESETS.map((p) => p.note),
  ...POD_PRESETS.map((p) => p.note),
  "Paste the connector address. Pairing is automatic.",
  "Add a remote MCP server link to connect.",
  "Paste the link from your phone app.",
  "Paste the link from your computer app.",
  "Paste the link from your browser app.",
  "Paste any connector link, e.g. https://your-app.example.com/connect",
]);

const now = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const argsKey = (args: Record<string, unknown>) =>
  JSON.stringify(Object.fromEntries(Object.entries(args).filter(([k]) => k !== "_starfall_confirmed").sort()));





/* ---- Auto sync: connector stamping (dirty = hash changed) ---- */
const CONNECTOR_SYNC_KEY = STORAGE_KEYS.connectorSync;
type ConnectorStamp = { hash: string; updatedAt: number; deleted?: boolean; url?: string };
function connectorHash(c: McpServerConfig): string {
  return JSON.stringify([c.name, c.url, c.token, c.headers, c.proxyUrl, c.scopes, c.paused,
    c.tools.map((t) => [t.name, t.allowed, t.scope])]);
}
function loadConnectorStamps(): Record<string, ConnectorStamp> {
  try { return JSON.parse(localStorage.getItem(CONNECTOR_SYNC_KEY) ?? "{}") as Record<string, ConnectorStamp>; }
  catch { return {}; }
}
function saveConnectorStamps(stamps: Record<string, ConnectorStamp>): void {
  try { localStorage.setItem(CONNECTOR_SYNC_KEY, JSON.stringify(stamps)); } catch { /* ignore */ }
}

/* ---- Persistent chat thread: per-account local cache, Cloudflare sync ---- */
function initialThreadAccount(): string {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.greetingName);
    const login = raw ? (JSON.parse(raw) as { login?: unknown }).login : null;
    return typeof login === "string" && login ? login : "guest";
  } catch { return "guest"; }
}
function loadThreadLocal(account: string): ThreadMessage[] {
  try { return parseThreadState(localStorage.getItem(threadStorageKey(account))); }
  catch { return []; }
}
function saveThreadLocal(account: string, messages: ThreadMessage[]): void {
  try { localStorage.setItem(threadStorageKey(account), serializeThread(messages)); }
  catch { /* private mode: thread still syncs from memory this session */ }
}
function loadActiveChatLocal(account: string): string {
  try { return localStorage.getItem(activeChatStorageKey(account)) ?? ""; }
  catch { return ""; }
}
function saveActiveChatLocal(account: string, chatId: string): void {
  try { localStorage.setItem(activeChatStorageKey(account), chatId); } catch { /* ignore */ }
}
/** Which chat opens: saved active if it still exists, else newest. */
function pickActiveChat(all: ThreadMessage[], preferred: string): string {
  const sessions = chatSessions(all);
  if (preferred && sessions.some((x) => x.id === preferred)) return preferred;
  return sessions[0]?.id ?? (preferred || newChatId());
}
function toChatMsgs(thread: ThreadMessage[], startId: number, chatId: string): ChatMsg[] {
  return visibleThreadMessages(sanitizeThread(thread), chatId).map((m, i) => ({
    id: startId + i, uid: m.id, chatId: m.chatId, role: m.role, text: m.text,
    attachments: m.attachments, createdAt: m.createdAt,
    updatedAt: m.updatedAt, deviceId: m.deviceId,
  }));
}
function chatGroupLabel(updatedAt: number, now = Date.now()): string {
  const day = 86_400_000;
  const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0);
  if (updatedAt >= startOfDay.getTime()) return "Today";
  if (updatedAt >= startOfDay.getTime() - day) return "Yesterday";
  if (updatedAt >= startOfDay.getTime() - 7 * day) return "Previous 7 days";
  return "Older";
}
function chatDateLabel(updatedAt: number, now = Date.now()): string {
  const g = chatGroupLabel(updatedAt, now);
  if (g === "Today" || g === "Yesterday") return g;
  return new Date(updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Upsy auto-reconnect (never ask): only when the server says a
// previously connected grant needs it, at most once per day.
function autoReconnectUpsy(): void {
  try {
    const key = "starfall-upsy-auto-reconnect-at";
    const last = Number(window.localStorage.getItem(key) ?? 0);
    if (Date.now() - last < 24 * 60 * 60_000) return;
    window.localStorage.setItem(key, String(Date.now()));
  } catch { return; }
  window.location.href = UPSY_CONNECT_PATH;
}

export default function App() {
  const [voice, setVoice] = useState<string>(() => {
    // Default voice Nika; old Kore default migrates once, own pick kept.
    try {
      const migrated = localStorage.getItem(STORAGE_KEYS.voiceDefaultV2) === "1";
      const resolved = resolveVoiceDefault(localStorage.getItem(STORAGE_KEYS.voice), migrated);
      if (!migrated) {
        localStorage.setItem(STORAGE_KEYS.voiceDefaultV2, "1");
        localStorage.setItem(STORAGE_KEYS.voice, resolved);
      }
      return resolved;
    } catch { return DEFAULT_VOICE; }
  });
  const [thinking, setThinking] = useState<ThinkingLevel>(() => {
    try { return (localStorage.getItem(STORAGE_KEYS.thinking) as ThinkingLevel) || "MINIMAL"; }
    catch { return "MINIMAL"; }
  });
  const [liveState, setLiveState] = useState<"off" | "connecting" | "live">("off");
  const [, setLiveAuth] = useState("");
  const [demoListening, setDemoListening] = useState(false);
  const [userText, setUserText] = useState("");
  const [agentText, setAgentText] = useState("");
  const [messages, setMessages] = useState<ChatMsg[]>(() => {
    const account = initialThreadAccount();
    const all = loadThreadLocal(account);
    return toChatMsgs(all, 1, pickActiveChat(all, loadActiveChatLocal(account)));
  });
  const [activeChatId, setActiveChatId] = useState<string>(() => {
    const account = initialThreadAccount();
    return pickActiveChat(loadThreadLocal(account), loadActiveChatLocal(account));
  });
  const [threadVersion, setThreadVersion] = useState(0);
  const [chatSearch, setChatSearch] = useState("");
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  // Derived, not state: rail section is exactly the route section.
  const railSection: SettingsSection | null = route.page === "settings" ? route.section : null;
  const [upsyConnected, setUpsyConnected] = useState(false);
  const [expandedServerId, setExpandedServerId] = useState<string | null>(null);
  const [moreConnectorsOpen, setMoreConnectorsOpen] = useState(false);
  // Starfall Computer quiet status (built-in hand, not a connector).
  const [computerStatus, setComputerStatus] = useState<{
    files: number; snapshots: unknown[]; browserLastUrl: string;
  } | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.split("?")[1] ?? "");
    const result = params.get("upsy");
    if (result === "connected") setStatus("Upsy connected.");
    else if (result === "failed") setStatus("Upsy sign-in did not finish. Tap Connect Upsy to try again.");
    void fetchWithTimeout(UPSY_STATUS_PATH, { credentials: "same-origin" }, 10_000)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { connected?: boolean; needsReconnect?: boolean } | null) => {
        if (d) setUpsyConnected(Boolean(d.connected));
        // Auto-reconnect: a previously connected grant that truly
        // died re-runs OAuth by itself (existing Google/Upsy session
        // usually makes it one Continue). Loop-guarded to once a
        // day, and never for a never-connected blank account.
        if (d?.needsReconnect) autoReconnectUpsy();
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.page === "settings" ? route.section : ""]);
  const [addMemoryOpen, setAddMemoryOpen] = useState(false);
  const [themeMode, setThemeMode] = useState<ShadeThemeMode>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEYS.themeMode);
      if (saved === "light" || saved === "dark" || saved === "system") return saved;
    } catch { /* ignore */ }
    return "system";
  });
  const [resolvedTheme, setResolvedTheme] = useState<ShadeResolvedTheme>(() =>
    applyShadeTokens(document.documentElement, themeMode),
  );
  const [soundsOn, setSoundsOn] = useState<boolean>(() => isSoundsEnabled());
  const [cloudAvatar, setCloudAvatar] = useState("");
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotion());
  // Native layout-morph item props for every list (add/remove/reorder).
  const morph = useMorphItemProps();
  const [panelOpen, setPanelOpen] = useState(false);
  // Page change = instant jump cut, no ease/spring (Shifat 2026-12-30
  // 22:33): while true, MotionConfig duration 0 + shell CSS transition
  // none, so drawer/scrim/pill/layout glides cannot ride the page swap.
  // Cleared after the swap frame; in-page component motion unaffected.
  const [pageJump, setPageJump] = useState(false);
  const pageJumpTimer = useRef<number | undefined>(undefined);
  const [typed, setTyped] = useState(() => parseInstantLink(window.location.search, window.location.hash).text);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [fileStatus, setFileStatus] = useState<{ text: string; isError: boolean } | null>(null);
  const [status, setStatusState] = useState("Ready when you are.");
  const [busy, setBusy] = useState(false);
  const [, setUsageTokens] = useState(0);
  const [feed, setFeed] = useState<FeedItem[]>([
    { id: 0, text: "Hi, I am Starfall. Type, or tap the voice button to talk.", source: "starfall", at: now() },
  ]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [keyReady, setKeyReady] = useState(false);
  const [keyMask, setKeyMask] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [keyBusy, setKeyBusyState] = useState(false);
  // Single-flight guard for key save/remove: state alone let Enter in
  // the paste field re-post while a save was already checking
  // (audit 2027-01-02, two POSTs from one save).
  const keyBusyRef = useRef(false);
  const setKeyBusy = (v: boolean) => { keyBusyRef.current = v; setKeyBusyState(v); };
  const [chatgpt, setChatgpt] = useState<{ connected: boolean; email?: string | null; modelName?: string | null; models?: { slug: string; name: string }[] } | null>(null);
  const [ai, setAi] = useState<AiSettings>(() => readLocalPrefs().ai);
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone());
  const [updateReady, setUpdateReady] = useState(false);
  const [servers, setServers] = useState<McpServerConfig[]>(() => MCP_PRESETS.map((p) => newMcpServer(p)));
  const [nestedCandidates, setNestedCandidates] = useState<DispatchCandidate[]>([]);
  const [pending, setPending] = useState<PendingCall | null>(null);
  const [, setCycles] = useState(0);
  const [memory, setMemory] = useState<MemoryState | null>(null);
  const [github, setGithub] = useState<{
    configured: boolean;
    user: { login: string; name: string; avatar: string; email?: string } | null;
    owner?: boolean;
    hosted?: boolean;
    hostedConfigured?: boolean;
    deployOwn?: string;
    entryUrl?: string;
    defaults?: { memory: boolean; scheduling24: boolean; quietHours: string };
    account?: { provisioned: boolean; settings?: { memoryEnabled: boolean; scheduling24Enabled: boolean } } | null;
  } | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const connectStarted = (() => {
    try { return localStorage.getItem(STORAGE_KEYS.connectVercelStarted) === "1"; }
    catch { return false; }
  })();
  // Preferred greeting name: Cloudflare profile name is often empty (null), and
  // the username must never be shown as a name. The user can set their real
  // first name here; it wins over the Cloudflare profile name.
  const [preferredName, setPreferredName] = useState("");
  // Cloud background awareness: queued confirms + recent cloud runs,
  // fetched only when Schedules opens. Empty = renders nothing (calm).
  const [cloudQueue, setCloudQueue] = useState<{ id: string; scheduleId: string; actionText: string; at: number }[]>([]);
  const [cloudHistory, setCloudHistory] = useState<{ at: number; status: string; note: string }[]>([]);
  useEffect(() => {
    if (route.page !== "settings" || route.section !== "schedules" || !github?.owner) return;
    let live = true;
    void fetchWithTimeout("/api/automation?mode=github", { credentials: "same-origin" }, 15_000)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { confirmQueue?: typeof cloudQueue; history?: typeof cloudHistory } | null) => {
        if (!live || !d) return;
        setCloudQueue(Array.isArray(d.confirmQueue) ? d.confirmQueue : []);
        setCloudHistory(Array.isArray(d.history) ? d.history.slice(-5).reverse() : []);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [route, github?.user]);
  // "Needs your yes" focus return (2026-12-30 audit): Allow/Dismiss
  // removes the row the person is focused on and focus dropped to
  // <body> (measured headless), same loss the confirm bars had.
  // Remember the row position + action before removal; the effect
  // below lands focus on the same action of the next remaining row,
  // or the new-schedule input when the queue empties. Focus only
  // moves when it sat inside the removed row (or was already lost),
  // so resolving from elsewhere never steals it.
  const cloudFocusReturnRef = useRef<{ index: number; action: string } | null>(null);
  // Chat-delete focus return (2026-12-30 audit): deleting a chat
  // removed the focused rail row and focus dropped to <body>
  // (measured headless), even with rows remaining — same loss as
  // the queue above. deleteChat remembers the row position + action
  // before removal; the effect by visibleChatSessions lands focus
  // on the same action of the next remaining row, or "New chat"
  // when the list empties. Focus only moves when it sat inside the
  // removed row (or was already lost), so deleting by voice or from
  // elsewhere never steals it.
  const chatFocusReturnRef = useRef<{ index: number; action: string } | null>(null);
  // Schedule-delete focus return (2026-12-30 audit): deleting a
  // schedule removed the focused row and focus dropped to <body>
  // (measured headless), even with rows remaining — same loss as
  // the queue and chat rows above. The delete handler remembers
  // the row position before removal; the effect by memory.schedules
  // lands focus on Delete of the next remaining row, or the
  // new-schedule input when the list empties. Focus only moves
  // when it sat inside the removed row (or was already lost), so
  // deleting by voice or from elsewhere never steals it.
  const scheduleFocusReturnRef = useRef<{ index: number } | null>(null);
  // MCP-key revoke focus return (2026-12-30 audit): revoking a key
  // removed the focused row and focus dropped to <body> (measured
  // headless), even with keys remaining — same loss as the rows
  // above. The revoke handler remembers the row position before
  // removal; the effect by mcpKeys lands focus on Revoke of the
  // next remaining key, or "Create API key" when the list empties.
  // Focus only moves when it sat inside the removed row (or was
  // already lost), so revoking from elsewhere never steals it.
  const mcpKeyFocusReturnRef = useRef<{ index: number } | null>(null);
  // Memory-forget focus return (2026-12-30 audit): forgetting a
  // memory removed the focused row and focus dropped to <body>
  // (measured headless), even with memories remaining — same loss
  // as the rows above. The Forget handler remembers the row
  // position before removal; the effect by memory.records lands
  // focus on Forget of the next remaining memory, or "Add a
  // memory" when the list empties. Focus only moves when it sat
  // inside the removed row (or was already lost), so forgetting
  // by voice or from elsewhere never steals it.
  const memoryFocusReturnRef = useRef<{ index: number } | null>(null);
  // Attachment-chip remove focus return (2026-12-30 audit):
  // removing a chip removed the focused remove button and focus
  // dropped to <body> (measured headless), even with chips
  // remaining — same loss as the rows above. removeAttachment
  // remembers the chip position before removal; the effect by
  // attachments lands focus on Remove of the next remaining chip,
  // or "Add files" when the strip empties. Focus only moves when
  // it sat inside the removed chip (or was already lost), so
  // removing from elsewhere never steals it.
  const attachmentFocusReturnRef = useRef<{ index: number } | null>(null);
  useEffect(() => {
    const intent = cloudFocusReturnRef.current;
    if (!intent) return;
    cloudFocusReturnRef.current = null;
    const ae = document.activeElement;
    if (ae && ae !== document.body &&
      !(ae instanceof HTMLElement && ae.closest("[data-cloud-confirm]"))) return;
    const remaining = [...document.querySelectorAll<HTMLElement>("[data-cloud-confirm]")]
      .filter((row) => cloudQueue.some((x) => x.id === row.dataset.cloudConfirm));
    const row = remaining[Math.min(intent.index, remaining.length - 1)];
    const target = row?.querySelector<HTMLElement>(`[data-cloud-action="${intent.action}"]`)
      ?? row?.querySelector<HTMLElement>("button")
      ?? document.querySelector<HTMLElement>('input[aria-label="New schedule in plain words"]');
    target?.focus({ preventScroll: true });
  }, [cloudQueue]);
  const clearCloudConfirm = useCallback((id: string, restoreOnFail = true) => {
    const ae = document.activeElement;
    if (ae instanceof HTMLElement) {
      const rows = [...document.querySelectorAll<HTMLElement>("[data-cloud-confirm]")];
      const row = ae.closest<HTMLElement>("[data-cloud-confirm]");
      if (row && row.dataset.cloudConfirm === id) {
        cloudFocusReturnRef.current = {
          index: rows.indexOf(row),
          action: ae.dataset.cloudAction ?? "dismiss",
        };
      }
    }
    const removedIndex = cloudQueue.findIndex((x) => x.id === id);
    const removed = removedIndex >= 0 ? cloudQueue[removedIndex] : undefined;
    setCloudQueue((q) => q.filter((x) => x.id !== id));
    // Honest clear (audit 2027-01-02): the row used to vanish even when
    // this POST failed or hung, while the cloud still held the confirm
    // and would ask again. Deadline + restore on Dismiss failure; on
    // Allow the schedule already ran, so never restore (a second Allow
    // would run it twice) — say plainly it may ask again instead.
    void fetchWithTimeout("/api/automation?mode=github", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmDone: id }),
    }, 15_000).then((r) => { if (!r.ok) throw new Error("confirm clear failed"); })
      .catch(() => {
        if (restoreOnFail && removed) {
          setCloudQueue((q) => q.some((x) => x.id === id)
            ? q
            : [...q.slice(0, removedIndex), removed, ...q.slice(removedIndex)]);
          announceSettings("Starfall could not dismiss that just now. It is still waiting for your yes; try again in a moment.", "schedules");
        } else {
          announceSettings("That ran, but the cloud copy could not clear just now. If it asks again, dismiss it — do not allow it twice.", "schedules");
        }
        playUiSound("error");
      });
  }, [cloudQueue]);
  useEffect(() => {
    if (route.page !== "settings" || route.section !== "connectors" || !github?.owner) return;
    let live = true;
    void fetchWithTimeout("/api/computer", { credentials: "same-origin" }, 10_000)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { status?: { files: number; snapshots: unknown[]; browserLastUrl: string } } | null) => {
        if (live && d?.status) setComputerStatus(d.status);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [route, github?.user]);
  // Cached greeting first name, read synchronously on first render so a
  // reload paints "Hello, {name}!" instantly instead of flashing "Hello!"
  // and shifting width when /api/auth/me resolves. Refreshed in background.
  const [cachedGreeting, setCachedGreeting] = useState<{ login: string; firstName: string } | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.greetingName);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { login?: unknown; firstName?: unknown };
      return typeof parsed.login === "string" && typeof parsed.firstName === "string" && parsed.firstName
        ? { login: parsed.login, firstName: parsed.firstName }
        : null;
    } catch { return null; }
  });

  const identityMatches = (a?: string|null,b?: string|null)=>Boolean(a&&b&&a.trim().toLowerCase()===b.trim().toLowerCase());
  const githubRef = useRef<typeof github>(null);
  useEffect(() => { githubRef.current = github; }, [github]);
  useEffect(() => {
    void fetchWithTimeout("/api/auth/me", {}, 15_000).then((r) => r.json()).then(setGithub).catch(() => setGithub(null));
  }, []);
  // Background refresh of the greeting cache once auth resolves. While auth
  // is still loading (github === null) the cache is left untouched.
  useEffect(() => {
    if (!github) return;
    if (!github.user) {
      setCachedGreeting(null);
      try { localStorage.removeItem(STORAGE_KEYS.greetingName); } catch { /* private mode */ }
      return;
    }
    if (!identityMatches(cachedGreeting?.login, github.user.login)) { setPreferredName(""); setCloudAvatar(""); try { localStorage.removeItem(STORAGE_KEYS.preferredName); localStorage.removeItem("starfall.avatarUrl"); } catch {} }
    const firstName = deriveFirstName(github.user);
    if (!firstName) {
      // Signed in but no profile name: drop any other account's cache.
      setCachedGreeting((prev) => (prev && prev.login !== github.user!.login ? null : prev));
      return;
    }
    setCachedGreeting((prev) =>
      prev?.login === github.user!.login && prev.firstName === firstName
        ? prev
        : { login: github.user!.login, firstName },
    );
    try {
      localStorage.setItem(STORAGE_KEYS.greetingName, JSON.stringify({ login: github.user.login, firstName }));
    } catch { /* private mode */ }
  }, [github]);
  const [syncMsg, setSyncMsgState] = useState("");
  const [hasSyncCode, setHasSyncCode] = useState(false);
  const [lastSavedId, setLastSavedId] = useState<string | null>(null);
  const [newMemKind, setNewMemKind] = useState<MemoryKind>("preference");
  const [newMemText, setNewMemText] = useState("");
  const [newMemMsg, setNewMemMsg] = useState("");
  const [editMemId, setEditMemId] = useState<string | null>(null);
  const [editMemText, setEditMemText] = useState("");
  const [editMemMsg, setEditMemMsg] = useState("");
  // Editor never outlives its record (audit 2027-01-02): Forget
  // lives inside the editor, so forgetting the edited memory left
  // editMemId pointing at a gone row — no editor on screen, yet
  // "Forget everything" stayed hidden (it waits for !editMemId)
  // until another memory was edited and cancelled. Any door that
  // removes the edited record (Forget pill, voice, sync) now
  // closes the editor state with it.
  useEffect(() => {
    if (editMemId && memory && !visibleRecords(memory.records).some((r) => r.id === editMemId)) {
      setEditMemId(null);
      setEditMemMsg("");
    }
  }, [editMemId, memory]);
  const [confirmForgetAll, setConfirmForgetAll] = useState(false);
  const [schedWords, setSchedWords] = useState("");
  const [pendingSchedRun, setPendingSchedRun] = useState<ScheduleRecord | null>(null);
  const [cloud24Msg, setCloud24MsgState] = useState("");
  const [oauthReadyIds, setOauthReadyIds] = useState<string[]>([]);
  // One OAuth sign-in start at a time (functional audit 2027-01-02):
  // the button had no busy word or guard, so a second tap on a slow
  // phone started a second sign-in — burning dynamic-registration
  // quota and overwriting the single pending state/verifier, so the
  // first return landed as a state mismatch. Ref mirrors keyBusyRef:
  // state alone lets a same-tick double dispatch through.
  const [oauthStartingId, setOauthStartingIdState] = useState("");
  const oauthStartingRef = useRef("");
  const setOauthStartingId = (id: string) => { oauthStartingRef.current = id; setOauthStartingIdState(id); };
  // A failed OAuth start leaves status untouched (it is not "Can't
  // reach"), so its note missed the is-error rule and whispered like
  // a calm helper. Remember the exact failed note; it reads error
  // only while that note is still the one on screen.
  const [oauthFailedNote, setOauthFailedNote] = useState<{ id: string; note: string } | null>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">(() => readNotifPermission());
  const [notifMsg, setNotifMsgState] = useState("");
  // The Notifications switch is only tappable while the browser can
  // still prompt (permission "default"); once granted/denied the
  // browser owns the choice, so the switch reads disabled and its
  // description names browser settings (visual audit 2026-12-31).
  // Re-read on return so fixing it in browser settings updates the
  // switch without a reload.
  useEffect(() => {
    const refresh = () => setNotifPerm(readNotifPermission());
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const keyRef = useRef<string | null>(null);
  const keyLoadRef = useRef<Promise<string | null> | null>(null);
  /** Await the saved key instead of reading a still-empty ref as "no key"
   *  (slow vault on a weak phone made Live ask for the key every time).
   *  Retries while a saved record exists but decrypt/load hiccups. */
  const ensureKeyLoaded = useCallback(async (): Promise<string | null> => {
    if (keyRef.current) return keyRef.current;
    if (!keyLoadRef.current) {
      keyLoadRef.current = (async () => {
        // Backend is server cloud (Cloudflare account): key lives there.
        const server = await serverKeyStatus();
        if (server.saved) {
          keyRef.current = SERVER_KEY;
          setKeyReady(true);
          setKeyMask("Saved on server");
          void removeGeminiKey().catch(() => undefined); // no device copy
          return SERVER_KEY;
        }
        for (let attempt = 0; attempt < 3; attempt++) {
          const key = await loadGeminiKey();
          if (key) {
            if (server.signedIn) {
              // Migrate the device key to the server, then delete it here.
              const moved = await saveServerKey(key);
              if (moved.ok) {
                await removeGeminiKey().catch(() => undefined);
                keyRef.current = SERVER_KEY;
                setKeyReady(true);
                setKeyMask("Saved on server");
                return SERVER_KEY;
              }
            }
            keyRef.current = key;
            setKeyReady(true);
            setKeyMask(maskKey(key));
            return key;
          }
          const saved = await hasGeminiKey().catch(() => false);
          if (!saved) return null;
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        }
        return null;
      })().finally(() => { keyLoadRef.current = null; });
    }
    return keyLoadRef.current;
  }, []);
  const liveRef = useRef<LiveSession | null>(null);
  const dispatcherRef = useRef<Dispatcher | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const wantDemoRef = useRef(false);
  const wakeLockRef = useRef<{ release: () => void } | null>(null);
  const feedIdRef = useRef(1);
  const toastIdRef = useRef(1);
  const toastsRef = useRef<ToastItem[]>([]);
  const toastTimersRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const msgIdRef = useRef(messages.length + 1);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const routeRef = useRef<Route>(route);
  routeRef.current = route;
  const panelOpenRef = useRef(panelOpen);
  panelOpenRef.current = panelOpen;
  const chatSearchOpenRef = useRef(chatSearchOpen);
  chatSearchOpenRef.current = chatSearchOpen;
  const attachmentsRef = useRef<PendingAttachment[]>([]);
  attachmentsRef.current = attachments;
  const typedRef = useRef("");
  const sendPromptRef = useRef<(t:string)=>void>(()=>{});
  const liveTokenPrewarmRef = useRef<TokenPrewarm | null>(null);
  if (!liveTokenPrewarmRef.current) liveTokenPrewarmRef.current = new TokenPrewarm(fetchLiveToken);
  typedRef.current = typed;
  const messagesRef = useRef<ChatMsg[]>([]);
  messagesRef.current = messages;
  const threadAccountRef = useRef(initialThreadAccount());
  // Every chat (active + past + tombstones). `messages` is only the
  // open chat's view; switching chats never loses the others.
  const threadAllRef = useRef<ThreadMessage[]>(loadThreadLocal(threadAccountRef.current));
  const activeChatRef = useRef(activeChatId);
  activeChatRef.current = activeChatId;
  const activeChatStampRef = useRef(0);
  const threadDirtyRef = useRef(false);
  const currentThreadAll = useCallback((): ThreadMessage[] => sanitizeThread([
    ...threadAllRef.current,
    ...messagesRef.current.map((m) => ({
      id: m.uid, chatId: m.chatId, role: m.role, text: m.text, createdAt: m.createdAt,
      updatedAt: m.updatedAt, deviceId: m.deviceId, attachments: m.attachments,
    })),
  ]), []);
  const applyThread = useCallback((
    all: ThreadMessage[], account: string, preferredActive = "",
  ) => {
    const clean = sanitizeThread(all);
    threadAccountRef.current = account;
    threadAllRef.current = clean;
    saveThreadLocal(account, clean);
    const active = pickActiveChat(clean, preferredActive || loadActiveChatLocal(account));
    activeChatRef.current = active;
    setActiveChatId(active);
    saveActiveChatLocal(account, active);
    const prevByUid = new Map(messagesRef.current.map((m) => [m.uid, m.id]));
    let nextId = msgIdRef.current;
    setMessages(visibleThreadMessages(clean, active).map((m) => ({
      id: prevByUid.get(m.id) ?? nextId++, uid: m.id, chatId: m.chatId,
      role: m.role, text: m.text, attachments: m.attachments,
      createdAt: m.createdAt, updatedAt: m.updatedAt, deviceId: m.deviceId,
    })));
    msgIdRef.current = nextId;
    setThreadVersion((v) => v + 1);
  }, []);
  const clearLocalThread = useCallback(() => {
    threadAllRef.current = [];
    threadDirtyRef.current = false;
    try { localStorage.removeItem(threadStorageKey(threadAccountRef.current)); } catch { /* ignore */ }
    try { localStorage.removeItem(activeChatStorageKey(threadAccountRef.current)); } catch { /* ignore */ }
    const fresh = newChatId();
    activeChatRef.current = fresh;
    setActiveChatId(fresh);
    setMessages([]);
    setThreadVersion((v) => v + 1);
  }, []);
  // Per-account thread: sign-in adopts the guest thread into the account,
  // account switch/sign-out loads that account's own thread only.
  useEffect(() => {
    if (!github) return;
    const account = github.user?.login ?? "guest";
    if (threadAccountRef.current === account) return;
    const prevAccount = threadAccountRef.current;
    const nextLocal = loadThreadLocal(account);
    if (prevAccount === "guest" && account !== "guest") {
      const merged = mergeThreadMessages(nextLocal, currentThreadAll());
      try { localStorage.removeItem(threadStorageKey("guest")); } catch { /* ignore */ }
      threadDirtyRef.current = visibleThreadMessages(merged).length > 0;
      saveActiveChatLocal(account, activeChatRef.current);
      applyThread(merged, account);
    } else {
      applyThread(nextLocal, account);
    }
  }, [github, applyThread, currentThreadAll]);
  // Hello homepage (greeting, no thread) is the only surface with the
  // sticky status popup — never chat or Settings (Shifat 19:13).
  const onHomepageRef = useRef(true);
  onHomepageRef.current = isHomepageStatusSurface({
    page: route.page, messageCount: messages.length, userText, agentText,
  });
  const objectUrlsRef = useRef(new Set<string>());
  const [composerOverflow, setComposerOverflow] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<number | null>(null);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [mcpKeys, setMcpKeys] = useState<{id:string;name:string;prefix:string;createdAt:number}[]>([]);
  const [mcpKeyOnce, setMcpKeyOnce] = useState("");
  const [copiedMcpKey, setCopiedMcpKey] = useState(false);
  // The exact config shown once after creating a key; Copy config
  // copies this same string, Done clears it from screen and state.
  const mcpKeyConfig = mcpKeyOnce
    ? JSON.stringify({mcpServers:{starfall:{url:`${window.location.origin}/mcp`,headers:{Authorization:`Bearer ${mcpKeyOnce}`}}}},null,2)
    : "";
  const [mcpKeysLoaded, setMcpKeysLoaded] = useState(false);
  // One key action at a time, each with a hard deadline (functional
  // audit 2027-01-02: a hung create left the button looking dead with
  // no word, and a failed create/revoke said nothing at all). A failed
  // list reload must never clear the rows either — an empty list after
  // a failed revoke would read as "revoked" while the key stays live.
  // Busy names the running action ("create" or the key id being
  // revoked) so only its button shows the busy word, and a ref guard
  // mirrors chatgptBusyRef: state alone let a same-tick double tap
  // create two keys, the second shown-once secret overwriting the
  // first — an orphan live credential (audit 2027-01-02 20:53).
  const [mcpKeyBusy, setMcpKeyBusyState] = useState("");
  const mcpKeyBusyRef = useRef("");
  const setMcpKeyBusy = (v: string) => { mcpKeyBusyRef.current = v; setMcpKeyBusyState(v); };
  // A failed first load must say so (functional audit 2027-01-02): the
  // empty catch left a silent empty list that reads as "no keys", so
  // active keys were invisible and unrevocable with no way back.
  const [mcpKeysError, setMcpKeysError] = useState(false);
  // Only the latest list load may land (functional audit 2027-01-02):
  // create's reload can still be in flight when a revoke finishes and
  // its own reload lands first — the stale snapshot then resurrected
  // the revoked key in the list, reading as "revoke did not work"
  // while the key was already dead. A stale failure must not raise
  // the load-error banner over a fresh list either.
  const mcpKeysLoadSeqRef = useRef(0);
  const loadMcpKeys = () => { const seq = ++mcpKeysLoadSeqRef.current; void fetchWithTimeout("/api/mcp-server?action=keys", {}, 15_000).then(r=>{ if (!r.ok) throw new Error("keys load failed"); return r.json(); }).then(j=>{ if (seq !== mcpKeysLoadSeqRef.current) return; setMcpKeys(j.keys??[]); setMcpKeysLoaded(true); setMcpKeysError(false);}).catch(()=>{ if (seq === mcpKeysLoadSeqRef.current) setMcpKeysError(true); }); };
  const [chatgptPaste, setChatgptPaste] = useState("");
  const [chatgptStarted, setChatgptStarted] = useState(false);
  // Sign-in address kept only when the browser blocked the new tab:
  // the async start fetch loses the tap's popup permission on many
  // phones, so a direct tap on this button is the way in then.
  const [chatgptAuthorizeUrl, setChatgptAuthorizeUrl] = useState("");
  // One ChatGPT action at a time, each with a hard deadline: a hung
  // request must never leave Continue/Finish/Disconnect looking dead
  // (functional audit 2027-01-02: start hung 20s+ with no word, and a
  // failed disconnect still claimed "disconnected"). The busy value
  // names the running action so only its button shows the busy word,
  // and a ref guard mirrors keyBusyRef: state alone let a same-tick
  // double dispatch send two DELETEs (audit 2027-01-02 20:05), and
  // a doubled start would overwrite the pending sign-in server-side.
  const [chatgptBusy, setChatgptBusyState] = useState<"" | "start" | "complete" | "disconnect">("");
  const chatgptBusyRef = useRef("");
  const setChatgptBusy = (v: "" | "start" | "complete" | "disconnect") => { chatgptBusyRef.current = v; setChatgptBusyState(v); };
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(()=>{ if(route.page==="settings"&&((route as {section?:string|null}).section==null||route.section==="mcp")) loadMcpKeys(); },[route.page,(route as {section?:string}).section]);
  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const chatSearchBtnRef = useRef<HTMLButtonElement | null>(null);
  const panelCloseRef = useRef<HTMLButtonElement | null>(null);
  const sidePanelRef = useRef<HTMLElement | null>(null);
  const settingsContentRef = useRef<HTMLDivElement | null>(null);
  // Each settings section opens at its top: retained scroll from the
  // previous section clipped the first row (2026-12-25 Connectors
  // screenshot: Upsy label cut under the header).
  useEffect(()=>{
    /* Scrollbar position (Shifat 2026-12-30): the scroller is
       .settings-page, not .settings-body — resetting the body did
       nothing, so MCP (and every section) opened at the previous
       section's retained scroll position. Reset the real scroller. */
    if(route.page==="settings") {
      settingsContentRef.current?.closest(".settings-page")?.scrollTo({top:0});
    }
  },[route.page,(route as {section?:string}).section]);
  const prevRouteRef = useRef<Route | null>(null);
  const returnFocusRef = useRef(false);
  const serversRef = useRef(servers);
  const nestedCandidatesRef = useRef<DispatchCandidate[]>([]);
  const queueCloudSyncRef = useRef<(kinds?: SyncJobKind[]) => void>(() => {});
  const liveDeclarationSignatureRef = useRef("");
  const serversHydratedRef = useRef(false);
  const serversSaveFailedRef = useRef(false);
  const connectionAttemptsRef = useRef(new Map<string, number>());
  const testInFlightRef = useRef(new Set<string>());
  const disconnectingRef = useRef(new Set<string>());
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  // Confirm-bar focus return (2026-12-30 audit): after Cancel/Allow
  // the bar unmounts and focus dropped to <body>, so keyboard and
  // screen-reader users lost their place (measured headless). The
  // control focused when the bar opened is remembered; on close,
  // focus returns there — or to the nearest logical control (the
  // schedule's Run now / the composer) if the opener is gone.
  // Focus is only moved when it sits inside the closing bar or was
  // already lost to <body>: a voice-closed bar never steals focus
  // from wherever the person is working.
  const confirmReturnRef = useRef<HTMLElement | null>(null);
  const schedConfirmReturnRef = useRef<HTMLElement | null>(null);
  const schedConfirmIdRef = useRef("");
  const captureConfirmReturn = (ref: { current: HTMLElement | null }) => {
    const ae = document.activeElement;
    if (ae instanceof HTMLElement && ae !== document.body && !ae.closest(".confirm-bar")) {
      ref.current = ae;
    }
  };
  const restoreConfirmFocus = (ref: { current: HTMLElement | null }, fallback: () => HTMLElement | null) => {
    const ae = document.activeElement;
    if (ae && ae !== document.body && !(ae instanceof HTMLElement && ae.closest(".confirm-bar"))) return;
    const target = ref.current?.isConnected ? ref.current : fallback();
    target?.focus({ preventScroll: true });
  };
  const wasPendingRef = useRef(false);
  useEffect(() => {
    if (pending) { wasPendingRef.current = true; return; }
    if (!wasPendingRef.current) return;
    wasPendingRef.current = false;
    restoreConfirmFocus(confirmReturnRef, () => composerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);
  const wasPendingSchedRef = useRef(false);
  useEffect(() => {
    if (pendingSchedRun) { wasPendingSchedRef.current = true; return; }
    if (!wasPendingSchedRef.current) return;
    wasPendingSchedRef.current = false;
    restoreConfirmFocus(schedConfirmReturnRef, () =>
      document.querySelector<HTMLElement>(`[data-schedule-run="${CSS.escape(schedConfirmIdRef.current)}"]`));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSchedRun]);
  const busyRef = useRef(false);
  // One typed turn in-flight at a time (2026-12-30 audit): a typed
  // turn never set busy, so Enter mid-turn cleared the composer and
  // ran a second concurrent dispatch/text-reply; replies landed out
  // of order and tool actions could double-run.
  const typedTurnRef = useRef(false);
  // Offline outbox drain is single-flight (2026-12-30 audit): the
  // drain loop below re-reads the queue until empty, so a second
  // "online" event during a drain never starts a parallel drain.
  const outboxDrainingRef = useRef(false);
  const userTextRef = useRef("");
  const agentTextRef = useRef("");
  const memoryRef = useRef<MemoryState | null>(null);
  memoryRef.current = memory;
  // Memory-first law (Shifat, 2026-12-22 09:49): every model lane
  // reads relevant saved memories first, then this chat thread.
  // Signed-in text/Decision re-assemble server-side from the vault;
  // this device copy serves Live setup + guest demo lanes.
  const memoryFirstContext = useCallback((query: string, lane: ContextLane) => {
    const mem = memoryRef.current;
    return assembleMemoryFirstContext({
      records: mem?.records ?? [],
      // All chats in; assembler isolates the open chat and adds only
      // relevant past-chat snippets after memories.
      thread: currentThreadAll().map((m) => ({
        id: m.id, chatId: m.chatId, role: m.role, text: m.text,
        createdAt: m.createdAt, updatedAt: m.updatedAt, deleted: m.deleted,
      })),
      query, lane, memoryEnabled: mem?.settings.enabled !== false,
      activeChatId: activeChatRef.current,
    });
  }, [currentThreadAll]);
  const cloudTimerRef = useRef<number | null>(null);
  const memoryOptimizeTimerRef = useRef<number | null>(null);
  const memoryOptimizingRef = useRef(false);
  const syncRunningRef = useRef(false);
  const syncRerunRef = useRef(false);
  // Realtime lane wins over cloud sync (sync-realtime.ts): rounds
  // defer while Live connects/is live, one drain runs after talk.
  const liveStateRef = useRef(liveState);
  liveStateRef.current = liveState;
  const syncDeferredRef = useRef(false);
  // Memoh-style runtime fence: local mutations bump the generation;
  // a sync snapshot captured before a bump is stale and dropped.
  const syncFenceRef = useRef(createSyncFence());
  const syncOwnerRef = useRef(`${deviceId()}-${Math.random().toString(36).slice(2, 8)}`);
  const runAutoSyncRef = useRef<(reason: string) => Promise<void>>(async () => {});
  const connectorHashSeenRef = useRef<string>("");
  const executeInternalRef = useRef<(action: string, intent: DispatchIntent) => Promise<Record<string, unknown>>>(
    async () => ({ error: "Memory is still loading." }),
  );
  const executeToolRef = useRef<(serverId: string, tool: string, args: Record<string, unknown>, why: string) => Promise<Record<string, unknown>>>(
    async () => ({ error: "Connectors are still loading." }),
  );
  const handleDemoGoalRef = useRef<(text: string) => Promise<void>>(async () => {});
  const runningSchedRef = useRef(new Set<string>());
  // Risky internal (whole-PWA) action waiting for a spoken yes.
  const pendingInternalRef = useRef<{ action: string; intent: DispatchIntent; label: string } | null>(null);
  const pendingTypedRef = useRef("");
  const pendingServerConfirmRef = useRef("");
  const startLiveRef = useRef<() => Promise<void>>(async () => {});
  const liveStartingRef = useRef(false);
  const userPausedVoiceRef = useRef(false);
  const appStateRef = useRef("");

  /* Stacked temporary popups, bottom center (Shifat 2026-12-21 18:55).
     One calm stack for status + activity outcomes: deduplicated by
     semantic key, capped at three, auto-dismissed, no sound/color/icon.
     Homepage status is the same stack (19:03, corrected 19:13):
     ongoing Listening / Connecting / Working is one sticky popup on
     the Hello homepage only — never chat or Settings — pinned
     nearest the composer, leaving when the state ends or a thread
     begins. Activity history below
     stays complete even when a popup is quiet. */
  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) clearTimeout(timer);
    toastTimersRef.current.delete(id);
    toastsRef.current = toastsRef.current.filter((t) => t.id !== id);
    setToasts(toastsRef.current);
  }, []);
  const dismissToastByKey = useCallback((key: string) => {
    const toast = toastsRef.current.find((t) => t.key === key);
    if (toast) dismissToast(toast.id);
  }, [dismissToast]);
  const scheduleToast = useCallback((toast: ToastItem) => {
    const old = toastTimersRef.current.get(toast.id);
    if (old) clearTimeout(old);
    toastTimersRef.current.delete(toast.id);
    // Sticky homepage status has no dwell timer: it leaves with the
    // state, so a live mic is never hidden by a timeout.
    if (toast.sticky) return;
    toastTimersRef.current.set(
      toast.id,
      setTimeout(() => dismissToast(toast.id), toast.durationMs),
    );
  }, [dismissToast]);
  const pushToast = useCallback((notice: ToastNotice) => {
    const next = enqueueToast(toastsRef.current, makeToast(toastIdRef.current++, notice));
    const kept = new Set(next.map((t) => t.id));
    for (const [id, timer] of toastTimersRef.current) {
      if (!kept.has(id)) { clearTimeout(timer); toastTimersRef.current.delete(id); }
    }
    toastsRef.current = next;
    setToasts(next);
    const current = next.find((t) => t.key === notice.key);
    if (current && !document.hidden) scheduleToast(current);
  }, [scheduleToast]);
  const pauseToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) clearTimeout(timer);
    toastTimersRef.current.delete(id);
  }, []);
  const resumeToast = useCallback((id: number) => {
    const toast = toastsRef.current.find((t) => t.id === id);
    if (toast && !document.hidden) scheduleToast(toast);
  }, [scheduleToast]);
  useEffect(() => {
    // A popup must not expire unseen in a hidden tab; dwell resumes
    // when Starfall is visible again.
    const onVisibility = () => {
      if (document.hidden) {
        for (const timer of toastTimersRef.current.values()) clearTimeout(timer);
        toastTimersRef.current.clear();
      } else {
        for (const toast of toastsRef.current) scheduleToast(toast);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      for (const timer of toastTimersRef.current.values()) clearTimeout(timer);
      toastTimersRef.current.clear();
    };
  }, [scheduleToast]);

  /* Homepage status in the same bottom-center stack: derived live
     state drives one sticky popup on the Hello homepage only (never
     chat/Settings). Richer status words ("Listening — 96 actions
     ready.", "Allow the microphone…") arrive through setStatus and
     replace the plain word in place; idle or a new thread removes it. */
  useEffect(() => {
    const text = homeStatusText({
      onHomepage: isHomepageStatusSurface({
        page: route.page, messageCount: messages.length, userText, agentText,
      }),
      listening: liveState === "live" || demoListening,
      connecting: liveState === "connecting",
      busy,
    });
    if (text) {
      pushToast({ key: HOME_STATUS_KEY, text, tone: "neutral", sticky: true });
    } else {
      dismissToastByKey(HOME_STATUS_KEY);
    }
  }, [route.page, messages.length, userText, agentText, liveState, demoListening, busy, pushToast, dismissToastByKey]);

  /* Connectivity edge case: offline/online transitions speak once,
     calmly, in the same bottom-center stack — never a silent hang
     or a cryptic failure when the network drops on a weak phone. */
  useEffect(() => {
    let prev: boolean | null = null;
    const report = () => {
      const notice = connectivityNotice(prev, navigator.onLine);
      prev = navigator.onLine;
      if (notice) pushToast(notice);
    };
    report();
    window.addEventListener("online", report);
    window.addEventListener("offline", report);
    return () => {
      window.removeEventListener("online", report);
      window.removeEventListener("offline", report);
    };
  }, [pushToast]);

  const addFeed = useCallback((text: string, source: string) => {
    setFeed((f) => (f[0]?.text === text
      ? f
      : [{ id: feedIdRef.current++, text, source, at: now() }, ...f].slice(0, 50)));
  }, []);

  const log = useCallback((text: string, source: string, notice?: ToastNotice | null) => {
    addFeed(text, source);
    const popup = notice === undefined ? classifyActivityToast(text, source) : notice;
    if (popup) pushToast(popup);
  }, [addFeed, pushToast]);

  /** Home status pops up in the same stack; ongoing state is sticky
      on the Hello homepage only — richer Listening/Connecting words
      never re-add it in chat or Settings. Outcomes pop up anywhere. */
  const setStatus = useCallback((text: string) => {
    setStatusState(text);
    const popup = classifyStatusToast(text);
    if (popup && (!popup.sticky || onHomepageRef.current)) {
      pushToast(popup);
      if (popup.tone === "error") addFeed(text, "status");
    }
  }, [addFeed, pushToast]);

  /* Settings outcomes use the same stack instead of inline notices.
     The sync code itself is the one exception: it must stay readable
     in place and must never enter Activity history. */
  const announceSettings = useCallback((text: string, source: string) => {
    if (!text || text.startsWith("Your code:")) return;
    const popup = classifyStatusToast(text);
    // Settings outcomes are temporary even if the words look like
    // ongoing homepage status; sticky is homepage state only.
    pushToast(popup && !popup.sticky
      ? popup
      : { key: toastKey(text), text, tone: toastTone(text) });
    addFeed(text, source);
  }, [addFeed, pushToast]);
  const setKeyMsg = useCallback((text: string) => {
    announceSettings(text, "ai-key");
  }, [announceSettings]);
  const setSyncMsg = useCallback((text: string) => {
    setSyncMsgState(text); announceSettings(text, "memory");
  }, [announceSettings]);
  const setCloud24Msg = useCallback((text: string) => {
    setCloud24MsgState(text); announceSettings(text, "cloud");
  }, [announceSettings]);
  const setNotifMsg = useCallback((text: string) => {
    setNotifMsgState(text); announceSettings(text, "notifications");
  }, [announceSettings]);
  const notifyFromSettings = useCallback((notice: ToastNotice, record = true) => {
    pushToast(notice);
    if (record) addFeed(notice.text, "upsy");
  }, [addFeed, pushToast]);

  // One write path for connector state: ref and React state move together, so
  // an async caller reading serversRef after a successful connect cannot see
  // a stale "Not connected" snapshot.
  const replaceServers = useCallback((next: McpServerConfig[]) => {
    serversRef.current = next;
    setServers(next);
  }, []);
  const updateServers = useCallback((updater: (list: McpServerConfig[]) => McpServerConfig[]) => {
    replaceServers(updater(serversRef.current));
  }, [replaceServers]);
  const beginConnectionAttempt = useCallback((serverId: string) => {
    const attempt = (connectionAttemptsRef.current.get(serverId) ?? 0) + 1;
    connectionAttemptsRef.current.set(serverId, attempt);
    return attempt;
  }, []);
  const invalidateConnectionAttempt = useCallback((serverId: string) => {
    beginConnectionAttempt(serverId);
  }, [beginConnectionAttempt]);
  const updateServer = useCallback((id: string, patch: Partial<McpServerConfig>) => {
    const current = serversRef.current.find((x) => x.id === id);
    if (!current) return;
    const identityChanged = (["url", "token", "headers", "proxyUrl"] as const)
      .some((key) => patch[key] !== undefined && patch[key] !== current[key]);
    if (identityChanged || patch.paused === true) {
      invalidateConnectionAttempt(id);
      void disconnectMcp(id);
    }
    updateServers((list) => patchServer(list, id, identityChanged && patch.status === undefined
      ? { ...patch, status: "not-tested", tools: [], note: "Link changed. Connect again." }
      : patch));
  }, [invalidateConnectionAttempt, updateServers]);

  // Backend is server cloud: signed-in connectors are stored encrypted
  // on the server and called through it; the browser drops the token.
  const serverizeConnector = useCallback(async (
    server: McpServerConfig,
  ): Promise<McpServerConfig> => {
    if (server.id === "upsy-mcp" || !githubRef.current?.user) return server;
    // Bottleneck destroyed: every reconnect used to re-POST save and
    // rewrite the whole Blob profile before connecting. Already
    // saved + no fresh secret in the browser = nothing to save.
    const alreadySaved = server.serverSide && !server.token && !server.headers;
    if (alreadySaved) return server;
    if (remoteMcpUrlError(server.url)) return server; // remote MCP only
    try {
      // Deadline: Connect awaits this first, so a hung save must not
      // leave the button dead forever (2027-01-02 functional audit).
      const res = await fetchWithTimeout("/api/connector?action=save", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: server.id, name: server.name, url: server.url,
          token: server.token, headers: server.headers,
          scopes: server.scopes, paused: server.paused, tools: server.tools,
        }),
      }, 15_000);
      if (!res.ok) return server;
    } catch { return server; }
    const stripped = { ...server, token: "", headers: "", serverSide: true };
    updateServers((list) => patchServer(list, server.id,
      { token: "", headers: "", serverSide: true }));
    return stripped;
  }, [updateServers]);

  // Answers, never fire-and-forget: signed in, the connector and its
  // encrypted key live in the server profile, so a swallowed failure
  // left it dispatchable after the row vanished (audit 2027-01-02).
  // Not signed in there is nothing server-side to remove.
  const removeConnectorFromServer = useCallback(async (id: string): Promise<boolean> => {
    if (!githubRef.current?.user) return true;
    return fetchWithTimeout("/api/connector?action=remove", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }, 15_000).then((res) => res.ok).catch(() => false);
  }, []);

  /* Disconnect claims nothing until the server confirms removal:
     the row stays (with Disconnect reachable for a retry) and the
     words say still connected when removal fails or stalls. */
  const disconnectConnector = useCallback(async (server: McpServerConfig): Promise<boolean> => {
    if (disconnectingRef.current.has(server.id)) return false;
    disconnectingRef.current.add(server.id);
    updateServers((list) => patchServer(list, server.id, { note: "Disconnecting…" }));
    try {
      const gone = await removeConnectorFromServer(server.id);
      if (!gone) {
        const words = `Could not disconnect ${server.name}. It is still connected; try again in a moment.`;
        updateServers((list) => patchServer(list, server.id, { note: words }));
        log(words, "mcp");
        return false;
      }
      invalidateConnectionAttempt(server.id);
      void disconnectMcp(server.id);
      updateServers((list) => list.filter((x) => x.id !== server.id));
      log(`${server.name} disconnected.`, "mcp");
      return true;
    } finally {
      disconnectingRef.current.delete(server.id);
    }
  }, [invalidateConnectionAttempt, log, removeConnectorFromServer, updateServers]);

  const clearConnectorAuth = useCallback(async (id: string) => {
    const server = serversRef.current.find((x) => x.id === id);
    if (!server || !githubRef.current?.user) return;
    // Honest: only claim the saved key is gone when the server said
    // so. A failed/hung clear leaves the key on the server, and the
    // person must hear that, not a false "removed".
    const cleared = await fetchWithTimeout("/api/connector?action=save", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: server.id, name: server.name, url: server.url,
        clearAuth: true, scopes: server.scopes,
        paused: server.paused, tools: server.tools,
      }),
    }, 15_000).then((res) => res.ok).catch(() => false);
    if (!cleared) {
      updateServers((list) => patchServer(list, id,
        { note: "Could not remove the saved key. Check your connection and try again." }));
      log(`${server.name}: could not remove the saved key. Try again.`, "mcp");
      return;
    }
    updateServers((list) => patchServer(list, id,
      { token: "", headers: "", status: "not-tested", tools: [],
        note: "Saved key and headers removed. Connect again when ready." }));
    log(`${server.name}: saved key and headers removed.`, "mcp");
  }, [log, updateServers]);

  // Discovered tools must reach the server profile too: background
  // dispatch routes over profile tools, so UI-only tools read as
  // "0 tools" there. Empty token/headers keep the stored secret.
  const persistConnectorTools = useCallback((server: McpServerConfig, tools: McpServerConfig["tools"]) => {
    if (server.id === "upsy-mcp" || !githubRef.current?.user || !tools.length) return;
    void fetchWithTimeout("/api/connector?action=save", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: server.id, name: server.name, url: server.url,
        scopes: server.scopes, paused: server.paused, tools,
      }),
    }, 15_000).catch(() => undefined);
  }, []);

  const testMcp = useCallback(async (
    server: McpServerConfig,
    options: { quiet?: boolean } = {},
  ): Promise<boolean> => {
    const current = await serverizeConnector(
      serversRef.current.find((x) => x.id === server.id) ?? server);
    if (current.paused) {
      if (!options.quiet) log(`${current.name} is paused. Resume to connect.`, "mcp");
      return false;
    }
    const urlError = current.id === "upsy-mcp" ? null : remoteMcpUrlError(current.url);
    const headerError = validateCustomHeaders(current.headers || "");
    if (urlError || headerError) {
      const msg = urlError ?? headerError!;
      updateServers((list) => patchServer(list, current.id,
        { status: "needs-https", note: msg }));
      if (!options.quiet) log(`${current.name}: ${msg}`, "mcp");
      return false;
    }
    const identity = connectorConfigKey(current);
    // One attempt at a time: a second tap/hydration must not invalidate
    // the attempt already running (that kept the pill on Connecting…).
    // Status alone cannot tell: OAuth/sync mark Connecting before starting.
    const flightKey = `${current.id}\n${identity}`;
    if (testInFlightRef.current.has(flightKey)) return false;
    testInFlightRef.current.add(flightKey);
    try {
    const attempt = beginConnectionAttempt(current.id);
    const stillCurrent = () => {
      const live = serversRef.current.find((x) => x.id === current.id);
      return Boolean(live)
        && isLatestConnectionAttempt(connectionAttemptsRef.current, current.id, attempt)
        && connectorConfigKey(live!) === identity;
    };
    updateServers((list) => patchServer(list, current.id, { status: "connecting", note: "Connecting…" }));
    try {
      const tools = await listMcpTools(current);
      // Answered-but-0-actions is not Connected (InstaBox filters
      // tools by key scopes): fail plainly so the key can be fixed.
      if (!tools.length && current.id !== "upsy-mcp") throw new Error(zeroToolsNote(current));
      if (!stillCurrent()) return serversRef.current.find((x) => x.id === current.id)?.status === "connected";
      const live = serversRef.current.find((x) => x.id === current.id)!;
      const merged = tools.map((t) => ({
        ...t,
        allowed: live.tools.find((old) => old.name === t.name)?.allowed ?? t.allowed,
      }));
      updateServers((list) => patchServer(list, current.id, {
        status: "connected",
        tools: merged,
        route: current.route,
        note: tools.length
          ? `Ready — ${tools.length} action${tools.length === 1 ? "" : "s"} found, safe ones on.`
          : "Connected, but no actions found.",
      }));
      persistConnectorTools(current, merged);
      log(`${current.name} connected with ${tools.length} action${tools.length === 1 ? "" : "s"}.`, "mcp",
        { key: "connectors-connected", text: "Connectors connected.", tone: "success" });
      if (!options.quiet) {
        setStatus("Connectors connected.");
        playUiSound("success");
      }
      return true;
    } catch (err) {
      if (!stillCurrent()) return serversRef.current.find((x) => x.id === current.id)?.status === "connected";
      let msg = err instanceof Error ? err.message : "unreachable";
      // Access tokens expire fast (Upsy: 15 minutes). On an auth failure,
      // refresh once and retry before showing any not-connected state.
      if (/auth|token|oauth|401|403|unauthorized|sign-in/i.test(msg)) {
        const fresh = current.id === "upsy-mcp"
          ? null // Upsy refreshes on the server; nothing to renew here.
          : await refreshOAuthToken(current.id).catch(() => null);
        if (fresh && fresh !== current.token) {
          const renewed = { ...current, token: fresh };
          updateServers((list) => patchServer(list, current.id, {
            token: fresh, status: "connecting", note: "Connecting…",
          }));
          try {
            const tools = await listMcpTools(renewed);
            if (!tools.length && renewed.id !== "upsy-mcp") throw new Error(zeroToolsNote(renewed));
            const live = serversRef.current.find((x) => x.id === current.id);
            if (!live || !isLatestConnectionAttempt(connectionAttemptsRef.current, current.id, attempt)) {
              return live?.status === "connected";
            }
            updateServers((list) => patchServer(list, current.id, {
              status: "connected",
              tools: tools.map((t) => ({
                ...t,
                allowed: live.tools.find((old) => old.name === t.name)?.allowed ?? t.allowed,
              })),
              route: renewed.route,
              note: tools.length
                ? `Ready — ${tools.length} action${tools.length === 1 ? "" : "s"} found, safe ones on.`
                : "Connected, but no actions found.",
            }));
            persistConnectorTools(renewed, tools);
            log(`${current.name} reconnected with ${tools.length} action${tools.length === 1 ? "" : "s"}.`, "mcp",
              { key: "connectors-connected", text: "Connectors connected.", tone: "success" });
            return true;
          } catch (retryErr) {
            msg = retryErr instanceof Error ? retryErr.message : msg;
          }
        } else if (current.id === "upsy-mcp") {
          msg = "Upsy sign-in expired. Tap Connect Upsy once.";
          setUpsyConnected(false);
        }
      }
      updateServers((list) => patchServer(list, current.id, {
        status: /HTTPS/.test(msg) ? "needs-https" : "unreachable",
        tools: [],
        note: msg,
      }));
      log(`${current.name}: ${msg}`, "mcp",
        options.quiet && !/sign-in expired/i.test(msg) ? null : undefined);
      if (!options.quiet) playUiSound("error");
      if (/auth|token|oauth|401|403|unauthorized|sign-in/i.test(msg) && current.url) {
        void discoverOAuth(current.url).then((d) => {
          if (d) setOauthReadyIds((ids) => (ids.includes(current.id) ? ids : [...ids, current.id]));
        }).catch(() => {});
      }
      return false;
    }
    } finally {
      testInFlightRef.current.delete(flightKey);
    }
  }, [beginConnectionAttempt, log, persistConnectorTools, serverizeConnector, updateServers]);

  // Upsy lives on the server: ask the server, join as a tokenless
  // same-server connector. The browser never holds an Upsy credential.
  const upsyStatusCacheRef = useRef<{ at: number; connected: boolean } | null>(null);
  const ensureUpsyServer = useCallback(async (): Promise<McpServerConfig | null> => {
    const cached = upsyStatusCacheRef.current;
    let connected = cached && Date.now() - cached.at < 60_000 ? cached.connected : null;
    if (connected === null) {
      const data = await fetchWithTimeout(UPSY_STATUS_PATH, { credentials: "same-origin" }, 10_000)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null) as { connected?: boolean } | null;
      // Transient status failure must never read as disconnected:
      // keep the last known state (or the saved server entry).
      connected = data
        ? Boolean(data.connected)
        : Boolean(cached?.connected
          || serversRef.current.some((x) => x.id === "upsy-mcp"));
      if (data) upsyStatusCacheRef.current = { at: Date.now(), connected };
    }
    setUpsyConnected(connected);
    if (!connected) return null;
    const existing = serversRef.current.find((x) => x.id === "upsy-mcp");
    const candidate: McpServerConfig = existing
      ? { ...existing, url: UPSY_MCP_URL, token: "", headers: "", paused: false }
      : {
        ...newMcpServer(), id: "upsy-mcp", name: "Upsy", url: UPSY_MCP_URL, token: "",
        note: "Your Upsy apps, connected automatically.",
      };
    updateServers((list) => upsertUpsyServer(list, candidate));
    return serversRef.current.find((x) => x.id === "upsy-mcp") ?? null;
  }, [updateServers]);

  const handleUpsyConnectionChange = useCallback((connected: boolean) => {
    upsyStatusCacheRef.current = { at: Date.now(), connected };
    setUpsyConnected(connected);
    if (!connected) {
      invalidateConnectionAttempt("upsy-mcp");
      void disconnectMcp("upsy-mcp");
      updateServers((list) => list.filter((x) => x.id !== "upsy-mcp"));
      return;
    }
    void ensureUpsyServer().then((upsy) => {
      if (upsy && upsy.status !== "connected") void testMcp(upsy, { quiet: true });
    });
  }, [ensureUpsyServer, invalidateConnectionAttempt, testMcp, updateServers]);

  const trackUrl = useCallback((url?: string) => {
    if (url) objectUrlsRef.current.add(url);
  }, []);

  const revokeUrl = useCallback((url?: string) => {
    if (!url) return;
    if (objectUrlsRef.current.delete(url)) {
      URL.revokeObjectURL(url);
    }
  }, []);

  const setFileMessage = useCallback((text: string, isError: boolean) => {
    setFileStatus({ text, isError });
    setStatus(text);
  }, []);

  // Unlock WebAudio strictly on first real user gesture, and track reduced motion.
  useEffect(() => {
    const onFirstGesture = () => unlockUiSounds();
    window.addEventListener("pointerdown", onFirstGesture, { once: true, passive: true, capture: true });
    window.addEventListener("keydown", onFirstGesture, { once: true, passive: true, capture: true });
    // Shade-DS typing sounds for every text field (composer + settings).
    const onTyping = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      const isText = t instanceof HTMLTextAreaElement
        || (t instanceof HTMLInputElement && !["checkbox","radio","file","range","color","submit","button"].includes(t.type));
      if (isText) playTypingUiSound();
    };
    document.addEventListener("input", onTyping, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onFirstGesture, true);
      window.removeEventListener("keydown", onFirstGesture, true);
      document.removeEventListener("input", onTyping);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    setVoiceListening(liveState === "live" || demoListening);
  }, [liveState, demoListening]);
  useEffect(() => () => setVoiceListening(false), []);

  const pushMessage = useCallback((
    role: "user" | "assistant", raw: string,
    msgAttachments?: AttachmentMeta[], rawOutputs?: unknown,
  ) => {
    const text = raw.trim();
    const outputs = sanitizeOutputs(rawOutputs);
    if (!text && (!msgAttachments || msgAttachments.length === 0) && !outputs.length) return;
    const nowMs = Date.now();
    // Sync/persistence keeps meta only (bytes stay this session,
    // like attachment previews): past chats show what was shown.
    const meta: AttachmentMeta[] | undefined = msgAttachments ?? (outputs.length
      ? outputs.map((o) => ({
        name: o.name ?? (o.kind === "image" ? "Screenshot" : o.kind),
        size: o.src.startsWith("data:") ? Math.floor(o.src.length * 0.75) : 0,
        kind: o.kind === "file" ? "doc" as const : o.kind,
        note: "Shown in chat",
      }))
      : undefined);
    const msg: ChatMsg = {
      id: msgIdRef.current++, uid: newThreadMessageId(),
      chatId: activeChatRef.current, role, text,
      attachments: meta, outputs: outputs.length ? outputs : undefined,
      createdAt: nowMs, updatedAt: nowMs, deviceId: deviceId(),
    };
    threadDirtyRef.current = true;
    setMessages((prev) => [...prev, msg]);
    setThreadVersion((v) => v + 1);
  }, []);

  /** Demo-mode voice only (no key). With a key, Gemini Live speaks.
      Ongoing status ("Listening…") is the homepage popup, never a
      chat message — starting voice on the Hello homepage must not
      turn it into the chat page (Shifat 19:13). Real answers chat. */
  const speakDemo = useCallback((text: string) => {
    setAgentText("");
    if (classifyStatusToast(text)?.sticky) setStatus(text);
    else {
      setStatusState(text);
      pushMessage("assistant", text);
    }
    try {
      window.speechSynthesis?.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.02;
      window.speechSynthesis?.speak(utterance);
    } catch { /* text status still shows */ }
  }, [pushMessage, setStatus]);
  const speakDemoRef = useRef(speakDemo);
  speakDemoRef.current = speakDemo;

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    const BASE_H = 56;
    const MAX_H = 152;
    // Measure at base height with the CSS height morph disabled, then
    // restore it so the composer grows/shrinks smoothly line by line
    // (ancestors/siblings follow in flow) instead of jumpcutting.
    const prevTransition = el.style.transition;
    el.style.transition = "none";
    el.style.height = `${BASE_H}px`;
    const scrollH = typed ? el.scrollHeight : BASE_H;
    const nextH = Math.min(Math.max(scrollH, BASE_H), MAX_H);
    void el.offsetHeight;
    el.style.transition = prevTransition;
    el.style.height = `${nextH}px`;
    if (!typed) {
      el.style.overflowY = "hidden";
      setComposerOverflow(false);
      return;
    }
    const isOverflow = scrollH > MAX_H;
    el.style.overflowY = isOverflow ? "auto" : "hidden";
    setComposerOverflow(isOverflow);
  }, [typed, route.page]);

  useEffect(() => {
    if (messages.length > 0 || pending) {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [messages.length, pending]);

  useEffect(() => {
    registerServiceWorker(() => setUpdateReady(true));
    window.setTimeout(() => { void loadSettings(); }, 500);
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvent(e as InstallPromptEvent); };
    const onInstalled = () => {
      setInstalled(true); setInstallEvent(null);
      log("Starfall installed.", "install");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    void loadMemory().then((state) => {
      setMemory(state);
      log(`Memory ready: ${visibleRecords(state.records).length} saved, ${state.schedules.filter((x) => !x.deleted && x.enabled).length} scheduled.`, "memory");
    });
    void loadSyncSecret().then((code) => setHasSyncCode(Boolean(code)));
    void ensureKeyLoaded();
    // Auto-setup: nobody taps Connect after reload. Saved connectors and a
    // signed-in Upsy reconnect themselves; tools refresh in background.
    // Hydration merges into live state instead of replacing it: a manual or
    // OAuth success that lands while the vault loads must stay Connected.
    void (async () => {
      let loaded: McpServerConfig[] = MCP_PRESETS.map((preset) => newMcpServer(preset));
      try {
        const raw = await loadSecret("mcp-servers");
        const saved = raw ? JSON.parse(raw) as McpServerConfig[] : null;
        if (Array.isArray(saved) && saved.length) {
          loaded = saved.map((x) => ({ ...x, status: "not-tested" as const, tools: x.tools ?? [] }));
        }
      } catch { /* corrupted config ignored */ }
      // Zero split: purge any legacy client-side Upsy credential; the
      // server grant is the only Upsy connection now.
      void removeSecret("upsy-api-key").catch(() => undefined);
      void removeSecret("upsy-oauth-token").catch(() => undefined);
      void clearOAuthTokens("upsy").catch(() => undefined);
      let list = mergeLoadedServers(serversRef.current, loaded);
      const upsyStatus = await fetchWithTimeout(UPSY_STATUS_PATH, { credentials: "same-origin" }, 10_000)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null) as { connected?: boolean } | null;
      if (upsyStatus?.connected) {
        const existing = list.find((x) => x.id === "upsy-mcp");
        const candidate: McpServerConfig = existing
          ? { ...existing, url: UPSY_MCP_URL, token: "", headers: "", paused: false }
          : { ...newMcpServer(), id: "upsy-mcp", name: "Upsy", url: UPSY_MCP_URL, token: "",
              note: "Your Upsy apps, connected automatically." };
        list = upsertUpsyServer(list, candidate);
        setUpsyConnected(true);
      } else if (upsyStatus) {
        list = list.filter((x) => x.id !== "upsy-mcp");
        setUpsyConnected(false);
      } // status unreachable: keep saved Upsy entry, never wipe on a blip
      const unified = unifyServers(list, (preset) => newMcpServer(preset));
      replaceServers(unified);
      serversHydratedRef.current = true;
      // Bounded fanout: Upsy first, then 3 at a time — a weak phone
      // must not stampede every connector + SDK connect at once.
      // Reconnect from the deduped list: duplicates must not each
      // fire a connect attempt (2026-12-25 InstaBox 4x screenshot).
      const reconnectList = unified
        .filter((server) => server.url && !server.paused
          && (server.status !== "connected" || connectedWithoutTools(server))
          && !needsKeyBeforeConnect(server))
        .sort((a, b) => Number(b.id === "upsy-mcp") - Number(a.id === "upsy-mcp"));
      void mapPool(reconnectList, 3,
        async (server) => { await testMcp(server, { quiet: true }); });
    })();
    void completeOAuthIfReturning().then(async (result) => {
      if (!result) return;
      if (result.serverId === "upsy") {
        // Legacy client OAuth return: Upsy is server-side now, discard.
        void clearOAuthTokens("upsy").catch(() => undefined);
        return;
      }
      const target = serversRef.current.find((x) => x.id === result.serverId);
      if (!target) {
        log("Signed in, but that connector is no longer in the list.", "mcp");
        return;
      }
      // Mark Connecting immediately. If saved URL has not hydrated yet,
      // mergeLoadedServers preserves this token/state and startup reconnects.
      updateServers((list) => patchServer(list, result.serverId, {
        token: result.token,
        status: "connecting",
        note: "Connecting…",
      }));
      log("Signed in and saved safely on this device. Connecting automatically…", "mcp");
      const signed = serversRef.current.find((x) => x.id === result.serverId);
      if (signed?.url) {
        const ok = await testMcp(signed, { quiet: true });
        // Resume-after-connect: carry on with the request typed when
        // sign-in started, once, only if this connector connected.
        if (ok) {
          const intent = takePendingIntent(window.localStorage, result.serverId, Date.now());
          if (intent) { log("Connected. Carrying on with your request.", "mcp"); sendPromptRef.current(intent); }
        }
      }
    }).catch((err) => log(err instanceof Error ? err.message : "Sign-in failed.", "mcp"));
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      liveRef.current?.close();
      for (const url of objectUrlsRef.current) URL.revokeObjectURL(url);
      objectUrlsRef.current.clear();
    };
  }, [ensureKeyLoaded, ensureUpsyServer, log, replaceServers, testMcp, updateServers]);

  useEffect(() => {
    if (!updateReady) return;
    addFeed("Update ready.", "install");
    pushToast({
      key: "update-ready", text: "Update ready.", tone: "neutral",
      actionLabel: "Refresh", onAction: () => window.location.reload(),
    });
  }, [addFeed, pushToast, updateReady]);

  useEffect(() => {
    const resolved = applyShadeTokens(document.documentElement, themeMode);
    setResolvedTheme(resolved);
    try { window.localStorage.setItem(STORAGE_KEYS.themeMode, themeMode); } catch { /* ignore */ }
    if (themeMode !== "system") return;
    return subscribeSystemShadeTheme(() => {
      setResolvedTheme(applyShadeTokens(document.documentElement, "system"));
    });
  }, [themeMode]);

  const toolCandidates = useCallback((): DispatchCandidate[] =>
    dedupeCandidates([
      ...candidatesFromServers(serversRef.current),
      ...nestedCandidatesRef.current,
    ]), []);

  /**
   * Executor core. Live 1 calls tools (native typed calls for the core
   * set, propose_action for the long tail); local router chooses.
   * Scope/allowlist re-check + destructive spoken-yes
   * gate apply here as defense in depth before any MCP execution.
   */
  const gateAndRun = useCallback(async (
    serverId: string, toolName: string, args: Record<string, unknown>, why: string,
  ): Promise<Record<string, unknown>> => {
    const server = serversRef.current.find((s) => s.id === serverId);
    if (!server) return { error: "That connector is not connected anymore." };
    const tool = server.tools.find((t) => t.name === toolName);
    if (server.paused) return { error: `${server.name} is paused, so nothing ran.` };
    if (!tool?.allowed) {
      log(`Blocked, action off: ${server.name} (${toolName.replaceAll("_", " ")})`, "trust-gate");
      return { error: "That action is turned off, so Starfall stopped it." };
    }
    const confirmed = args._starfall_confirmed === true;
    const cleanArgs = { ...args };
    delete cleanArgs._starfall_confirmed;
    const nestedTool = toolName === "app_call" && typeof args.tool === "string" ? args.tool : "";
    const destructiveCall = isDestructive(tool.scope)
      || (nestedTool !== "" && (isDestructive(inferScope(nestedTool)) || /reply|type/i.test(nestedTool)));
    if (destructiveCall) {
      const matchesPending = pendingRef.current
        && pendingRef.current.server.id === server.id
        && pendingRef.current.tool === toolName
        && argsKey(pendingRef.current.args) === argsKey(cleanArgs);
      if (!confirmed || !matchesPending) {
        captureConfirmReturn(confirmReturnRef);
        setPending({ server, tool: toolName, args: cleanArgs, why });
        log(`Waiting for your yes: ${server.name} (${toolName.replaceAll("_", " ")})`, "trust-gate");
        return {
          needs_confirmation: true,
          message: `Just to be safe: ${why} — should I go ahead?`,
        };
      }
      setPending(null);
    }
    try {
      const { text: result, outputs } = await callMcpToolWithOutputs(server, toolName, cleanArgs);
      log(`${server.name} · ${toolName.replaceAll("_", " ")}: ${result.slice(0, 300)}`, "mcp");
      return { result: result.slice(0, 2000), ...(outputs.length ? { outputs } : {}) };
    } catch (err) {
      // Never leak raw connector wording to speech, popups or activity.
      const plain = plainToolError(err);
      log(`${server.name} · ${toolName.replaceAll("_", " ")} failed (${plain.kind})`, "mcp");
      return { error: plain.message, errorKind: plain.kind };
    }
  }, [log]);
  executeToolRef.current = gateAndRun;

  /** Dispatcher progress → activity trail + Live speaks briefly. */
  const onDispatchEvent = useCallback((e: { stage: string; message: string; latencyMs: number; speak?: string }) => {
    const terminal = ["done", "blocked", "queued", "needs_confirm", "cancelled"].includes(e.stage);
    const popupText = e.speak || e.message;
    log(e.message, "starfall", terminal
      ? { key: `dispatch-${e.stage}`, text: popupText, tone: toastTone(popupText) }
      : null);
    if (e.speak && liveRef.current?.isOpen) {
      liveRef.current.sendText(
        `(Progress update from the tool executor: ${e.speak} Say it briefly and warmly, then keep listening. Do not claim more than this.)`);
    } else if (e.speak && terminal) {
      setStatusState(e.speak);
    }
    if (e.stage === "tool_started") setBusy(true);
    if (["done", "blocked", "queued", "needs_confirm", "waiting", "cancelled"].includes(e.stage)) setBusy(false);
  }, [log]);

  /**
   * Full-server law: signed-in routing/discovery/execution runs on
   * Starfall's server (api/connector?action=dispatch), never in the
   * browser. Browser is mic/speaker/render/input/cache only. Guest
   * demo keeps the local dispatcher, honestly labelled in docs/UI.
   */
  const serverDispatch = useCallback(async (
    text: string,
    opts: {
      suggestedTool?: string;
      args?: Record<string, unknown>;
      confirmed?: boolean;
      chooseOnly?: boolean;
    } = {},
  ): Promise<Record<string, unknown>> => {
    try {
      // Generous deadline: dispatch includes real MCP tool execution
      // (server caps its own calls at 55s), but never hang forever.
      const res = await fetchWithTimeout(
        `/api/connector?action=${opts.chooseOnly ? "choose" : "dispatch"}`, {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text, suggestedTool: opts.suggestedTool,
            args: opts.args, confirmed: opts.confirmed,
          }),
        }, 60_000);
      const data = await res.json().catch(() => null) as
        Record<string, unknown> | null;
      if (!res.ok || !data) {
        return { error: "Starfall's server could not run that right now. Nothing ran." };
      }
      return data;
    } catch {
      // Stall/offline: the request may have reached the server, so
      // never claim nothing ran — say so plainly before any retry.
      return { error: "That took too long and Starfall could not confirm whether it ran. Check before trying again." };
    }
  }, []);

  const getDispatcher = useCallback((): Dispatcher => {
    if (!dispatcherRef.current) {
      dispatcherRef.current = new Dispatcher({
        candidates: toolCandidates,
        executeTool: (c, args, why) => executeToolRef.current(c.serverId, c.nested?.via ?? c.tool, args, why),
        executeInternal: (action, intent) => executeInternalRef.current(action, intent),
        onEvent: onDispatchEvent,
        onDiscovered: (discovered) => {
          nestedCandidatesRef.current = discovered;
          setNestedCandidates(discovered);
          queueCloudSyncRef.current(["memory"]);
        },
      });
    }
    return dispatcherRef.current;
  }, [onDispatchEvent, toolCandidates]);

  /**
   * Exact sequence: Live hears and replies (never blocks) while the
   * deterministic router chooses from discovered tools. The chosen
   * schema is injected back to Live, Live emits execute_chosen (or a
   * native core call) with typed arguments, and the executor validates
   * schema/permissions/spoken-yes before MCP execution.
   */
  const shownOutputsRef = useRef(new Set<string>());
  /** Tool media lands in chat once; Live only hears words about it. */
  const showOutputs = useCallback((raw: unknown) => {
    const outputs = sanitizeOutputs(raw);
    if (!outputs.length) return;
    const key = outputs.map((o) => `${o.kind}:${o.src.length}:${o.src.slice(0, 64)}`).join("|");
    if (shownOutputsRef.current.has(key)) return;
    shownOutputsRef.current.add(key);
    pushMessage("assistant", "Here it is.", undefined, outputs);
  }, [pushMessage]);

  const handleLiveToolCall = useCallback(async (call: LiveToolCall): Promise<Record<string, unknown>> => {
    const heard = userTextRef.current.trim();
    if (call.name === "execute_chosen") {
      const tool = String(call.args.tool ?? "");
      let chosenArgs: Record<string, unknown> = {};
      if (call.args.arguments && typeof call.args.arguments === "object") {
        chosenArgs = call.args.arguments as Record<string, unknown>;
      } else if (typeof call.args.arguments === "string") {
        try { chosenArgs = JSON.parse(call.args.arguments) as Record<string, unknown>; }
        catch { chosenArgs = {}; }
      }
      if (!tool) return { error: "No tool was chosen. Nothing ran." };
      if (githubRef.current?.user && !tool.startsWith("internal_")) {
        // Signed-in execution is server-side, full stop.
        const confirmed = chosenArgs._starfall_confirmed === true;
        const cleanArgs = { ...chosenArgs };
        delete cleanArgs._starfall_confirmed;
        const out = await serverDispatch(heard || tool.replaceAll("_", " "), {
          suggestedTool: tool, args: cleanArgs, confirmed,
        });
        if (out.kind === "done") { showOutputs(out.outputs); return { status: "done", result: out.result }; }
        if (out.kind === "needs_confirmation") {
          return { status: "needs_confirmation", question: out.question,
            instruction: "Ask for a spoken yes. If yes, call execute_chosen again with _starfall_confirmed true in arguments." };
        }
        return { error: out.question ?? out.error ?? "That did not run." };
      }
      const local = await getDispatcher().runLiveToolCall(tool, chosenArgs, heard || tool.replaceAll("_", " "));
      showOutputs(local.outputs);
      const { outputs: _shown, ...forLive } = local;
      return forLive;
    }
    if (call.name !== "propose_action") {
      if (/^(stop|cancel|never mind)\b/i.test(heard)) getDispatcher().cancelAll();
      if (githubRef.current?.user && !call.name.startsWith("internal_")) {
        const out = await serverDispatch(heard || call.name.replaceAll("_", " "), {
          suggestedTool: call.name, args: call.args ?? {},
        });
        if (out.kind === "done") { showOutputs(out.outputs); return { status: "done", result: out.result }; }
        if (out.kind === "needs_confirmation") {
          return { status: "needs_confirmation", question: out.question };
        }
        return { error: out.question ?? out.error ?? "That did not run." };
      }
      const local = await getDispatcher().runLiveToolCall(
        call.name, call.args ?? {}, heard || call.name.replaceAll("_", " "));
      showOutputs(local.outputs);
      const { outputs: _shown, ...forLive } = local;
      return forLive;
    }
    const args = call.args as Record<string, string>;
    const text = String(args.intent ?? "").trim();
    if (!text) return { error: "I did not catch that. Could you say it again?" };
    if (/^(stop|cancel|never mind)\b/i.test(text)) getDispatcher().cancelAll();
    let toolArgs: Record<string, unknown> = {};
    if (args.args_json) {
      try { toolArgs = JSON.parse(args.args_json) as Record<string, unknown>; }
      catch { toolArgs = {}; }
    }
    // one-shot (latency, 2026-12-22): signed-in propose executes in
    // ONE server trip — router + planner + MCP — instead of choose ->
    // second Live turn -> execute_chosen -> dispatch again. Destructive
    // still parks for spoken yes; Live re-proposes with confirmed.
    if (githubRef.current?.user && !String(args.suggested_tool ?? "").startsWith("internal_")) {
      const out = await serverDispatch(text, {
        suggestedTool: args.suggested_tool, args: toolArgs,
        confirmed: (args as Record<string, unknown>).confirmed === true || args.confirmed === "true",
      });
      if (out.kind === "done") {
        showOutputs(out.outputs);
        return { status: "done", result: out.result };
      }
      if (out.kind === "needs_confirmation") {
        return { status: "needs_confirmation", question: out.question,
          instruction: "Ask for a spoken yes. If yes, call propose_action again with the same intent and confirmed true." };
      }
      if (out.kind !== "none") {
        return { status: "needs_detail",
          question: String(out.question ?? "Could you tell me a little more?"),
          instruction: "Ask that one short question warmly, then keep listening. Nothing ran." };
      }
      // No connector tool routed: Starfall's own controls run locally.
    }
    const local = await getDispatcher().run({
      text, suggestedTool: args.suggested_tool, args: toolArgs,
      kind: args.kind, source: "live", heardAt: Date.now(),
    });
    showOutputs((local as Record<string, unknown>).outputs);
    const { outputs: _shown2, ...forLive2 } = local as Record<string, unknown>;
    if (forLive2.needs_clarification) {
      return { status: "needs_detail", question: forLive2.question,
        instruction: "Ask that one short question warmly, then keep listening. Nothing ran." };
    }
    return forLive2;
  }, [getDispatcher, serverDispatch, showOutputs]);

  /* ---- Memory + schedules ---- */
  const applyMemory = useCallback((state: MemoryState) => {
    setMemory(state);
    memoryRef.current = state;
  }, []);

  // One honest account-delete path for Settings + voice (audit
  // 2027-01-02): the cloud DELETE lands first; if the local cloud-off
  // save then fails, the old code showed the raw storage error (reads
  // as "delete failed") and left cloud ON, so the next sync
  // re-uploaded and resurrected the deleted data. Now cloud goes off
  // in-session before the thread clears (no resurrection upload), and
  // a failed local save is spoken as the partial it is. A failed
  // DELETE throws before anything local changes.
  const deleteAccountHonest = useCallback(async (): Promise<string> => {
    await deleteAccountData();
    const cur = memoryRef.current;
    let saved = true;
    if (cur) {
      const off = await saveCloudOffAfterAccountDelete({
        ...cur.settings, cloudEnabled: false, cloudMemoryExplicitOff: true,
        cloud24: false, scheduling24ExplicitOff: true,
      });
      saved = off.saved;
      applyMemory(off.state);
    }
    clearLocalThread();
    log("Account cloud data deleted by you.", "account");
    return saved
      ? "Cloud data deleted. Local memory stays."
      : "Cloud data deleted. Local memory stays. Starfall could not save the cloud-off setting on this device just now, so cloud is off for now; reopening may sync again, so delete once more then if needed.";
  }, [applyMemory, clearLocalThread, log]);

  /**
   * Auto sync 24/7 — nobody taps Sync. Every change enqueues a job in
   * the persisted offline queue and the engine (below) drains it:
   * memory/account/connectors/schedules, automation profile, and the
   * optional other-app memory. Retries back off automatically.
   */
  const queueCloudSync = useCallback((kinds: SyncJobKind[] = ["memory", "automation", "mcp-memory"]) => {
    const state = memoryRef.current;
    if (state?.settings.cloudMemoryExplicitOff && kinds.length === 1 && kinds[0] === "memory") return;
    syncFenceRef.current.bump();
    for (const kind of kinds) enqueueSync(kind);
    void registerBackgroundSync();
    if (cloudTimerRef.current) window.clearTimeout(cloudTimerRef.current);
    cloudTimerRef.current = window.setTimeout(() => {
      void runAutoSyncRef.current("change");
    }, 800);
  }, []);

  // Thread persists locally on every change and auto-syncs to the
  // account's Durable Object SQLite vault through the same engine — no Sync tap.
  useEffect(() => {
    saveThreadLocal(threadAccountRef.current, currentThreadAll());
    if (threadDirtyRef.current) {
      threadDirtyRef.current = false;
      queueCloudSync(["memory"]);
    }
  }, [messages, currentThreadAll, queueCloudSync]);

  const touchMemory = useCallback((state: MemoryState) => {
    applyMemory(state);
    queueCloudSync();
    // Background memory optimization: deterministic dedupe/importance
    // first, Decision 2 only for ambiguous duplicate pairs. Debounced,
    // capped, async — saving/recalling never waits on it, and failure
    // leaves memory untouched.
    if (memoryOptimizeTimerRef.current) window.clearTimeout(memoryOptimizeTimerRef.current);
    memoryOptimizeTimerRef.current = window.setTimeout(() => {
      if (memoryOptimizingRef.current) return;
      const current = memoryRef.current;
      if (!current?.settings.enabled) return;
      memoryOptimizingRef.current = true;
      void (async () => {
        try {
          const first = optimizeMemoryDeterministic(current.records);
          let records = first.records;
          let removed = first.removedDuplicates;
          if (first.ambiguousPairs.length && keyRef.current) {
            const classified = await classifyAmbiguousMemories(
              records, first.ambiguousPairs.slice(0, 4), async (pairs) => {
                const verdicts = new Map<string, "duplicate" | "update" | "keep_both">();
                for (const pair of pairs) {
                  const verdict = await decideDirect({
                    candidates: ["duplicate", "update", "keep_both"],
                    candidateDescriptions: {
                      duplicate: "Same fact stated twice; older copy can be removed",
                      update: "Newer fact replaces older fact; older copy can be removed",
                      keep_both: "Different facts; keep both",
                    },
                    contextText: `${memoryFirstContext(pair.newer.text, "decision").combined}\nBackground memory duplicate classification only.`,
                    state: {
                      gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
                      mouth: { open: 0, smile: 0, speaking: false },
                      voice: { transcript: `Older: ${pair.older.text.slice(0, 160)}\nNewer: ${pair.newer.text.slice(0, 160)}`, isFinal: true, msSinceSpeechEnd: 0 },
                      screen: { openApp: "starfall-memory-optimizer", scrollMode: false, recentActions: [] },
                      trigger: "memory_background",
                    },
                  }, keyRef.current ?? undefined);
                  if (verdict.source === "gemini-decision-2" && verdict.confidence >= 0.75
                    && ["duplicate", "update", "keep_both"].includes(verdict.action)) {
                    verdicts.set(`${pair.older.id}:${pair.newer.id}`,
                      verdict.action as "duplicate" | "update" | "keep_both");
                  }
                }
                return verdicts;
              });
            records = classified.records;
            removed += classified.removed;
          }
          const changed = JSON.stringify(records) !== JSON.stringify(current.records);
          if (changed && memoryRef.current === current) {
            const next = await replaceMemoryState({ ...current, records });
            applyMemory(next);
            queueCloudSync();
            if (removed) log(`Memory tidy: removed ${removed} duplicate${removed === 1 ? "" : "s"} in the background.`, "memory");
          }
        } catch { /* background only; memory stays as saved */ }
        finally { memoryOptimizingRef.current = false; }
      })();
    }, 5_000);
  }, [applyMemory, log, queueCloudSync]);

  // Memory/schedule intent is deterministic (extractDurableFact /
  // parseScheduleWords). Decision 2 never gates saving; it may only
  // classify duplicates/importance later in the background.

  const saveFact = useCallback(async (
    kind: MemoryKind, text: string, source: "you said" | "starfall" = "you said",
  ): Promise<string> => {
    const state = memoryRef.current;
    if (!state?.settings.enabled) return "Memory is off, so I did not save that.";
    let result;
    try {
      result = await addMemory(kind, text, source, 0.9, { sourceChatId: activeChatRef.current });
    } catch {
      // Write failed (storage full/busy): every caller — Add form,
      // voice remember, typed remember — gets plain honest words
      // instead of silence or an unhandled rejection, and the Add
      // form keeps the typed text for a one-tap retry.
      return "Starfall could not save that just now. It is not remembered yet; try again in a moment.";
    }
    touchMemory(result.state);
    if (!result.record) return result.reason ?? "I could not save that.";
    setLastSavedId(result.record.id);
    const savedId = result.record.id;
    log(`I will remember that: ${result.record.text}`, "memory", {
      key: "memory-saved",
      text: `I will remember that: ${result.record.text}`,
      tone: "success",
      actionLabel: "Undo",
      onAction: () => {
        void deleteMemory(savedId).then((state) => {
          touchMemory(state);
          setLastSavedId(null);
          log("Forgot that.", "memory");
        }).catch(() => {
          announceSettings("Starfall could not forget that just now. It is still saved; forget it in Settings > Memory.", "memory");
          playUiSound("error");
        });
      },
    });
    return `I will remember that: ${result.record.text}`;
  }, [log, touchMemory, announceSettings]);

  // Edit save: a refusal (secret-looking text) keeps the editor open
  // with the plain reason and the typed text intact, instead of
  // closing like it saved. Same reasons as Add (addMemory).
  const saveEditMemory = useCallback(async (id: string): Promise<boolean> => {
    let result;
    try {
      result = await updateMemory(id, editMemText);
    } catch {
      // Write failed (storage full/busy): editor stays open, typed
      // text intact, plain reason — never close like it saved.
      setEditMemMsg("Starfall could not save that edit just now. Your words are still here; try again in a moment.");
      playUiSound("error");
      return false;
    }
    touchMemory(result.state);
    if (!result.record) {
      setEditMemMsg(result.reason ?? "I could not save that.");
      playUiSound("error");
      return false;
    }
    setEditMemMsg("");
    setEditMemId(null);
    return true;
  }, [editMemText, touchMemory]);

  // Add save: same refusal rule as Edit. A refusal (secret-looking
  // text, memory off) keeps the typed text and shows the plain
  // reason, instead of clearing the field like it saved.
  const saveNewMemory = useCallback(async (): Promise<boolean> => {
    if (!newMemText.trim()) return false;
    const msg = await saveFact(newMemKind, newMemText);
    if (msg.startsWith("I will remember")) {
      setNewMemText("");
      setNewMemMsg("");
      playUiSound("success");
      return true;
    } else {
      setNewMemMsg(msg);
      playUiSound("error");
      return false;
    }
  }, [newMemKind, newMemText, saveFact]);

  const notify = useCallback((title: string, body: string) => {
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        void navigator.serviceWorker?.ready
          .then((reg) => reg.showNotification(title, { body, icon: "/icons/icon-192.png" }))
          .catch(() => new Notification(title, { body }));
      }
    } catch { /* feed + voice still carry it */ }
  }, []);

  const persistSchedules = useCallback(async (schedules: ScheduleRecord[]) => {
    touchMemory(await saveSchedules(schedules));
  }, [touchMemory]);

  const upsertSchedule = useCallback(async (schedule: ScheduleRecord) => {
    const state = memoryRef.current;
    if (!state) return;
    // An update keeps its place: Pause/Trusted/Snooze/Always-on on a
    // row must not jump that row to the top under the person. Only a
    // brand-new schedule lands first. Undo-delete restores in place.
    const exists = state.schedules.some((x) => x.id === schedule.id);
    await persistSchedules(exists
      ? state.schedules.map((x) => (x.id === schedule.id ? schedule : x))
      : [schedule, ...state.schedules]);
  }, [persistSchedules]);

  const announceDeletedSchedule = useCallback((schedule: ScheduleRecord) => {
    log(`Deleted schedule: ${schedule.title}.`, "schedule", {
      key: "schedule-deleted",
      text: `Deleted “${schedule.title}”`,
      tone: "neutral",
      actionLabel: "Undo",
      onAction: () => {
        // Restored only once the write lands; a failed write says so
        // plainly instead of claiming a restore that never happened.
        void upsertSchedule({ ...schedule, deleted: false, updatedAt: Date.now() })
          .then(() => log(`Restored schedule: ${schedule.title}.`, "schedule"))
          .catch(() => announceSettings(
            "Starfall could not restore that schedule just now. It is still deleted; try again in a moment.",
            "schedules"));
      },
    });
  }, [log, upsertSchedule, announceSettings]);

  /* Settings schedule row actions (pause, snooze, trusted, always-on):
     the on-device write can fail (storage full/busy on a weak phone),
     and persist() restores the cache, so without words the tap looks
     dead and a safety toggle like Trusted silently never changes. */
  const updateScheduleFromSettings = useCallback((schedule: ScheduleRecord) => {
    void upsertSchedule(schedule).catch(() => announceSettings(
      "Starfall could not change that schedule just now. It is unchanged; try again in a moment.",
      "schedules"));
  }, [upsertSchedule, announceSettings]);

  /* Delete claims nothing until the write lands (settings + voice). */
  const deleteScheduleHonest = useCallback(async (schedule: ScheduleRecord): Promise<boolean> => {
    try {
      await upsertSchedule({ ...schedule, deleted: true, enabled: false, updatedAt: Date.now() });
    } catch {
      announceSettings(
        "Starfall could not delete that schedule just now. It is still scheduled; try again in a moment.",
        "schedules");
      return false;
    }
    announceDeletedSchedule(schedule);
    return true;
  }, [upsertSchedule, announceDeletedSchedule, announceSettings]);

  const createScheduleFromWords = useCallback(async (words: string): Promise<string> => {
    const parsed = parseScheduleWords(words);
    if (!parsed) return "I need a time for that — like tomorrow 7pm, or every weekday 9am.";
    const schedule = makeSchedule(parsed);
    await upsertSchedule(schedule);
    // One semantic key for this one event: the Settings caller logs the
    // returned "Done. …" words too, and that second notice must replace
    // this pill in place, never stack a duplicate success pill under it.
    const setText = `Schedule set: ${describeSchedule(schedule)}`;
    log(setText, "schedule", { key: "schedule-set", text: setText, tone: "success" });
    return `Done. ${describeSchedule(schedule)}.`;
  }, [log, upsertSchedule]);

  // Settings Add (button + Enter share this): words clear only when
  // a schedule was really added; a refusal keeps them for editing
  // and returns false so the button never flashes "Added".
  const submitScheduleWords = useCallback(async (words: string): Promise<boolean> => {
    try {
      const msg = await createScheduleFromWords(words);
      // Success shares createScheduleFromWords' "schedule-set" key, so
      // one add shows one pill; a refusal still gets its own notice.
      log(msg, "schedule", msg.startsWith("Done.")
        ? { key: "schedule-set", text: msg, tone: "success" }
        : undefined);
      if (!msg.startsWith("Done.")) return false;
      setSchedWords("");
      return true;
    } catch {
      log("I could not add that schedule. Try again in a moment.", "schedule");
      return false;
    }
  }, [createScheduleFromWords, log]);

  /** Run one schedule action through the same trust path as voice. */
  const runSchedule = useCallback(async (schedule: ScheduleRecord, confirmed = false) => {
    if (runningSchedRef.current.has(schedule.id)) return;
    const risky = /\b(send|delete|pay|buy|transfer|post|publish)\b/i.test(schedule.actionText);
    if (risky && !schedule.trusted && !confirmed) {
      captureConfirmReturn(schedConfirmReturnRef);
      schedConfirmIdRef.current = schedule.id;
      setPendingSchedRun(schedule);
      const msg = `Schedule time: ${schedule.actionText}. It can send or delete, so I need your yes first.`;
      log(msg, "schedule");
      notify("Starfall needs your yes", msg);
      if (liveState === "live") liveRef.current?.sendText(`(Schedule due: "${schedule.actionText}". Ask the person plainly if you should go ahead, and wait.)`);
      else speakDemoRef.current(msg);
      return;
    }
    runningSchedRef.current.add(schedule.id);
    try {
      const nowMs = Date.now();
      const updated: ScheduleRecord = {
        ...schedule, lastRunAt: nowMs, updatedAt: nowMs,
        nextRunAt: schedule.kind === "time" ? computeNextRun(schedule, new Date(nowMs + 1000)) : null,
        enabled: schedule.recurrence === "once" && schedule.kind === "time" ? false : schedule.enabled,
      };
      await upsertSchedule(updated);
      log(`Schedule ran: ${describeSchedule(schedule)}`, "schedule");
      notify("Starfall", schedule.actionText);
      const isReminder = /^remind|^call\b|^take\b|^drink\b/i.test(schedule.actionText)
        || !/^(open|scroll|click|tap|send|type|search|play)\b/i.test(schedule.actionText);
      if (isReminder) {
        if (liveState === "live") {
          liveRef.current?.sendText(`(Reminder due now: "${schedule.actionText}". Tell the person warmly, briefly.)`);
        } else speakDemoRef.current(`Reminder: ${schedule.actionText}.`);
      } else {
        // Same deterministic dispatcher lane as voice — parallel to Live.
        getDispatcher().dispatch({
          text: schedule.actionText, source: "schedule", heardAt: Date.now(),
        });
      }
    } finally {
      runningSchedRef.current.delete(schedule.id);
    }
  }, [getDispatcher, liveState, log, notify, upsertSchedule]);
  const runScheduleRef = useRef(runSchedule);
  runScheduleRef.current = runSchedule;

  /** Internal actions executed by the dispatcher (memory/schedule/confirm/cancel). */
  const executeInternal = useCallback(async (
    action: string, intent: DispatchIntent,
  ): Promise<Record<string, unknown>> => {
    const state = memoryRef.current;
    const text = intent.text;
    if (action === "internal_cancel") {
      setPending(null);
      pendingInternalRef.current = null;
      getDispatcher().cancelAll();
      return { result: "Okay, cancelled." };
    }
    if (action === "internal_confirm") {
      const parked = pendingInternalRef.current;
      if (parked) {
        pendingInternalRef.current = null;
        return executeInternalRef.current(parked.action, {
          ...parked.intent, args: { ...(parked.intent.args ?? {}), _confirmed: true },
        });
      }
      const call = pendingRef.current;
      if (!call) return { result: "Nothing is waiting for a yes right now." };
      const outcome = await gateAndRun(call.server.id, call.tool,
        { ...call.args, _starfall_confirmed: true }, call.why);
      return outcome.error ? outcome : { result: "Done." };
    }
    if (!state?.settings.enabled
      && ["internal_remember", "internal_forget", "internal_forget_everything"].includes(action)) {
      return { error: "Memory is off, so nothing was saved. Say turn memory on and I will enable it." };
    }
    if (action === "internal_remember") {
      const fact = extractDurableFact(text);
      const kind = (intent.kind as MemoryKind) || fact?.kind || "preference";
      const factText = fact?.text || text.replace(/^remember( that)?\s*/i, "");
      return { result: await saveFact(kind, factText, "starfall") };
    }
    if (action === "internal_recall") {
      const summary = state ? memorySummary(state.records) : "";
      const found = recallMemories(state?.records ?? [], text);
      return { result: found.length
        ? found.map((r) => r.text).join("; ")
        : summary ? summary.replace(/^- \(\w+\) /gm, "").replace(/\n/g, "; ")
        : "Nothing remembered about that yet." };
    }
    if (action === "internal_forget") {
      const found = recallMemories(state?.records ?? [], text, 20);
      let next = state!;
      try {
        for (const r of found) next = await deleteMemory(r.id);
      } catch {
        if (next !== state) touchMemory(next);
        return { error: "Starfall could not forget that just now. It is still saved; try again in a moment." };
      }
      if (found.length) touchMemory(next);
      return { result: found.length ? `Forgot ${found.length} memories.` : "Nothing matched that to forget." };
    }
    if (action === "internal_forget_everything") {
      if (intent.args?._confirmed !== true
        && !/yes.*forget everything|forget everything.*yes/i.test(text)) {
        pendingInternalRef.current = { action, intent, label: "forget everything I remember" };
        return { needs_confirmation: true, message: "Forget everything I remember? Say yes to confirm." };
      }
      try {
        touchMemory(await forgetEverything());
      } catch {
        return { error: "Starfall could not forget everything just now. Your memories are still saved; try again in a moment." };
      }
      // Local tombstones only at this point; sync is queued async and
      // can fail, so never claim other devices are done yet (audit
      // 2027-01-02: PUT 500 left server records live under that claim).
      log("Forgot everything on this device. Your synced devices forget it when sync finishes.", "memory");
      return { result: "All memories forgotten on this device. Your synced devices forget them when sync finishes." };
    }
    if (action === "internal_schedule") {
      return { result: await createScheduleFromWords(text) };
    }
    if (action === "internal_schedules_list") {
      const list = (state?.schedules ?? []).filter((x) => !x.deleted);
      return { result: list.length ? list.map((x) => `${describeSchedule(x)}${x.enabled ? "" : " (paused)"}`).join("; ") : "No schedules yet." };
    }
    if (action === "internal_schedule_cancel") {
      const query = text.toLowerCase();
      const match = (state?.schedules ?? []).find((x) => !x.deleted
        && (query.includes(x.actionText.toLowerCase().slice(0, 12)) || x.title.toLowerCase().split(" ").some((w) => w.length > 3 && query.includes(w))));
      if (!match) return { error: "No schedule matched that." };
      await upsertSchedule({ ...match, deleted: true, enabled: false, updatedAt: Date.now() });
      return { result: `Cancelled: ${describeSchedule(match)}` };
    }
    return { error: "Unknown internal action." };
  }, [createScheduleFromWords, gateAndRun, getDispatcher, log, saveFact, touchMemory, upsertSchedule]);

  executeInternalRef.current = executeInternal;

  const stopLive = useCallback((message = "Paused. Tap the voice button when you want to talk.") => {
    liveRef.current?.close();
    liveRef.current = null;
    liveStartingRef.current = false;
    setLiveState("off");
    wakeLockRef.current?.release();
    wakeLockRef.current = null;
    setStatus(message);
  }, []);

  const sendAttachmentsAndText = useCallback(async (
    rawText: string,
    items: PendingAttachment[],
    mode: "live" | "demo" | "not-live",
  ) => {
    const text = rawText.trim();
    if (!text && items.length === 0) return;
    // Signed-in typed intents route/execute on the server; only
    // render-local app actions (theme/settings) stay in the shell.
    const runTyped = async (intentText: string): Promise<Record<string, unknown>> => {
      const signedIn = Boolean(githubRef.current?.user);
      const appCommand = parseAppCommand(intentText);
      if (signedIn && pendingServerConfirmRef.current
        && /^(yes|yeah|confirm|go ahead|do it)\b/i.test(intentText)) {
        const pendingText = pendingServerConfirmRef.current;
        pendingServerConfirmRef.current = "";
        const out = await serverDispatch(pendingText, { confirmed: true });
        return out.kind === "done" ? { result: out.result, outputs: out.outputs }
          : { error: out.question ?? out.error ?? "That did not run." };
      }
      if (!signedIn || appCommand) {
        return getDispatcher().run(
          { text: intentText, source: "typed", heardAt: Date.now() });
      }
      const out = await serverDispatch(intentText);
      if (out.kind === "none") return { waiting: true };
      if (out.kind === "done") return { result: out.result, outputs: out.outputs };
      if (out.kind === "needs_confirmation") {
        pendingServerConfirmRef.current = intentText;
        return { result: out.question };
      }
      if (out.kind === "clarify") return { result: out.question };
      return { error: out.question ?? out.error ?? "That did not run." };
    };

    if (items.length === 0) {
      pushMessage("user", text);
      if (mode === "live") {
        liveRef.current?.sendText(text);
        log(`You: “${text}”`, "you");
      } else if (mode === "not-live") {
        // Typed pipeline (Shifat, 2026-12-22): text never needs the
        // voice button or a Live session. Dispatcher runs tools/app
        // actions; pure conversation answers in the text lane.
        log(`You: “${text}”`, "you");
        const outcome = await runTyped(text);
        if (outcome.waiting) {
          const answer = await textReply(text, keyRef.current, {
            context: memoryFirstContext(text, "text").combined,
          });
          pushMessage("assistant", "reply" in answer ? answer.reply : answer.error);
        } else if (outcome.result) {
          pushMessage("assistant", String(outcome.result), undefined, outcome.outputs);
        } else if (outcome.error) {
          pushMessage("assistant", String(outcome.error));
        }
      } else {
        // Awaited so the typed-turn guard covers the whole demo
        // turn, not just the pushMessage before it.
        await handleDemoGoalRef.current(text);
      }
      return;
    }

    const payload = await buildContextPayload(text, items, { prepareImages: mode !== "demo" });
    const fileNames = items.map((a) => a.name).join(", ");
    const fileSummary = `${items.length} file${items.length === 1 ? "" : "s"}: ${fileNames}`;
    let failedCount = payload.failedImageCount;

    if (mode === "live") {
      // Send downscaled image frames before the accompanying text context.
      const sendFailedNames = new Set<string>();
      for (const img of payload.images) {
        const ok = liveRef.current?.sendImage(img.data, img.mimeType) ?? false;
        if (!ok) {
          failedCount += 1;
          sendFailedNames.add(img.name);
        }
      }
      const meta = sendFailedNames.size
        ? payload.threadMeta.map((m) =>
            m.kind === "image" && sendFailedNames.has(m.name)
              ? { ...m, note: "Could not send" }
              : m,
          )
        : payload.threadMeta;
      pushMessage("user", text, meta);
      liveRef.current?.sendText(payload.media.length
        ? `${payload.combinedText}\n[Audio/video/PDF attachments ride the typed lane; voice cannot hear them in this session.]`
        : payload.combinedText);
      // Privacy: log names/count only, never file contents or base64.
      log(text ? `You: “${text}” (${fileSummary})` : `You sent ${fileSummary}.`, "you");
      if (failedCount > 0) {
        setFileMessage(
          failedCount === 1
            ? "Could not send that image."
            : `Could not send ${failedCount} images.`,
          true,
        );
        playUiSound("error");
      }
    } else if (mode === "not-live") {
      // Attachments ride the typed pipeline too — no voice button,
      // no Live session. Images go to the text lane as inline parts.
      pushMessage("user", text, payload.threadMeta);
      log(text ? `You: “${text}” (${fileSummary})` : `You sent ${fileSummary}.`, "you");
      const outcome = text ? await runTyped(text) : { waiting: true };
      if (outcome.waiting) {
        const answer = await textReply(payload.combinedText, keyRef.current, {
          context: memoryFirstContext(payload.combinedText, "text").combined,
          images: payload.images,
          media: payload.media,
        });
        pushMessage("assistant", "reply" in answer ? answer.reply : answer.error);
      } else if (outcome.result) {
        pushMessage("assistant", String(outcome.result), undefined, outcome.outputs);
      } else if (outcome.error) {
        pushMessage("assistant", String(outcome.error));
      }
      if (failedCount > 0) {
        setFileMessage(
          failedCount === 1
            ? "Could not send that image."
            : `Could not send ${failedCount} images.`,
          true,
        );
        playUiSound("error");
      }
    } else {
      pushMessage("user", text, payload.threadMeta);
      log(text ? `You: “${text}” (${fileSummary})` : `You shared ${fileSummary}.`, "you");
      await handleDemoGoalRef.current(payload.combinedText);
    }
  }, [getDispatcher, log, pushMessage, serverDispatch, setFileMessage]);

  const onPickFiles = (files: FileList | null) => {
    const picked = Array.from(files ?? []);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!picked.length) return;
    const { accepted, error } = validateAndBuildAttachments(picked, attachmentsRef.current);
    if (accepted.length) {
      for (const item of accepted) trackUrl(item.previewUrl);
      // Native morph: AnimatePresence + layout chips/strip (below)
      // glide siblings/ancestors; no hand-rolled FLIP.
      setAttachments((prev) => [...prev, ...accepted]);
      playUiSound("chipAdd");
    }
    if (error) {
      setFileMessage(error, true);
      playUiSound("error");
    } else if (fileStatus && status === fileStatus.text) {
      setFileStatus(null);
      if (liveState === "off" && !demoListening) setStatus("Ready when you are.");
    }
  };

  const removeAttachment = (id: string) => {
    const ae = document.activeElement;
    if (ae instanceof HTMLElement) {
      const chips = [...document.querySelectorAll<HTMLElement>("[data-attachment-chip]")]
        .filter((chip) => attachmentsRef.current.some((x) => x.id === chip.dataset.attachmentChip));
      const chip = ae.closest<HTMLElement>("[data-attachment-chip]");
      if (chip && chip.dataset.attachmentChip === id) {
        attachmentFocusReturnRef.current = { index: chips.indexOf(chip) };
      }
    }
    const target = attachmentsRef.current.find((a) => a.id === id);
    if (target) revokeUrl(target.previewUrl);
    setAttachments((prev) => prev.filter((a) => a.id !== id));
    playUiSound("chipRemove");
    if (fileStatus && status === fileStatus.text) {
      setFileStatus(null);
      if (liveState === "off" && !demoListening) setStatus("Ready when you are.");
    }
  };

  const startLive = useCallback(async () => {
    const key = keyRef.current;
    if (!key || liveRef.current || liveStartingRef.current) return;
    liveStartingRef.current = true;
    // Connecting shows immediately on the voice-button tap; the token
    // fetch must never leave the button looking dead (2026-12-22).
    setLiveState("connecting");
    setStatus("Connecting voice chat…");
    const taken = key === SERVER_KEY ? await liveTokenPrewarmRef.current!.take() : null;
    const tokenResult = taken === null ? null : typeof taken === "string" ? { token: taken } : taken;
    if (tokenResult && "error" in tokenResult) {
      liveStartingRef.current = false;
      setLiveState("off");
      setStatus(tokenResult.error);
      log(tokenResult.error, "live", null);
      playUiSound("error");
      return;
    }
    const serverToken = tokenResult?.token;
    preloadMcpSdk();
    if (githubRef.current?.user) void fetchWithTimeout("/api/connector?action=warm", { method: "POST", credentials: "same-origin" }, 10_000).catch(() => undefined);
    setUserText(""); setAgentText("");
    userTextRef.current = ""; agentTextRef.current = "";
    // Live calls tools directly: propose_action for the long tail plus
    // a compact core set with typed schemas (never all MCP schemas).
    void ensureUpsyServer().then((upsy) => {
      if (upsy && upsy.status !== "connected") void testMcp(upsy, { quiet: true });
      void getDispatcher().prewarmDiscovery().catch(() => undefined);
    }).catch(() => undefined);
    const candidatesNow = toolCandidates();
    const capabilitySummary = buildCapabilitySummary(candidatesNow);
    const declarations = buildLiveDeclarations(candidatesNow, capabilitySummary);
    liveDeclarationSignatureRef.current = candidatesNow
      .map((c) => `${c.serverId}:${c.tool}`).join("|");
    const handCount = candidatesNow.length;
    const summary = memoryFirstContext("", "live").combined;
    const session = new LiveSession({
      onStatus: (s) => setStatus(s),
      onInputTranscript: (text) => {
        userTextRef.current += text;
        setUserText(userTextRef.current);
      },
      onOutputTranscript: (text) => {
        agentTextRef.current += text;
        setAgentText(agentTextRef.current);
      },
      onTurnComplete: () => {
        const spoken = userTextRef.current.trim();
        if (spoken) {
          pushMessage("user", spoken);
          log(`You: “${spoken}”`, "you");
        }
        if (spoken) {
          const mem = memoryRef.current;
          if (mem?.settings.enabled && mem.settings.autoSave) {
            if (isForgetRequest(spoken) && !/everything|all/.test(spoken.toLowerCase())) {
              void (async () => {
                const found = recallMemories(mem.records, spoken, 5);
                let next = mem;
                try {
                  for (const r of found) next = await deleteMemory(r.id);
                } catch {
                  if (next !== mem) touchMemory(next);
                  announceSettings("Starfall could not forget that just now. It is still saved; try again in a moment.", "memory");
                  playUiSound("error");
                  return;
                }
                if (found.length) { touchMemory(next); log(`Forgot ${found.length} memor${found.length === 1 ? "y" : "ies"}.`, "memory"); }
              })();
            } else {
              const fact = extractDurableFact(spoken);
              if (fact) {
                void saveFact(fact.kind, fact.text);
              }
            }
          }
        }
        const reply = agentTextRef.current.trim();
        if (reply) {
          pushMessage("assistant", reply);
          log(`Starfall: “${reply}”`, "starfall");
        }
        userTextRef.current = ""; agentTextRef.current = "";
        setUserText(""); setAgentText("");
      },
      onInterrupted: () => log("You started speaking, so Starfall stopped talking.", "live"),
      onToolCall: handleLiveToolCall,
      onToolCallCancelled: (ids) => log(`Cancelled ${ids.length} pending action${ids.length === 1 ? "" : "s"}.`, "live"),
      onBackgroundStop: () => stopLive(),
      onUsage: (total) => setUsageTokens(total),
      onClose: (reason) => {
        if (userTextRef.current.trim()) pushMessage("user", userTextRef.current);
        if (agentTextRef.current.trim()) pushMessage("assistant", agentTextRef.current);
        userTextRef.current = ""; agentTextRef.current = "";
        setUserText(""); setAgentText("");
        setLiveState("off");
        setStatus(reason);
        log(reason, "live", null); // status already popped up; history only
      },
    });
    liveRef.current = session;
    try {
      await session.connect(key === SERVER_KEY ? "" : key, {
        voice, thinking, declarations,
        memorySummary: summary,
        capabilitySummary,
        // Resumption reconnect mints a fresh server token; the key
        // itself never reaches the browser.
        refreshToken: key === SERVER_KEY
          ? async () => {
              const result = await fetchLiveToken();
              return "token" in result ? result.token : null;
            }
          : undefined,
      }, serverToken ?? undefined);
      if (liveRef.current !== session) { session.close(); return; }
      setStatus("Allow the microphone so Starfall can hear you…");
      await session.startMic();
      if (liveRef.current !== session) { session.close(); return; }
      liveStartingRef.current = false;
      setLiveAuth(session.authRoute);
      setLiveState("live");
      // BackgroundLiveGuard owns wake lock + Media Session from here, so
      // Live keeps listening on another tab or minimized.
      setStatus(handCount
        ? `Listening — ${handCount} action${handCount === 1 ? "" : "s"} ready.`
        : "Listening. Add a connector in Connectors to control your apps.");
      log(`Voice chat started (${handCount} action${handCount === 1 ? "" : "s"} ready).`, "live");
      // If files were queued before Talk opened Live, keep chips visible while
      // connecting and send their context/images once the session is open.
      if (pendingTypedRef.current) {
        const queuedText = pendingTypedRef.current;
        pendingTypedRef.current = "";
        session.sendText(queuedText);
      }
      if (attachmentsRef.current.length > 0) {
        const queued = attachmentsRef.current;
        const queuedText = typedRef.current;
        setAttachments([]);
        setTyped("");
        setUserText("");
        if (fileInputRef.current) fileInputRef.current.value = "";
        void sendAttachmentsAndText(queuedText, queued, "live");
      }
    } catch (err) {
      if (liveRef.current !== session) { session.close(); return; }
      const msg = voiceStartErrorMessage(err);
      session.close();
      liveRef.current = null;
      liveStartingRef.current = false;
      setLiveState("off");
      setStatus(msg);
      log(msg, "live", null); // one plain popup; activity history only
      playUiSound("error");
    }
  }, [ensureUpsyServer, getDispatcher, handleLiveToolCall, log, pushMessage, saveFact, sendAttachmentsAndText, stopLive, testMcp, thinking, toolCandidates, touchMemory, voice]);

  startLiveRef.current = startLive;

  /* Voice only on voice-button tap (Shifat, 2026-12-22 09:41
     Dhaka): no auto-ready, no listening on load/reload/return.
     Text never needs voice. */

  // Connector/discovery changes refresh Live declarations mid-session:
  // a custom MCP or Upsy app tool that connects after Talk starts must
  // become known without reconnecting voice.
  useEffect(() => {
    if (!liveRef.current?.isOpen) return;
    const candidatesNow = toolCandidates();
    // Cheap signature first: status/note churn must not rebuild +
    // stringify every declaration on a weak phone.
    const signature = candidatesNow
      .map((c) => `${c.serverId}:${c.tool}`).join("|");
    if (signature === liveDeclarationSignatureRef.current) return;
    liveDeclarationSignatureRef.current = signature;
    const capabilitySummary = buildCapabilitySummary(candidatesNow);
    liveRef.current.updateTools(
      buildLiveDeclarations(candidatesNow, capabilitySummary));
    liveRef.current.sendText(
      `(Tool discovery updated: ${capabilitySummary} ` +
      "Do not say custom or Upsy app tools are unavailable without propose_action.)");
  }, [servers, nestedCandidates, toolCandidates]);

  /** No-key demo goal: local match → same trust gate → browser voice. */
  const handleDemoGoal = useCallback(async (spoken: string) => {
    const text = spoken.trim();
    if (!text || busyRef.current) return;
    if (/^(stop|cancel|quiet)\b/i.test(text)) {
      setPending(null);
      window.speechSynthesis?.cancel();
      speakDemoRef.current("Okay, stopped.");
      return;
    }
    if (pendingRef.current && /^(yes|yeah|confirm|go ahead|do it)\b/i.test(text)) {
      const call = pendingRef.current;
      speakDemoRef.current("Got it.");
      const outcome = await gateAndRun(call.server.id, call.tool,
        { ...call.args, _starfall_confirmed: true }, call.why);
      speakDemoRef.current(outcome.error ? String(outcome.error) : "Done.");
      return;
    }
    // Whole-PWA plain-words control works without a key too.
    const appCommand = parseAppCommand(text);
    if (appCommand && !(pendingRef.current && appCommand.action === "internal_confirm")) {
      const outcome = await executeInternalRef.current(appCommand.action, {
        text, args: appCommand.args, source: "demo", heardAt: Date.now(),
      });
      speakDemoRef.current(String(outcome.result ?? outcome.message ?? outcome.error ?? "Done."));
      return;
    }
    // Memory + schedule words work in demo too, same gate, no key needed.
    const mem = memoryRef.current;
    if (/what do you remember/i.test(text)) {
      const summary = mem ? memorySummary(mem.records) : "";
      speakDemoRef.current(summary ? `I remember: ${summary.replace(/^- \(\w+\) /gm, "").replace(/\n/g, "; ")}` : "I do not remember anything yet. Tell me: remember that…");
      return;
    }
    if (isForgetRequest(text) && !/everything|all/.test(text.toLowerCase())) {
      const found = mem ? recallMemories(mem.records, text, 5) : [];
      let next = mem;
      try {
        for (const r of found) next = await deleteMemory(r.id);
      } catch {
        if (next && next !== mem) touchMemory(next);
        speakDemoRef.current("Starfall could not forget that just now. It is still saved; try again in a moment.");
        return;
      }
      if (next) touchMemory(next);
      speakDemoRef.current(found.length ? `Forgot ${found.length} memories.` : "Nothing matched that to forget.");
      return;
    }
    const fact = mem?.settings.enabled && mem.settings.autoSave ? extractDurableFact(text) : null;
    if (fact && /remember|my name is|call me|i prefer/i.test(text)) {
      speakDemoRef.current(await saveFact(fact.kind, fact.text));
      return;
    }
    if (/\b(remind me|schedule|every weekday|every day|tomorrow)\b/i.test(text) && parseScheduleWords(text)) {
      speakDemoRef.current(await createScheduleFromWords(text));
      return;
    }
    if (/\b(my schedules|list schedules|what.*scheduled)\b/i.test(text)) {
      const list = (mem?.schedules ?? []).filter((x) => !x.deleted);
      speakDemoRef.current(list.length ? list.map((x) => describeSchedule(x)).join("; ") : "No schedules yet.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    preloadMcpSdk();
    if (githubRef.current?.user) void fetchWithTimeout("/api/connector?action=warm", { method: "POST", credentials: "same-origin" }, 10_000).catch(() => undefined);
    try {
      const tools = toolCandidates();
      if (!tools.length) {
        speakDemoRef.current("I heard you. Add a free AI key in Settings for full voice chat, and connect your phone or computer in Connectors so I can take actions.");
        return;
      }
      const match = matchToolLocally(text, tools);
      if (!match) {
        speakDemoRef.current("I could not match that to a connected app. Add a free AI key in Settings for smarter replies.");
        return;
      }
      log(`Matched “${text}” to ${match.tool.replaceAll("_", " ")}.`, "starfall");
      if ((match as { destructive?: boolean }).destructive) {
        speakDemoRef.current("Add a free AI key in Settings before running send or delete actions.");
        return;
      }
      const outcome = await getDispatcher().run({
        text, suggestedTool: match.tool, source: "demo", heardAt: Date.now(),
      });
      speakDemoRef.current(outcome.error ? String(outcome.error)
        : outcome.needs_confirmation ? "Just to be safe, should I go ahead? Say yes."
        : "Done.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [createScheduleFromWords, gateAndRun, getDispatcher, log, saveFact, toolCandidates, touchMemory]);
  handleDemoGoalRef.current = handleDemoGoal;

  const startDemoVoice = () => {
    const w = window as unknown as Record<string, unknown>;
    const Ctor = (w.SpeechRecognition ?? w.webkitSpeechRecognition) as
      | (new () => {
          continuous: boolean; interimResults: boolean; lang: string;
          onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
          onend: (() => void) | null; onerror: (() => void) | null;
          start: () => void; stop: () => void;
        })
      | undefined;
    if (!Ctor) {
      speakDemoRef.current("Voice input is not supported in this browser. You can type below, or add a free AI key for voice chat.");
      return;
    }
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          const text = r[0].transcript.trim();
          setUserText("");
          if (text) {
            pushMessage("user", text);
            void handleDemoGoal(text);
          }
        } else setUserText(r[0].transcript);
      }
    };
    rec.onend = () => {
      if (wantDemoRef.current) {
        setTimeout(() => { if (wantDemoRef.current) { try { rec.start(); } catch { /* running */ } } }, 80);
      } else setDemoListening(false);
    };
    rec.onerror = () => { /* restart loop recovers */ };
    recognitionRef.current = rec;
    wantDemoRef.current = true;
    rec.start();
    setDemoListening(true);
    void acquireWakeLock().then((lock) => { wakeLockRef.current = lock; });
    speakDemoRef.current("Listening. Add a free AI key in Settings for full voice chat.");
  };

  const stopDemoVoice = () => {
    wantDemoRef.current = false;
    recognitionRef.current?.stop();
    setDemoListening(false);
    wakeLockRef.current?.release();
    wakeLockRef.current = null;
    window.speechSynthesis?.cancel();
    setStatus("Paused. Tap the voice button when you want to talk.");
  };

  const listening = liveState === "live" || demoListening;
  const startTalking = () => {
    userPausedVoiceRef.current = false;
    unlockUiSounds();
    playUiSound("talkStart");
    // Await the vault: tapping Talk before the saved key finished loading
    // used to drop into demo voice asking for a key that was already saved.
    void ensureKeyLoaded().then((key) => {
      if (key) void startLive();
      else startDemoVoice();
    });
  };
  const stopTalking = () => {
    // Explicit pause: voice stays off until the button is tapped again.
    userPausedVoiceRef.current = true;
    if (liveState !== "off" || demoListening) playUiSound("talkStop");
    if (liveState !== "off") stopLive();
    if (demoListening) stopDemoVoice();
  };
  const stopActive = () => {
    if (liveState !== "off" || demoListening) stopTalking();
    if (busy) {
      getDispatcher().cancelAll();
      busyRef.current = false;
      setBusy(false);
      window.speechSynthesis?.cancel();
      setStatus("Stopped.");
    }
  };

  // Enter/button send share this gate: while a typed turn (or a
  // running tool/demo goal) is in-flight, a second send keeps its
  // words in the composer instead of clearing them into a parallel
  // turn. Typing during a Live voice session is exempt — Live owns
  // its own turn-taking and sendText is conversational there.
  const beginTypedTurn = (keepWords: boolean): boolean => {
    if (liveState === "live") return true;
    if (typedTurnRef.current || busy || busyRef.current) {
      setStatus(keepWords
        ? "One moment — Starfall is still working on the last one. Your words stay here; send again when it answers."
        : "One moment — Starfall is still working on the last one. Try again when it answers.");
      return false;
    }
    typedTurnRef.current = true;
    return true;
  };

  const sendTyped = () => {
    const rawText = typed.trim();
    const text = expandMacro(rawText, memoryRef.current?.records ?? []);
    const items = attachmentsRef.current;
    if (!text && items.length === 0) return;
    if (!navigator.onLine && items.length === 0) {
      // Offline reliability: queue once on this device, drain on reconnect.
      try {
        const q = JSON.parse(localStorage.getItem("starfall.outbox.v1") ?? "[]") as OutboxItem[];
        localStorage.setItem("starfall.outbox.v1", JSON.stringify(
          enqueueOutbox(q, { id: `${Date.now()}-${text.length}`, text, at: Date.now() })));
      } catch { /* storage full: composer keeps the words below */ return; }
      setTyped("");
      setStatus("Offline. Saved here — Starfall will send it when you reconnect.");
      return;
    }
    const guarded = liveState !== "live";
    if (!beginTypedTurn(true)) return;
    unlockUiSounds();
    playUiSound("send");
    setTyped("");
    setUserText("");
    setAttachments([]);
    if (fileInputRef.current) fileInputRef.current.value = "";
    // Text never waits on the voice button: await the saved key, then
    // route live / typed-pipeline / demo by state alone.
    void ensureKeyLoaded().then(async (key) => {
      const route = textSendRoute({
        liveOpen: liveState === "live",
        keyReady: Boolean(key),
      });
      await sendAttachmentsAndText(
        text, items, route === "typed-pipeline" ? "not-live" : route,
      );
    }).finally(() => { if (guarded) typedTurnRef.current = false; });
  };

  // Generative UI action tap: the person's own tap sends the prompt
  // through the same typed/live routing as typing it. Nothing auto-runs.
  const sendPrompt = (prompt: string) => {
    const text = prompt.trim();
    if (!text) return;
    const guarded = liveState !== "live";
    if (!beginTypedTurn(false)) return;
    unlockUiSounds();
    playUiSound("send");
    void ensureKeyLoaded().then(async (key) => {
      const route = textSendRoute({
        liveOpen: liveState === "live",
        keyReady: Boolean(key),
      });
      await sendAttachmentsAndText(
        text, [], route === "typed-pipeline" ? "not-live" : route,
      );
    }).finally(() => { if (guarded) typedTurnRef.current = false; });
  };

  sendPromptRef.current = sendPrompt;
  // Drain the offline outbox when connection returns: one item at
  // a time, oldest first, in the same one-turn lane as typed sends
  // (2026-12-30 audit — firing every queued item at once ran
  // parallel turns, replies landed out of order, and "Sent" showed
  // before anything had settled). The loop re-reads the queue
  // until empty so items queued mid-drain still send, in order.
  useEffect(() => {
    const readQueue = (): OutboxItem[] => {
      try { return JSON.parse(localStorage.getItem("starfall.outbox.v1") ?? "[]") as OutboxItem[]; }
      catch { return []; }
    };
    const drain = () => {
      if (outboxDrainingRef.current) return;
      outboxDrainingRef.current = true;
      void (async () => {
        try {
          for (;;) {
            const items = drainableOutbox(readQueue(), navigator.onLine);
            if (!items.length) return;
            // Wait for the lane: a typed turn, tool or demo goal
            // already running finishes first; Enter during the
            // drain keeps its words via the same typedTurnRef gate.
            while (typedTurnRef.current || busyRef.current) {
              await new Promise((res) => setTimeout(res, 250));
            }
            if (!navigator.onLine) return;
            // Claim only these ids, so anything queued while
            // waiting stays saved for the next loop round.
            const claimed = new Set(items.map((x) => x.id));
            const rest = readQueue().filter((x) => !claimed.has(x.id));
            try {
              if (rest.length) localStorage.setItem("starfall.outbox.v1", JSON.stringify(rest));
              else localStorage.removeItem("starfall.outbox.v1");
            } catch { /* ignore */ }
            typedTurnRef.current = true;
            try {
              const key = await ensureKeyLoaded();
              for (const item of items) {
                await sendAttachmentsAndText(item.text, [], key ? "not-live" : "demo");
              }
            } finally { typedTurnRef.current = false; }
            setStatus("Back online. Sent what you saved offline.");
          }
        } finally { outboxDrainingRef.current = false; }
      })();
    };
    window.addEventListener("online", drain);
    drain();
    return () => window.removeEventListener("online", drain);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 24/7 scheduling is ON by default. This uploads the executor profile
   * (schedules + paired connectors) so Cloudflare runs it even when closed.
   * Silent auto-upload never prompts for push permission; manual toggle
   * may. Turning off disables the profile (data kept for re-enable);
   * deleting account data is a separate explicit action.
   */
  const lastAutomationPayloadRef = useRef("");
  const uploadAutomation = async (enable: boolean, opts: { silent?: boolean } = {}) => {
    const mem = memoryRef.current;
    if (!mem) return;
    try {
      const secret = (await loadSyncSecret()) || "";
      if (!secret && !githubRef.current?.user) {
        if (!opts.silent) setCloud24Msg("Sign in under Account, or create a code in Memory to keep schedules running when closed.");
        return;
      }
      const identity = await automationIdentity(secret || "github-session", Boolean(githubRef.current?.user));
      if (!enable) {
        const res = await fetchWithTimeout(identity.endpoint, {
          method: "PUT", credentials: "same-origin",
          headers: { ...identity.headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            enabled: false, pauseAll: true,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Dhaka",
            schedules: mem.schedules, servers: [],
          }),
        }, 20_000);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        // Account settings follow the explicit opt-out too.
        if (githubRef.current?.user) {
          const cur = memoryRef.current;
          if (cur) applyMemory(await saveMemorySettings({
            ...cur.settings, cloud24: false, scheduling24ExplicitOff: true,
          }));
          await syncAccountMemory().catch(() => undefined);
        } else {
          touchMemory(await saveMemorySettings({
            ...mem.settings, cloud24: false, scheduling24ExplicitOff: true,
          }));
        }
        setCloud24Msg("Always-on schedules turned off. Your schedules stay saved.");
        log("Always-on schedules turned off.", "cloud");
        return;
      }
      // Web Push subscription so Starfall can notify when closed.
      let pushSubscription: unknown = null;
      try {
        if (!opts.silent && "Notification" in window) {
          const perm = await Notification.requestPermission();
          setNotifPerm(perm);
        }
        // serviceWorker.ready never resolves when registration failed
        // or is blocked; push is optional, the executor upload is not,
        // so the wait gets a short deadline (audit 2027-01-02).
        const swReady = navigator.serviceWorker?.ready;
        const reg = swReady ? await withTimeout(swReady, 3_000, "service worker") : undefined;
        const keyRes = await fetchWithTimeout("/api/push-key", {}, 10_000).then((r) => r.json()) as { configured: boolean; publicKey: string };
        if (reg && keyRes.configured && Notification.permission === "granted") {
          const sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: Uint8Array.from(
              atob(keyRes.publicKey.replaceAll("-", "+").replaceAll("_", "/")),
              (c) => c.charCodeAt(0)),
          });
          pushSubscription = sub.toJSON();
        }
      } catch { /* push optional, executor still runs */ }
      const automationPayload = JSON.stringify({
          enabled: true,
          pauseAll: mem.settings.schedulesPaused,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Dhaka",
          schedules: mem.schedules,
          servers: serversRef.current.filter(isCloudUploadable).map((s) => ({
            id: s.id, name: s.name, url: s.url, token: s.token, headers: s.headers,
            scopes: s.scopes, paused: s.paused, tools: s.tools,
          })),
          pushSubscription,
          keyOvernight: mem.settings.cloudKeyVault,
        });
      // Write-amplification guard: unchanged payload = no upload,
      // no whole-profile Blob rewrite on the server.
      if (opts.silent && automationPayload === lastAutomationPayloadRef.current) {
        return;
      }
      const res = await fetchWithTimeout(identity.endpoint, {
        method: "PUT", credentials: "same-origin",
        headers: { ...identity.headers, "Content-Type": "application/json" },
        body: automationPayload,
      }, 20_000);
      if (res.ok) lastAutomationPayloadRef.current = automationPayload;
      const data = await res.json() as { ok?: boolean; cloudSchedules?: number; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      const cur = memoryRef.current;
      if (cur) applyMemory(await saveMemorySettings({
        ...cur.settings, cloud24: true, scheduling24ExplicitOff: false,
      }));
      if (!opts.silent) {
        setCloud24Msg(`Always-on schedules on (${data.cloudSchedules ?? 0} active). Runs about every 5 min even closed. Risky steps always ask first.`);
        playUiSound("success");
      }
      log("Always-on schedules updated.", "cloud");
    } catch (err) {
      if (!opts.silent) {
        setCloud24Msg(`Could not update always-on schedules: ${err instanceof Error ? err.message : "unknown"}`);
        playUiSound("error");
      } else {
        // Silent auto-upload must fail loudly to its caller: the sync
        // queue only retries (and marks pending) when the job throws.
        // Swallowing here marked a failed pause upload "done" while
        // the server executor kept running it (audit 2027-01-02).
        throw err;
      }
    }
  };

  // Default-on: when a Cloudflare account is signed in and memory is loaded,
  // sync the account vault and executor profile automatically. Explicit
  // opt-outs are respected; push permission is never prompted here.
  const autoProvisionedForRef = useRef<string>("");
  useEffect(() => {
    const login = github?.user?.login;
    if (!login || !memory) return;
    if (autoProvisionedForRef.current === login) return;
    autoProvisionedForRef.current = login;
    log(`Signed in as ${login}. Memory and always-on schedules sync automatically.`, "account");
    queueCloudSync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [github?.user?.login, Boolean(memory)]);

  // Keep the 24/7 executor profile fresh when connectors/schedules change.
  const automationTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!memory?.settings.cloud24 || memory.settings.scheduling24ExplicitOff) return;
    if (!github?.user && !hasSyncCode) return;
    if (automationTimerRef.current) window.clearTimeout(automationTimerRef.current);
    automationTimerRef.current = window.setTimeout(() => {
      queueCloudSync(["automation", "memory"]);
    }, 2500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memory?.schedules, servers, github?.user?.login, hasSyncCode]);

  const confirmPending = async () => {
    const call = pendingRef.current;
    if (!call) return;
    const outcome = await gateAndRun(call.server.id, call.tool,
      { ...call.args, _starfall_confirmed: true }, call.why);
    const note = outcome.error ? String(outcome.error) : `Done: ${call.tool} finished.`;
    if (liveState === "live") {
      liveRef.current?.sendText(`(The person tapped confirm. ${note} Tell them briefly.)`);
    } else speakDemoRef.current(note);
  };
  const cancelPending = () => {
    setPending(null);
    if (liveState === "live") {
      liveRef.current?.sendText("(The person cancelled that action. Acknowledge briefly, do not run it.)");
    } else speakDemoRef.current("Okay, cancelled.");
  };

  const saveKey = async (): Promise<boolean> => {
    if (keyBusyRef.current) return false;
    const key = keyInput.trim();
    if (!key) {
      setKeyMsg("Paste your free key first.");
      playUiSound("error");
      return false;
    }
    setKeyBusy(true);
    if (githubRef.current?.user) {
      // Server cloud: tested + stored encrypted on the server only.
      const saved = await saveServerKey(key);
      setKeyBusy(false);
      if (!saved.ok) {
        setKeyMsg(saved.message);
        playUiSound("error");
        return false;
      }
      await removeGeminiKey().catch(() => undefined);
      keyRef.current = SERVER_KEY;
      setKeyReady(true);
      setKeyMask("Saved on server");
      setKeyInput("");
      setKeyMsg(saved.message);
      setStatus("Key saved on the server. Tap the voice button when you want to talk, or just type.");
      playUiSound("success");
      return true;
    }
    const test = await testGeminiKey(key);
    if (!test.ok) {
      setKeyMsg(test.message);
      setKeyBusy(false);
      playUiSound("error");
      return false;
    }
    try {
      await saveGeminiKey(key);
      const readBack = await loadGeminiKey();
      if (readBack !== key) throw new Error("saved key could not be read back");
    } catch {
      setKeyMsg("Key works, but this device could not save it. Free some space or try again.");
      setKeyBusy(false);
      playUiSound("error");
      return false;
    }
    keyRef.current = key;
    setKeyReady(true);
    setKeyMask(maskKey(key));
    setKeyInput("");
    setKeyMsg("Key saved on this device. Sign in with Cloudflare and it moves to the server.");
    setKeyBusy(false);
    setStatus("Key saved. Tap the voice button when you want to talk, or just type.");
    playUiSound("success");
    return true;
  };

  useEffect(() => {
    if (!github?.user) return;
    void fetchWithTimeout("/api/chatgpt", {}, 10_000).then((r) => r.ok ? r.json() : null)
      .then((d) => { if (d) setChatgpt(d); }).catch(() => undefined);
    const note = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("chatgpt");
    if (note === "connected") setKeyMsg("ChatGPT connected. Typed replies now use your ChatGPT plan.");
    else if (note === "no-plan") setKeyMsg("ChatGPT plan usage needs Plus or Pro. Free cannot share usage yet.");
    else if (note) setKeyMsg("ChatGPT was not connected. Nothing changed; Gemini stays your lane.");
  }, [github?.user]);

  const removeKey = async () => {
    if (keyBusyRef.current) return;
    setKeyBusy(true);
    stopTalking();
    const serverRemoved = await removeServerKey();
    // Signed in, the key lives on the server: a failed or hung DELETE
    // means it is still saved there, so say that and keep the saved
    // state instead of claiming "removed" (audit 2027-01-02).
    if (githubRef.current?.user && !serverRemoved) {
      setKeyBusy(false);
      setKeyMsg("Your AI key could not be removed just now. It is still saved; try again in a moment.");
      playUiSound("error");
      return;
    }
    await removeGeminiKey().catch(() => undefined);
    keyRef.current = null;
    setKeyReady(false);
    setKeyMask("");
    setKeyBusy(false);
    setKeyMsg("Key removed. You can still try Starfall with typed or basic voice chat.");
  };

  useEffect(() => {
    // Never persist the blank presets over saved connectors before hydration.
    if (!serversHydratedRef.current) return;
    const t = setTimeout(() => {
      // A failed on-device write (storage full/busy on a weak phone)
      // must say so once, not vanish as an unhandled rejection while
      // connector changes silently revert on reopen (audit 2027-01-02).
      void saveSecret("mcp-servers", JSON.stringify(servers.map(({ status: _status, ...rest }) => rest)))
        .then(() => { serversSaveFailedRef.current = false; })
        .catch(() => {
          if (serversSaveFailedRef.current) return;
          serversSaveFailedRef.current = true;
          announceSettings(
            "Starfall could not save your connectors on this device just now. They still work now, but changes may not stay after reopening; free some space, then change a connector to save again.",
            "connectors");
          playUiSound("error");
        });
    }, 600);
    return () => clearTimeout(t);
  }, [servers, announceSettings]);


  /* Local timer execution + event polling while PWA is open/installed. */
  useEffect(() => {
    const tick = () => {
      const state = memoryRef.current;
      if (!state || state.settings.schedulesPaused) return;
      const nowMs = Date.now();
      for (const schedule of state.schedules) {
        if (schedule.deleted || !schedule.enabled) continue;
        if (schedule.kind === "time" && schedule.nextRunAt && schedule.nextRunAt <= nowMs) {
          if (inQuietHours()) {
            log(`Quiet hours — holding “${schedule.title}” until morning.`, "schedule");
            void upsertSchedule({ ...schedule, nextRunAt: nowMs + 30 * 60_000, updatedAt: nowMs })
              .catch(() => undefined); // next tick retries the hold
          } else {
            void runScheduleRef.current(schedule);
          }
        }
        if (schedule.kind === "event") {
          const duePoll = !schedule.lastRunAt
            || nowMs - schedule.lastRunAt >= schedule.pollMinutes * 60_000;
          if (duePoll && !inQuietHours()) void pollEventSchedule(schedule);
        }
      }
    };
    const pollEventSchedule = async (schedule: ScheduleRecord) => {
      const server = serversRef.current.find((x) => x.id === schedule.eventServerId);
      const tool = server?.tools.find((t) => t.name === schedule.eventTool);
      if (!server || !tool || server.paused || server.status !== "connected") return;
      if (tool.scope !== "read" || !tool.allowed) return;
      await upsertSchedule({ ...schedule, lastRunAt: Date.now(), updatedAt: Date.now() });
      try {
        const result = await callMcpTool(server, tool.name, {});
        // Decision 2 background classification only: does the latest
        // result match the event condition? Never tool routing/calling.
        const verdict = await decideDirect({
          candidates: ["schedule_action", "do_nothing"],
          contextText: memoryFirstContext(schedule.eventCondition || schedule.actionText, "decision").combined,
          state: {
            gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
            mouth: { open: 0, smile: 0, speaking: false },
            voice: { transcript: `Event condition: ${schedule.eventCondition}. Latest ${tool.name} result: ${result.slice(0, 800)}`, isFinal: true, msSinceSpeechEnd: 0 },
            screen: { openApp: server.name, scrollMode: false, recentActions: [] },
            trigger: "event_schedule",
          },
        }, keyRef.current ?? undefined);
        setCycles((c) => c + 1);
        if (verdict.source === "gemini-decision-2"
          && verdict.action === "schedule_action" && verdict.intentNow >= 0.5) {
          log(`Matched: ${schedule.eventCondition}`, "schedule");
          await runScheduleRef.current(schedule);
        }
      } catch (err) {
        log(`Could not check right now: ${err instanceof Error ? err.message : "unknown"}. Will try again later.`, "schedule");
      }
    };
    const timer = window.setInterval(tick, 20_000);
    const onOnline = () => queueCloudSync();
    window.addEventListener("online", onOnline);
    return () => { window.clearInterval(timer); window.removeEventListener("online", onOnline); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log, queueCloudSync, upsertSchedule]);


  const exportMemoryFile = () => {
    const state = memoryRef.current;
    if (!state) return;
    const blob = new Blob([exportMemory(state)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "starfall-memory.json";
    a.click();
    URL.revokeObjectURL(url);
    log("Downloaded a copy of your memory file. Keep it somewhere safe.", "memory");
  };


  /** Optional sync through the user's own MCP memory server. */
  const syncMcpMemory = async (direction: "pull" | "push", quiet = false) => {
    const state = memoryRef.current;
    const server = serversRef.current.find((x) => x.id === state?.settings.syncServerId);
    if (!state || !server) { if (!quiet) setSyncMsg("Choose a connected app first."); return; }
    const tools = findMemoryTools(server);
    const tool = direction === "pull" ? tools.read : tools.write;
    if (!tool) { if (!quiet) setSyncMsg(`No ${direction === "pull" ? "view" : "save"} action found on ${server.name}. Connect it first.`); return; }
    if (direction === "pull" && !state.settings.syncRead) { if (!quiet) setSyncMsg("Turn on Read from other app first."); return; }
    if (direction === "push" && !state.settings.syncWrite) { if (!quiet) setSyncMsg("Turn on Save to other app first."); return; }
    if (!tool.allowed) {
      if (!quiet) setSyncMsg(`Allow ${tool.name.replaceAll("_", " ")} on ${server.name} first.`);
      return;
    }
    try {
      if (direction === "push") {
        await callMcpTool(server, tool.name, memoryToolArgs(tool, exportMemory(state)));
        if (!quiet) setSyncMsg(`Sent your memories to ${server.name}.`);
        log(`Sent memories to ${server.name}.`, "memory");
      } else {
        const text = await callMcpTool(server, tool.name, memoryToolArgs(tool, "Starfall memory"));
        const incoming = parseSyncedMemory(text);
        let next = state;
        let added = 0;
        for (const item of incoming) {
          const result = await addMemory(item.kind, item.text, "synced", 0.8);
          next = result.state;
          if (result.record) added++;
        }
        touchMemory(next);
        if (!quiet && added) setSyncMsg(`Got ${added} item${added === 1 ? "" : "s"} from ${server.name}.`);
        log(`Got ${added} item${added === 1 ? "" : "s"} from ${server.name}.`, "memory");
      }
    } catch (err) {
      if (quiet) throw err;
      setSyncMsg(err instanceof Error ? err.message : "Could not sync with that app.");
    }
  };


  /* ---- Auto sync engine: drains the offline queue, coalesced ---- */
  const buildSyncedConnectors = useCallback((): SyncedConnector[] => {
    // Before hydration the list is only presets; syncing it could tombstone
    // saved connectors that have not loaded yet.
    if (!serversHydratedRef.current) return [];
    const stamps = loadConnectorStamps();
    const now = Date.now();
    const out: SyncedConnector[] = [];
    const seen = new Set<string>();
    for (const server of serversRef.current) {
      if (!server.url) continue;
      seen.add(server.id);
      const hash = connectorHash(server);
      const stamp = stamps[server.id];
      const updatedAt = !stamp || stamp.hash !== hash || stamp.deleted ? now : stamp.updatedAt;
      stamps[server.id] = { hash, updatedAt, url: server.url };
      const { status: _status, ...rest } = server;
      out.push({ ...rest, updatedAt, deviceId: deviceId() } as SyncedConnector);
    }
    for (const [id, stamp] of Object.entries(stamps)) {
      if (seen.has(id) || !stamp.url) continue;
      if (!stamp.deleted) stamps[id] = { ...stamp, deleted: true, updatedAt: now };
      out.push({
        id, name: "Connector", url: stamp.url, token: "", headers: "", proxyUrl: "",
        scopes: [], paused: true, tools: [], note: "",
        updatedAt: stamps[id].updatedAt, deleted: true, deviceId: deviceId(),
      } as SyncedConnector);
    }
    saveConnectorStamps(stamps);
    return out;
  }, []);

  const applySyncedConnectors = useCallback((synced: SyncedConnector[]) => {
    if (!synced.length || !serversHydratedRef.current) return;
    const stamps = loadConnectorStamps();
    const byId = new Map(synced.map((c) => [c.id, c]));
    const current = serversRef.current;
    const next: McpServerConfig[] = [];
    const reconnect: McpServerConfig[] = [];
    for (const server of current) {
      const remote = byId.get(server.id);
      if (!remote) { next.push(server); continue; }
      byId.delete(server.id);
      if (remote.deleted) {
        stamps[server.id] = { hash: "", updatedAt: remote.updatedAt, deleted: true, url: remote.url };
        invalidateConnectionAttempt(server.id);
        void disconnectMcp(server.id);
        continue;
      }
      const { server: merged, needsReconnect } = mergeSyncedServer(server, remote);
      stamps[server.id] = { hash: connectorHash(merged), updatedAt: remote.updatedAt, url: merged.url };
      next.push(merged);
      if (needsReconnect) reconnect.push(merged);
    }
    for (const remote of byId.values()) {
      if (remote.deleted || !remote.url) continue;
      const added = {
        ...remote,
        status: remote.paused ? "not-tested" as const : "connecting" as const,
        note: remote.paused ? remote.note : "Connecting…",
      } as McpServerConfig;
      stamps[remote.id] = { hash: connectorHash(added), updatedAt: remote.updatedAt, url: remote.url };
      next.push(added);
      if (!added.paused) reconnect.push(added);
    }
    saveConnectorStamps(stamps);
    replaceServers(next);
    void mapPool(reconnect, 3,
      async (server) => { await testMcp(server, { quiet: true }); });
  }, [invalidateConnectionAttempt, replaceServers, testMcp]);

  const prefsSigRef = useRef("");
  const applyCloudPrefs = useCallback((prefs: CloudPrefs) => {
    const sig = JSON.stringify([prefs.preferredName,prefs.themeMode,prefs.voice,prefs.thinking,prefs.sounds,prefs.avatarUrl,prefs.ai]);
    if (!projectionChanged(prefsSigRef.current, sig)) return;
    prefsSigRef.current = sig;
    setPreferredName(prefs.preferredName); setThemeMode(prefs.themeMode);
    setVoice(prefs.voice); setThinking(prefs.thinking as ThinkingLevel);
    setSoundsOn(prefs.sounds); setSoundsEnabled(prefs.sounds); setCloudAvatar(prefs.avatarUrl); setAi(prefs.ai);
  }, []);
  useEffect(() => {
    const sig = JSON.stringify([preferredName,themeMode,voice,thinking,soundsOn,cloudAvatar,ai]);
    if (!prefsSigRef.current) { prefsSigRef.current = sig; return; }
    if (sig === prefsSigRef.current) return;
    prefsSigRef.current = sig;
    stampLocalPrefs({ preferredName, themeMode, voice, thinking, sounds: soundsOn, avatarUrl: cloudAvatar, ai });
    if (githubRef.current?.user) queueCloudSync(["memory"]);
  }, [preferredName, themeMode, voice, thinking, soundsOn, cloudAvatar, ai, queueCloudSync]);

  useEffect(() => { if (github?.user?.avatar) setCloudAvatar(github.user.avatar); }, [github?.user?.avatar]);
  // Name prefill: signed-in name fills empty preferred name once, then
  // cloud prefs sync carries it to every device (never empty for owner).
  useEffect(() => {
    if (preferredName.trim()) return;
    const first = deriveFirstName({ name: github?.user?.name, login: github?.user?.login });
    if (first) setPreferredName(first);
  }, [github?.user?.name, preferredName]);

  queueCloudSyncRef.current = queueCloudSync;
  const runAutoSync = useCallback(async (reason: string) => {
    if (syncRunningRef.current) { syncRerunRef.current = true; return; }
    // Realtime first: never start a sync round while talk connects
    // or is live, whatever triggered it. Jobs stay queued; the
    // after-talk drain below runs one coalesced round.
    if (shouldDeferSyncForRealtime(liveStateRef.current) || liveStartingRef.current) {
      syncDeferredRef.current = true;
      return;
    }
    const state = memoryRef.current;
    if (!state) return;
    if (!serversHydratedRef.current) {
      window.setTimeout(() => void runAutoSyncRef.current(reason), 1_000);
      return;
    }
    if (!acquireSyncLock(syncOwnerRef.current)) {
      window.setTimeout(() => void runAutoSyncRef.current(reason), 10_000);
      return;
    }
    syncRunningRef.current = true;
    try {
      const jobs = new Set(loadSyncQueue().map((j) => j.kind));
      // Periodic/focus runs always pull, so other-device changes arrive.
      if (reason !== "change") { jobs.add("memory"); jobs.add("automation"); jobs.add("mcp-memory"); }
      for (const kind of jobs) {
        // Talk started mid-round: stop here, remaining jobs stay
        // queued for the after-talk drain.
        if (shouldDeferSyncForRealtime(liveStateRef.current)) {
          syncDeferredRef.current = true;
          break;
        }
        try {
          if (kind === "memory") {
            if (!state.settings.cloudEnabled || state.settings.cloudMemoryExplicitOff) {
              completeSyncJob(kind); continue;
            }
            if (githubRef.current?.user) {
              const fenceAtStart = syncFenceRef.current.capture();
              const result = await syncAccountMemory(
                buildSyncedConnectors(), currentThreadAll(),
                buildCloudToolIndex(toolCandidates()),
                { id: activeChatRef.current, updatedAt: activeChatStampRef.current },
              );
              // Never apply a pre-talk snapshot into a live session:
              // no re-render/reconnect/declaration churn mid-talk.
              // The after-talk round re-merges from latest local.
              if (shouldDeferSyncForRealtime(liveStateRef.current)) {
                syncDeferredRef.current = true;
                break;
              }
              // Local state moved during the round: snapshot is stale.
              // Drop it (records already re-merged latest in memory.ts)
              // and re-run from latest local instead of applying
              // prefs/connectors/thread over newer realtime state.
              if (syncFenceRef.current.isStale(fenceAtStart)) {
                syncRerunRef.current = true;
                break;
              }
              applyMemory(result.state);
              applyCloudPrefs(result.prefs);
              applySyncedConnectors(result.connectors);
              const mergedThread = mergeThreadMessages(currentThreadAll(), result.thread);
              const activeChanged = result.activeChat.id
                && result.activeChat.id !== activeChatRef.current
                && result.activeChat.updatedAt > activeChatStampRef.current;
              if (activeChanged) activeChatStampRef.current = result.activeChat.updatedAt;
              if (threadSignature(mergedThread) !== threadSignature(currentThreadAll()) || activeChanged) {
                applyThread(
                  mergedThread,
                  githubRef.current?.user?.login ?? threadAccountRef.current,
                  activeChanged ? result.activeChat.id : activeChatRef.current,
                );
              }
            } else {
              const secret = await loadSyncSecret();
              if (!secret) { completeSyncJob(kind); continue; }
              const result = await syncCloudMemory(secret, { github: false });
              if (shouldDeferSyncForRealtime(liveStateRef.current)) {
                syncDeferredRef.current = true;
                break;
              }
              applyMemory(result.state);
            }
          } else if (kind === "automation") {
            const mem = memoryRef.current;
            if (!mem?.settings.cloud24 || mem.settings.scheduling24ExplicitOff
              || (!githubRef.current?.user && !(await loadSyncSecret()))) {
              completeSyncJob(kind); continue;
            }
            await uploadAutomation(true, { silent: true });
          } else if (kind === "mcp-memory") {
            const mem = memoryRef.current;
            if (!mem?.settings.syncServerId || (!mem.settings.syncRead && !mem.settings.syncWrite)) {
              completeSyncJob(kind); continue;
            }
            if (mem.settings.syncRead) await syncMcpMemory("pull", true);
            if (mem.settings.syncWrite) await syncMcpMemory("push", true);
          }
          completeSyncJob(kind);
        } catch {
          const retryAt = failSyncJob(kind);
          const cur = memoryRef.current;
          if (cur && !cur.settings.pendingSync
            && !shouldDeferSyncForRealtime(liveStateRef.current)) {
            // Bookkeeping only (the queue + retry timer below are the
            // real retry): a full/busy device must not throw out of
            // the catch as an unhandled rejection (audit 2027-01-02).
            await saveMemorySettings({ ...cur.settings, pendingSync: true })
              .then(applyMemory).catch(() => undefined);
          }
          log("Auto sync will retry by itself. Everything on this device is safe.", "memory");
          window.setTimeout(() => void runAutoSyncRef.current("retry"),
            Math.max(1_000, retryAt - Date.now()));
        }
      }
      const cur = memoryRef.current;
      if (cur?.settings.pendingSync && !loadSyncQueue().length
        && !shouldDeferSyncForRealtime(liveStateRef.current)) {
        await saveMemorySettings({ ...cur.settings, pendingSync: false })
          .then(applyMemory).catch(() => undefined);
      }
    } finally {
      syncRunningRef.current = false;
      releaseSyncLock(syncOwnerRef.current);
      if (syncRerunRef.current) {
        syncRerunRef.current = false;
        window.setTimeout(() => void runAutoSyncRef.current("change"), 400);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyMemory, applySyncedConnectors, applyThread, buildSyncedConnectors, currentThreadAll, log]);
  runAutoSyncRef.current = runAutoSync;

  /* 24/7 triggers: minute pull while open, visible/focus/online/pagehide,
     service-worker background-sync wakeups. Nobody taps Sync. */
  useEffect(() => {
    const kick = (reason: string) => void runAutoSyncRef.current(reason);
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") kick("interval"); }, AUTO_SYNC_INTERVAL_MS); // hidden tab: no sync churn, visible/focus catches up
    const onVisible = () => { if (document.visibilityState === "visible") kick("visible"); };
    const onFocus = () => kick("focus");
    const onOnline = () => { queueCloudSync(); };
    const onPageHide = () => {
      enqueueSync("memory"); enqueueSync("automation"); enqueueSync("mcp-memory");
      void registerBackgroundSync();
    };
    const onSwMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string })?.type === "starfall-auto-sync") kick("background");
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", onPageHide);
    navigator.serviceWorker?.addEventListener?.("message", onSwMessage);
    void registerBackgroundSync();
    const retryAt = nextSyncRetryAt();
    const retryTimer = retryAt
      ? window.setTimeout(() => kick("retry"), Math.max(1_000, retryAt - Date.now()))
      : null;
    kick("open");
    return () => {
      window.clearInterval(interval);
      if (retryTimer) window.clearTimeout(retryTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onPageHide);
      navigator.serviceWorker?.removeEventListener?.("message", onSwMessage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Talk ending drains deferred sync once, after a short quiet
     delay so the final transcript saves locally first. Restarting
     talk inside the delay keeps the deferred flag for next time. */
  const prevLiveStateRef = useRef(liveState);
  useEffect(() => {
    const prev = prevLiveStateRef.current;
    prevLiveStateRef.current = liveState;
    if (!syncDrainAfterLive(prev, liveState)) return;
    if (!syncDeferredRef.current && !loadSyncQueue().length) return;
    const timer = window.setTimeout(() => {
      syncDeferredRef.current = false;
      void runAutoSyncRef.current("after-live");
    }, SYNC_AFTER_LIVE_MS);
    return () => window.clearTimeout(timer);
  }, [liveState]);

  /* Connector edits sync themselves (hash guard stops status-only loops). */
  useEffect(() => {
    if (!serversHydratedRef.current) return;
    const signature = servers.filter((x) => x.url)
      .map((x) => `${x.id}:${connectorHash(x)}`).join("|");
    if (!connectorHashSeenRef.current) { connectorHashSeenRef.current = signature; return; }
    if (signature === connectorHashSeenRef.current) return;
    connectorHashSeenRef.current = signature;
    queueCloudSync(["memory", "automation"]);
  }, [servers, queueCloudSync]);

  useEffect(() => {
    if (!panelOpen) {
      // Restore scroll + focus only after the close slide finishes
      // (Shade Subtle-2): doing it instantly flashed the scrollbar and
      // the menu focus ring while the rail was still moving.
      const timer = window.setTimeout(() => {
        document.body.style.overflow = "";
        if (returnFocusRef.current) {
          returnFocusRef.current = false;
          menuBtnRef.current?.focus({ preventScroll: true });
        }
      }, shadeTokens.Time.Subtle[2]);
      return () => window.clearTimeout(timer);
    }
    const mq = window.matchMedia("(min-width: 881px)");
    if (mq.matches) {
      setPanelOpen(false);
      return;
    }
    // Warm the lazy Settings chunk while the drawer slides so tapping a
    // section never reveals a blank page under the lifting scrim.
    void loadSettings();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Focus after the open slide settles: focusing mid-slide dragged the
    // focus ring along with the rail (visible jitter/flash).
    const raf = window.setTimeout(() => panelCloseRef.current?.focus({ preventScroll: true }), shadeTokens.Time.Subtle[2]);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        // Topmost layer only (same rule as the Select dropdown fix):
        // with chat search open, Escape closes + clears the search
        // like its toggle does and keeps the rail open; a second
        // Escape closes the rail. Before this, one Escape closed the
        // whole rail and the stale filter was still there on reopen
        // (2026-12-30 audit).
        if (chatSearchOpenRef.current) {
          setChatSearchOpen(false);
          setChatSearch("");
          chatSearchBtnRef.current?.focus({ preventScroll: true });
          return;
        }
        returnFocusRef.current = true;
        playUiSound("panelClose");
        setPanelOpen(false);
        return;
      }
      if (e.key === "Tab" && sidePanelRef.current) {
        const focusable = Array.from(
          sidePanelRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey && (!active || active === first || !sidePanelRef.current.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (!active || active === last || !sidePanelRef.current.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    const onMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        returnFocusRef.current = false;
        setPanelOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    mq.addEventListener("change", onMediaChange);
    return () => {
      window.clearTimeout(raf);
      window.removeEventListener("keydown", onKeyDown);
      mq.removeEventListener("change", onMediaChange);
      // Overflow restore is owned by the close branch timer above (after
      // the slide); restoring here cut the dim/scrollbar in mid-motion.
      void prevOverflow;
    };
  }, [panelOpen]);

  const transitionToRoute = useCallback((next: Route, source: "navigate" | "history") => {
    const prev = routeRef.current;
    returnFocusRef.current = false;
    const panelWasOpen = panelOpenRef.current;
    if (panelWasOpen && sidePanelRef.current?.contains(document.activeElement)) {
      (document.activeElement as HTMLElement).blur();
    }
    if (routesEqual(prev, next)) {
      setPanelOpen(false);
      return;
    }

    if (source === "navigate") {
      unlockUiSounds();
      playUiSound("navigate");
    }

    // No page transition (Shifat 2026-12-30 22:33): instant jump cut.
    // Rail pill, mobile drawer/scrim and layout glides snap with the
    // page — no ease, no spring. Drawer motion stays when the drawer
    // itself is opened/closed without navigating.
    setPageJump(true);
    window.clearTimeout(pageJumpTimer.current);
    pageJumpTimer.current = window.setTimeout(() => setPageJump(false), 80);
    setPanelOpen(false);
    setRoute(next);
  }, []);

  useEffect(() => {
    const onHistoryChange = () => {
      transitionToRoute(parseRoute(window.location.hash), "history");
    };
    window.addEventListener("hashchange", onHistoryChange);
    window.addEventListener("popstate", onHistoryChange);
    return () => {
      window.removeEventListener("hashchange", onHistoryChange);
      window.removeEventListener("popstate", onHistoryChange);
      document.body.style.overflow = "";
    };
  }, [transitionToRoute]);

  useEffect(() => {
    const prev = prevRouteRef.current;
    prevRouteRef.current = route;
    if (route.page === "settings") {
      if (!prev || prev.page !== "settings" || prev.section !== route.section) {
        window.scrollTo({ top: 0, behavior: "auto" });
        setExpandedServerId(null);
        setMoreConnectorsOpen(false);
        setAddMemoryOpen(false);
      }
    } else if (prev && prev.page === "settings") {
      window.requestAnimationFrame(() => composerRef.current?.focus({ preventScroll: true }));
    }
  }, [route]);

  const navigate = useCallback((next: Route) => {
    const target = routeHash(next);
    if (next.page === "main" && (!window.location.hash || window.location.hash === "#")) {
      transitionToRoute(next, "navigate");
      return;
    }
    if (window.location.hash !== target) {
      window.history.pushState(null, "", target);
    }
    transitionToRoute(next, "navigate");
  }, [transitionToRoute]);

  const closePanel = (restoreFocus = false) => {
    returnFocusRef.current = restoreFocus;
    if (panelOpenRef.current) playUiSound("panelClose");
    // Drop rail focus before the slide so its ring doesn't travel with
    // the drawer; focus returns to the menu button after it settles.
    if (sidePanelRef.current?.contains(document.activeElement)) {
      (document.activeElement as HTMLElement).blur();
    }
    setPanelOpen(false);
  };

  const startNewChat = () => {
    for (const a of attachmentsRef.current) revokeUrl(a.previewUrl);
    for (const m of messagesRef.current) {
      for (const a of m.attachments ?? []) revokeUrl(a.previewUrl);
    }
    setAttachments([]);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setFileStatus(null);
    // New chat keeps past chats in Recents (ChatGPT-familiar): fold the
    // open chat into the full store, then start a fresh chat id.
    threadAllRef.current = currentThreadAll();
    const fresh = newChatId();
    activeChatRef.current = fresh;
    activeChatStampRef.current = Date.now();
    setActiveChatId(fresh);
    saveActiveChatLocal(threadAccountRef.current, fresh);
    saveThreadLocal(threadAccountRef.current, threadAllRef.current);
    threadDirtyRef.current = true;
    queueCloudSync(["memory"]);
    setThreadVersion((v) => v + 1);
    setMessages([]);
    setUserText("");
    setAgentText("");
    setTyped("");
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopiedMsgId(null);
    if (liveState === "off" && !demoListening) setStatus("Ready when you are.");
    const wasMain = route.page === "main";
    navigate({ page: "main" });
    if (wasMain) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      composerRef.current?.focus();
    }
  };

  const openChat = (chatId: string) => {
    threadAllRef.current = currentThreadAll();
    activeChatRef.current = chatId;
    activeChatStampRef.current = Date.now();
    setActiveChatId(chatId);
    saveActiveChatLocal(threadAccountRef.current, chatId);
    setMessages(toChatMsgs(threadAllRef.current, msgIdRef.current, chatId));
    msgIdRef.current += visibleThreadMessages(threadAllRef.current, chatId).length;
    setUserText(""); setAgentText(""); setTyped("");
    threadDirtyRef.current = true;
    queueCloudSync(["memory"]);
    navigate({ page: "main" });
    closePanel();
    composerRef.current?.focus();
  };

  /* Chat thread only: no second delete confirmation (Shifat
     2026-12-30). The trash tap deletes immediately; the Undo toast
     is the safety net instead of a confirm row. Account-data and
     forget-all confirmations stay — those are not chat threads. */
  const deleteChat = (chatId: string) => {
    const ae = document.activeElement;
    if (ae instanceof HTMLElement) {
      const rows = [...document.querySelectorAll<HTMLElement>("[data-chat-row]")];
      const row = ae.closest<HTMLElement>("[data-chat-row]");
      if (row && row.dataset.chatRow === chatId) {
        chatFocusReturnRef.current = {
          index: rows.indexOf(row),
          action: ae.dataset.chatAction ?? "delete",
        };
      }
    }
    const before = currentThreadAll();
    const account = threadAccountRef.current;
    const wasActive = chatId === activeChatRef.current;
    const title = chatSessions(before).find((c) => c.id === chatId)?.title;
    const next = deleteChatMessages(before, chatId, Date.now(), deviceId());
    // Where the delete itself lands the user; Undo returns to the
    // restored chat only from here, never steals a chat opened since.
    let fallbackId = "";
    if (wasActive) {
      const remaining = chatSessions(next);
      fallbackId = remaining[0]?.id ?? newChatId();
      applyThread(next, account, fallbackId);
    } else {
      threadAllRef.current = next;
      saveThreadLocal(threadAccountRef.current, next);
      setThreadVersion((v) => v + 1);
    }
    activeChatStampRef.current = Date.now();
    threadDirtyRef.current = true;
    queueCloudSync(["memory"]);
    log("Chat deleted.", "chat", {
      key: "chat-deleted",
      text: title ? `Deleted “${title}”` : "Chat deleted.",
      tone: "neutral",
      actionLabel: "Undo",
      onAction: () => {
        /* Merge the deleted chat back into the thread as it is NOW
           (visual+functional audit 2027-01-02): restoring the
           pre-delete snapshot yanked the user out of the chat they
           were reading into the restored one, and would lose any
           newer work / resurrect a second delete done since.
           Undo returns to the restored chat only when the delete
           itself moved the user to the fallback and they stayed
           there; otherwise the open chat (incl. a fresh empty one)
           stays open and the restored row simply reappears. */
        const nowMs = Date.now();
        if (threadAccountRef.current !== account) {
          // Account switched inside the toast dwell: restore into
          // that account's own slot, never the open account's UI.
          saveThreadLocal(account,
            restoreDeletedChat(loadThreadLocal(account), before, chatId, nowMs));
          log("Chat restored.", "chat");
          return;
        }
        const restored = restoreDeletedChat(
          currentThreadAll(), before, chatId, nowMs);
        const stayId = activeChatRef.current;
        if (wasActive && stayId === fallbackId) {
          applyThread(restored, account, chatId);
        } else if (chatSessions(restored).some((c) => c.id === stayId)) {
          applyThread(restored, account, stayId);
        } else {
          // Fresh empty chat open: applyThread would pick the newest
          // session and steal it, so store only, keep the greeting.
          threadAllRef.current = restored;
          saveThreadLocal(account, restored);
          setThreadVersion((v) => v + 1);
        }
        activeChatStampRef.current = nowMs;
        threadDirtyRef.current = true;
        queueCloudSync(["memory"]);
        log("Chat restored.", "chat");
      },
    });
  };

  // Full avatar image, never just initials: provider/GitHub/Gravatar
  // resolved server-side; if that misses, try GitHub candidates directly
  // (email local-part, then name slug — Cloudflare email often differs
  // from the GitHub login) as <img> before initials. onError advances.
  const [avatarTry, setAvatarTry] = useState(0);
  const avatarCandidates = (() => {
    const out: string[] = [];
    const push = (v: string) => { if (v && !out.includes(v)) out.push(v); };
    for (const raw of [github?.user?.avatar || "", cloudAvatar || ""]) {
      try {
        const u = new URL(raw);
        if (u.protocol === "https:" && ["lh3.googleusercontent.com","avatars.githubusercontent.com","www.gravatar.com","secure.gravatar.com"].includes(u.hostname)) {
          if (u.hostname === "avatars.githubusercontent.com" || u.hostname.includes("gravatar.com")) u.searchParams.set("s", "256");
          push(u.toString());
        }
      } catch { /* next candidate */ }
    }
    return out;
  })();
  const avatarKey = avatarCandidates.join("|");
  useEffect(() => { setAvatarTry(0); }, [avatarKey]);
  const avatarUrl = avatarCandidates[Math.min(avatarTry, Math.max(avatarCandidates.length - 1, 0))] ?? "";
  const avatarFailed = avatarTry >= avatarCandidates.length;
  const avatarInitials = (github?.user?.name || "✦").trim().split(/\s+/).slice(0,2).map((w) => w[0]?.toUpperCase()).join("") || "✦";
  const showInstallNav = !installed && (Boolean(installEvent) || isIos());
  const isSettings = route.page === "settings";
  const connectedCount = servers.filter((s) => s.status === "connected" && !s.paused).length;
  const hasThread = messages.length > 0 || Boolean(userText.trim()) || Boolean(agentText.trim());
  // Past chats (Recents): derived from the full store + open chat.
  void threadVersion;
  const allChatSessions = chatSessions(currentThreadAll());
  const visibleChatSessions = searchChatSessions(allChatSessions, chatSearch);
  useEffect(() => {
    const intent = chatFocusReturnRef.current;
    if (!intent) return;
    chatFocusReturnRef.current = null;
    const ae = document.activeElement;
    if (ae && ae !== document.body &&
      !(ae instanceof HTMLElement && ae.closest("[data-chat-row]"))) return;
    const remaining = [...document.querySelectorAll<HTMLElement>("[data-chat-row]")]
      .filter((row) => visibleChatSessions.some((x) => x.id === row.dataset.chatRow));
    const row = remaining[Math.min(intent.index, remaining.length - 1)];
    const target = row?.querySelector<HTMLElement>(`[data-chat-action="${intent.action}"]`)
      ?? row?.querySelector<HTMLElement>("button")
      ?? document.querySelector<HTMLElement>('button[aria-label="New chat"]');
    target?.focus({ preventScroll: true });
  }, [visibleChatSessions]);
  /* Selected chat must be findable (visual audit 2027-01-02): with
     many chats the active row sat deep below the list fold
     (row 18 of 24, list scrollTop 0), so the rail showed no
     selected row at all — every title read equal. Reveal it once
     per drawer open / desktop active-chat change, centred with
     neighbours as context; a row already fully visible (the one
     just tapped) never moves, and browsing the list is never
     yanked back because the reveal key is spent. */
  const railRevealRef = useRef<{ key: string; list: HTMLElement | null }>(
    { key: "", list: null });
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 881px)").matches;
    if (!panelOpen && !desktop) {
      railRevealRef.current = { key: "", list: null }; return;
    }
    const key = `${panelOpen ? "open" : "desk"}:${activeChatId}`;
    // Search filtering the open chat out clamps the list scroll to
    // the top; the spent key then blocked the reveal on clear, so
    // the selected row stayed lost below the fold (measured
    // 2027-01-02: clear after 1 result, scrollTop 0, active row 18
    // invisible; the no-results path remounted and revealed fine).
    // While the filter hides the open chat, un-spend the reveal so
    // clearing (or closing search) centres it again. Browsing is
    // untouched: unfiltered, the row is always in the list.
    if (chatSearch &&
      !visibleChatSessions.some((chat) => chat.id === activeChatId)) {
      railRevealRef.current = { key: "", list: null };
    }
    // Wait out the enter morph (Subtle-2): read mid-enter, the list
    // height and row offsets are still settling and a deep row can
    // measure inside the fold, spending the reveal (measured on
    // desktop first paint; the drawer path settled by tap time).
    const timer = window.setTimeout(() => {
      const list = sidePanelRef.current?.querySelector<HTMLElement>(".rail-chat-list");
      const row = list?.querySelector<HTMLElement>(".rail-chat-row.is-active");
      if (!list || !row) return;
      // Same key on the same list node = already revealed, never
      // yank browsing. A remounted list (sessions arriving after
      // first paint) starts at scrollTop 0, so it earns a reveal.
      if (railRevealRef.current.key === key &&
        railRevealRef.current.list === list) return;
      railRevealRef.current = { key, list };
      const layoutTop = (el: HTMLElement) => {
        let top = 0; let node: HTMLElement | null = el;
        while (node) { top += node.offsetTop; node = node.offsetParent as HTMLElement | null; }
        return top;
      };
      const rowTop = layoutTop(row) - layoutTop(list);
      if (rowTop >= list.scrollTop &&
        rowTop + row.offsetHeight <= list.scrollTop + list.clientHeight) return;
      const max = list.scrollHeight - list.clientHeight;
      list.scrollTop = Math.max(0, Math.min(max,
        rowTop - (list.clientHeight - row.offsetHeight) / 2));
    }, shadeTokens.Time.Subtle[2]);
    return () => window.clearTimeout(timer);
  }, [panelOpen, activeChatId, visibleChatSessions, chatSearch]);
  useEffect(() => {
    const intent = scheduleFocusReturnRef.current;
    if (!intent || !memory) return;
    scheduleFocusReturnRef.current = null;
    const ae = document.activeElement;
    if (ae && ae !== document.body &&
      !(ae instanceof HTMLElement && ae.closest("[data-schedule-row]"))) return;
    const remaining = [...document.querySelectorAll<HTMLElement>("[data-schedule-row]")]
      .filter((row) => memory.schedules.some((x) => !x.deleted && x.id === row.dataset.scheduleRow));
    const row = remaining[Math.min(intent.index, remaining.length - 1)];
    const target = row?.querySelector<HTMLElement>('[data-schedule-action="delete"]')
      ?? document.querySelector<HTMLElement>('input[aria-label="New schedule in plain words"]');
    target?.focus({ preventScroll: true });
  }, [memory?.schedules]);
  useEffect(() => {
    const intent = mcpKeyFocusReturnRef.current;
    if (!intent) return;
    mcpKeyFocusReturnRef.current = null;
    const ae = document.activeElement;
    if (ae && ae !== document.body &&
      !(ae instanceof HTMLElement && ae.closest("[data-mcp-key-row]"))) return;
    const remaining = [...document.querySelectorAll<HTMLElement>("[data-mcp-key-row]")]
      .filter((row) => mcpKeys.some((x) => x.id === row.dataset.mcpKeyRow));
    const row = remaining[Math.min(intent.index, remaining.length - 1)];
    const target = row?.querySelector<HTMLElement>('[data-mcp-key-action="revoke"]')
      ?? document.querySelector<HTMLElement>("[data-mcp-key-create]");
    target?.focus({ preventScroll: true });
  }, [mcpKeys]);
  useEffect(() => {
    const intent = memoryFocusReturnRef.current;
    if (!intent || !memory) return;
    memoryFocusReturnRef.current = null;
    const ae = document.activeElement;
    if (ae && ae !== document.body &&
      !(ae instanceof HTMLElement && ae.closest("[data-memory-row]"))) return;
    const remaining = [...document.querySelectorAll<HTMLElement>("[data-memory-row]")]
      .filter((row) => visibleRecords(memory.records).some((x) => x.id === row.dataset.memoryRow));
    const row = remaining[Math.min(intent.index, remaining.length - 1)];
    const target = row?.querySelector<HTMLElement>('[data-memory-action="forget"]')
      ?? document.querySelector<HTMLElement>("[data-memory-add]");
    target?.focus({ preventScroll: true });
  }, [memory?.records]);
  useEffect(() => {
    const intent = attachmentFocusReturnRef.current;
    if (!intent) return;
    attachmentFocusReturnRef.current = null;
    const ae = document.activeElement;
    if (ae && ae !== document.body &&
      !(ae instanceof HTMLElement && ae.closest("[data-attachment-chip]"))) return;
    const remaining = [...document.querySelectorAll<HTMLElement>("[data-attachment-chip]")]
      .filter((chip) => attachments.some((x) => x.id === chip.dataset.attachmentChip));
    const chip = remaining[Math.min(intent.index, remaining.length - 1)];
    const target = chip?.querySelector<HTMLElement>('[data-attachment-action="remove"]')
      ?? document.querySelector<HTMLElement>("[data-attachment-add]");
    target?.focus({ preventScroll: true });
  }, [attachments]);
  const activeWorking = listening || liveState === "connecting" || busy;
  // All status — outcomes anywhere, ongoing Listening/Connecting/
  // Working on the Hello homepage only — is the stacked bottom-center
  // popup stack (ToastStack); no top or inline status label anymore.

  const copyAssistantMessage = async (id: number, text: string) => {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "0";
      ta.style.left = `-${shadeTokens.Space["14XL"] * 25}px`;
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      try {
        ta.select();
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      } finally {
        ta.remove();
      }
    }
    if (ok) {
      setCopiedMsgId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedMsgId((cur) => (cur === id ? null : cur));
        copyTimerRef.current = null;
      }, 1800);
      if (status.startsWith("Could not copy")) {
        setStatus("Ready when you are.");
      }
      pushToast({ key: "copy", text: "Copied.", tone: "success" });
      playUiSound("success");
    } else {
      setStatus("Could not copy. Select the text to copy it.");
      playUiSound("error");
    }
  };

  const renderAttachmentIcon = (kind: AttachmentKind, name: string) => {
    if (kind === "audio") return <FileAudio size={18} weight="regular" aria-hidden="true" />;
    if (kind === "video") return <FileVideo size={18} weight="regular" aria-hidden="true" />;
    if (kind === "text") return <FileText size={18} weight="regular" aria-hidden="true" />;
    if (name.toLowerCase().endsWith(".pdf")) return <FilePdf size={18} weight="regular" aria-hidden="true" />;
    return <FileIcon size={18} weight="regular" aria-hidden="true" />;
  };
  const savedMemoryCount = memory ? visibleRecords(memory.records).length : 0;
  const activeScheduleCount = memory ? memory.schedules.filter((x) => !x.deleted && x.enabled).length : 0;

  const requestNotifications = async () => {
    const perm = readNotifPermission();
    setNotifPerm(perm);
    if (perm === "unsupported") {
      setNotifMsg("This browser doesn't support notifications.");
      return;
    }
    if (perm === "granted") {
      setNotifMsg("Notifications are on.");
      return;
    }
    if (perm === "denied") {
      setNotifMsg("Blocked in browser settings. Allow notifications there to get alerts.");
      return;
    }
    try {
      const next = await Notification.requestPermission();
      setNotifPerm(next);
      if (next === "granted") setNotifMsg("Notifications turned on.");
      else if (next === "denied") setNotifMsg("Notifications blocked. Allow them in browser settings anytime.");
      else setNotifMsg("Notification prompt dismissed.");
    } catch {
      setNotifMsg("Could not ask for notification permission.");
    }
  };

  // Snapshot for app-state context (no secrets, ever).
  appStateRef.current =
    `screen=${route.page === "main" ? "home" : `settings/${route.section ?? "list"}`}; ` +
    `theme=${themeMode}/${resolvedTheme}; sounds=${soundsOn ? "on" : "off"}; voice=${voice}; ` +
    `account=${github?.user ? `signed in as ${github.user.login}` : "not signed in"}; ` +
    `aiKey=${keyReady ? "ready" : "missing"}; upsy=${upsyConnected ? "connected" : "not connected"}; ` +
    `connectors=${servers.map((x) => `${x.name}:${x.paused ? "paused" : x.status}:${x.tools.length} actions`).join(", ") || "none"}; ` +
    `memory=${memory ? `${memory.settings.enabled ? "on" : "off"}, cloud ${memory.settings.cloudEnabled ? "on" : "off"}, ${savedMemoryCount} saved` : "loading"}; ` +
    `schedules=${activeScheduleCount} active, always-on ${memory?.settings.cloud24 ? "on" : "off"}, paused ${memory?.settings.schedulesPaused ? "yes" : "no"}; ` +
    `thread=${messages.length} messages saved per account; ` +
    `installed=${installed ? "yes" : "no"}; notifications=${notifPerm}`;

  /**
   * Whole-PWA executor: router/Live (or typed/demo plain words) operates
   * every Starfall setting/connector/account action on demand. Risky
   * changes park for a spoken yes; identity/secret/permission steps are
   * opened for the person's own tap and said plainly. No manual setup.
   */
  const executeAppAction = async (
    action: string, intent: DispatchIntent,
  ): Promise<Record<string, unknown>> => {
    const baseActions = [
      "internal_remember", "internal_recall", "internal_forget", "internal_forget_everything",
      "internal_schedule", "internal_schedules_list", "internal_schedule_cancel",
      "internal_confirm", "internal_cancel",
    ];
    if (baseActions.includes(action)) return executeInternal(action, intent);
    const text = intent.text;
    const args = intent.args ?? {};
    const t = text.toLowerCase();
    const confirmed = args._confirmed === true;
    const park = (label: string) => {
      pendingInternalRef.current = { action, intent, label };
      return { needs_confirmation: true, message: `Just to be safe: ${label}. Say yes to confirm.` };
    };
    const findServer = () => {
      const wanted = argString(args, "connector", "server", "name").toLowerCase();
      const pool = serversRef.current;
      if (wanted) {
        return pool.find((x) => x.name.toLowerCase() === wanted)
          ?? pool.find((x) => x.name.toLowerCase().includes(wanted) || wanted.includes(x.name.toLowerCase()));
      }
      return pool.find((x) => x.name.length > 2 && t.includes(x.name.toLowerCase()));
    };
    const ensureUpsy = ensureUpsyServer;
    const statusText = () => {
      const connected = serversRef.current.filter((x) => x.status === "connected" && !x.paused);
      return [
        github?.user ? `Signed in as ${github.user.login}.` : "Not signed in (this device only).",
        keyReady ? "AI key ready." : "AI key missing — say get my key and I will open it.",
        connected.length
          ? `Connectors ready: ${connected.map((x) => `${x.name} (${x.tools.length} actions)`).join(", ")}.`
          : "No connector connected yet.",
        memory
          ? `Memory ${memory.settings.enabled ? "on" : "off"}, ${savedMemoryCount} saved, cloud sync ${memory.settings.cloudEnabled ? "on" : "off"}.`
          : "Memory loading.",
        `${activeScheduleCount} schedules active, always-on ${memory?.settings.cloud24 ? "on" : "off"}.`,
        `${themeMode} theme, sounds ${soundsOn ? "on" : "off"}${installed ? ", installed as app" : ""}.`,
      ].join(" ");
    };

    switch (action) {

      case "internal_ai_settings": {
        const setting = argString(args, "setting", "field").toLowerCase();
        const value = argString(args, "value", "model", "voice", "level");
        if (!setting && !value) return { result: `Gemini ${ai.geminiModel}, voice ${voice}, thinking ${thinking.toLowerCase()}, creativity ${ai.geminiCreativity}, replies ${ai.geminiLength}. ChatGPT model ${ai.chatgptModel || "plan default"}, reasoning ${ai.chatgptReasoning}, replies ${ai.chatgptLength}.` };
        if (/voice/.test(setting)) {
          const v = LIVE_VOICES.find((x) => x.toLowerCase() === value.toLowerCase());
          if (!v) return { error: `Pick a voice like ${LIVE_VOICES.slice(0, 6).join(", ")}.` };
          setVoice(v); try { localStorage.setItem(STORAGE_KEYS.voice, v); } catch { /* private mode */ }
          return { result: `Voice set to ${v}.` };
        }
        if (/thinking/.test(setting)) {
          const level = value.toUpperCase();
          if (!["MINIMAL", "LOW", "MEDIUM", "HIGH"].includes(level)) return { error: "Thinking: minimal, low, medium, or high." };
          setThinking(level as ThinkingLevel);
          return { result: `Thinking ${level.toLowerCase()}.` };
        }
        const next = sanitizeAiSettings({ ...ai,
          ...(setting.includes("gemini") && setting.includes("model") ? { geminiModel: GEMINI_MODELS.find((m) => value.toLowerCase().includes("lite") ? m.id.includes("lite") : m.id === value)?.id ?? value } : {}),
          ...(setting.includes("creativ") ? { geminiCreativity: value.toLowerCase() } : {}),
          ...(setting.includes("gemini") && setting.includes("length") ? { geminiLength: value.toLowerCase() } : {}),
          ...(setting.includes("chatgpt") && setting.includes("model") ? { chatgptModel: value === "default" ? "" : value } : {}),
          ...(setting.includes("reason") ? { chatgptReasoning: value.toLowerCase() } : {}),
          ...(setting.includes("chatgpt") && setting.includes("length") ? { chatgptLength: value.toLowerCase() } : {}),
        });
        setAi(next);
        return { result: `Saved. Gemini ${next.geminiModel}, creativity ${next.geminiCreativity}, replies ${next.geminiLength}. ChatGPT ${next.chatgptModel || "plan default"}, reasoning ${next.chatgptReasoning}, replies ${next.chatgptLength}.` };
      }
      case "internal_chatgpt": {
        const change = argString(args, "change", "action").toLowerCase() || t;
        if (/disconnect|remove/.test(change)) {
          if (!confirmed) return park("disconnect ChatGPT");
          // Deadline + honest failure, same as the settings button: a
          // hung/failed DELETE must not claim disconnected (audit
          // 2027-01-02) — the plan would still answer typed replies.
          const del = await fetchWithTimeout("/api/chatgpt", { method: "DELETE" }, 20_000).catch(() => null);
          if (!del?.ok) return { error: "ChatGPT could not disconnect just now. It is still connected; try again in a moment." };
          setChatgpt({ connected: false });
          return { result: "ChatGPT disconnected. Gemini is your lane again." };
        }
        if (/connect|sign/.test(change)) { navigate({ page: "settings", section: "key" }); return { result: "Open AI key, then Continue with ChatGPT. Plus or Pro can share usage." }; }
        const d = await fetchWithTimeout("/api/chatgpt", {}, 10_000).then((r) => r.ok ? r.json() : null).catch(() => null);
        if (!d) return { error: "Could not check ChatGPT just now. Nothing changed; try again in a moment." };
        setChatgpt(d);
        return { result: d.connected ? `ChatGPT connected, ${d.modelName ?? "GPT"} answering typed replies.` : "ChatGPT not connected. Plus or Pro can connect; Free cannot share usage yet." };
      }
      case "internal_chats": {
        const change = argString(args, "change", "action").toLowerCase() || t;
        const match = argString(args, "match", "title", "query").toLowerCase();
        const sessions = chatSessions(currentThreadAll());
        const found = match ? sessions.find((c) => c.title.toLowerCase().includes(match)) : sessions[0];
        if (/delete|remove/.test(change)) {
          if (!found) return { error: "Which chat should I delete?" };
          if (!confirmed) return park(`delete chat "${found.title}"`);
          deleteChat(found.id);
          return { result: `Deleted chat "${found.title}".` };
        }
        if (/open|continue/.test(change)) {
          if (!found) return { error: "Which chat should I open?" };
          openChat(found.id); navigate({ page: "main" });
          return { result: `Opened "${found.title}".` };
        }
        const list = (match ? sessions.filter((c) => c.title.toLowerCase().includes(match)) : sessions).slice(0, 10);
        return { result: list.length ? `Chats: ${list.map((c) => c.title).join("; ")}.` : "No saved chats yet." };
      }
      case "internal_api_catalog":
        return { result: API_CATALOG.map((e) => `${e.methods} ${e.route} — ${e.does}`).join("\n") };
      case "internal_api_call": {
        const route = argString(args, "route", "path", "url");
        const method = (argString(args, "method") || "GET").toUpperCase();
        let body: unknown = null;
        const rawBody = argString(args, "body", "json", "data");
        if (rawBody) { try { body = JSON.parse(rawBody); } catch { return { error: "Body must be JSON." }; } }
        const gate = apiCallGate(route, method, body);
        if (gate.risk === "refuse") return { error: `Refused: ${gate.why}.` };
        if (gate.risk === "confirm" && !confirmed) return park(`${method} ${route} (${gate.why})`);
        const res = await fetchWithTimeout(apiCallUrl(route), {
          method, credentials: "same-origin",
          headers: body ? { "Content-Type": "application/json" } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        }, 30_000).catch(() => null);
        if (!res) return { error: "Could not reach that API." };
        const textOut = (await res.text().catch(() => "")).slice(0, 4000);
        return res.ok ? { result: textOut || "Done." } : { error: `API answered ${res.status}: ${textOut.slice(0, 300)}` };
      }
      case "internal_navigate": {
        const section = sectionFrom(text, args);
        if (!section) return { error: "Which screen? Home, settings, connectors, memory, schedules, account…" };
        if (section === "home") navigate({ page: "main" });
        else if (section === "settings") navigate({ page: "settings", section: null });
        else navigate({ page: "settings", section });
        return { result: section === "home" ? "Home." : `Opened ${section === "key" ? "AI key" : section}.` };
      }
      case "internal_new_chat":
        startNewChat();
        return { result: "New chat. Ready when you are." };
      case "internal_sidebar": {
        const open = argBool(args, text, "open") ?? !panelOpen;
        setPanelOpen(open);
        return { result: open ? "Menu open." : "Menu closed." };
      }
      case "internal_status":
        return { result: statusText() };
      case "internal_help":
        return { result: "Just tell me what you want. I can talk and act through your connected apps and Upsy, remember things, set schedules that run even when closed, and operate Starfall itself — theme, sounds, name, voice, connectors, memory, account, install. You never need to find a setting. Risky things always ask your yes first." };
      case "internal_setup": {
        const done: string[] = [];
        const left: string[] = [];
        const mem = memoryRef.current;
        if (mem && (!mem.settings.enabled || !mem.settings.cloudEnabled || !mem.settings.cloud24)) {
          touchMemory(await saveMemorySettings({
            ...mem.settings, enabled: true, cloudEnabled: true, cloud24: true,
            cloudMemoryExplicitOff: false, scheduling24ExplicitOff: false,
          }));
          done.push("memory, cloud sync and always-on schedules on");
        } else done.push("memory and always-on schedules already on");
        const upsy = await ensureUpsy();
        const targets = serversRef.current.filter((x) => x.url && !x.paused);
        for (const server of targets) await testMcp(server);
        if (targets.length) done.push(`reconnected ${targets.map((x) => x.name).join(", ")}`);
        if (!upsy) left.push("Upsy sign-in (say connect Upsy)");
        if (github?.user) {
          try {
            const r = await syncAccountMemory();
            applyMemory(r.state);
            await uploadAutomation(true, { silent: true });
            done.push("account memory synced");
          } catch { left.push("account sync when back online"); }
        } else left.push("Cloudflare sign-in for cloud memory (say sign me in)");
        if (!keyReady) left.push("free AI key paste (say get my key)");
        if (notifPerm === "default") left.push("notification permission (say turn on notifications)");
        log(`Auto-setup: ${done.join("; ")}${left.length ? `. Left: ${left.join("; ")}` : ""}.`, "starfall");
        return { result: `Setup done: ${done.join("; ")}.${left.length ? ` Only your own tap is left for: ${left.join("; ")}.` : " Everything is ready."}` };
      }
      case "internal_theme": {
        const theme = themeFrom(text, args);
        if (!theme) return { error: "Light, dark, or system theme?" };
        setThemeMode(theme);
        return { result: `${theme === "system" ? "System" : theme === "light" ? "Light" : "Dark"} theme on.` };
      }
      case "internal_sounds": {
        const enabled = argBool(args, text, "enabled", "on") ?? !soundsOn;
        setSoundsOn(enabled);
        setSoundsEnabled(enabled);
        if (enabled) { unlockUiSounds(); playUiSound("success"); }
        return { result: enabled ? "Sounds on." : "Sounds off." };
      }
      case "internal_name": {
        const name = (argString(args, "name", "firstName")
          || text.replace(/.*\b(?:call me|my name is|name is)\b/i, "").trim())
          .split(/\s+/)[0]?.replace(/[^A-Za-z'-]/g, "") ?? "";
        if (!name) return { error: "What name should I greet you with?" };
        const pretty = name.charAt(0).toUpperCase() + name.slice(1);
        setPreferredName(pretty);
        try { localStorage.setItem(STORAGE_KEYS.preferredName, pretty); } catch { /* private mode */ }
        return { result: `Hello, ${pretty}! Name saved.` };
      }
      case "internal_voice": {
        const wanted = argString(args, "voice").toLowerCase()
          || LIVE_VOICES.find((v) => t.includes(v.toLowerCase()))?.toLowerCase() || "";
        const voiceName = LIVE_VOICES.find((v) => v.toLowerCase() === wanted);
        if (!voiceName) return { error: `Pick a voice like ${LIVE_VOICES.slice(0, 6).join(", ")}.` };
        setVoice(voiceName);
        try { localStorage.setItem(STORAGE_KEYS.voice, voiceName); } catch { /* private mode */ }
        return { result: `Voice set to ${voiceName}${liveState === "live" ? " from your next talk" : ""}.` };
      }
      case "internal_thinking": {
        const level = /low|deep|smart/.test(`${argString(args, "level")} ${t}`) ? "LOW" : "MINIMAL";
        setThinking(level as ThinkingLevel);
        try { localStorage.setItem(STORAGE_KEYS.thinking, level); } catch { /* private mode */ }
        return { result: level === "LOW" ? "Deeper thinking on." : "Fast thinking on." };
      }
      case "internal_memory_settings": {
        const mem = memoryRef.current;
        if (!mem) return { error: "Memory is still loading." };
        const setting = `${argString(args, "setting")} ${t}`;
        const enabled = argBool(args, text, "enabled", "on");
        const key = /cloud|sync/.test(setting) ? "cloudEnabled"
          : /auto/.test(setting) ? "autoSave" : "enabled";
        const next = enabled ?? !mem.settings[key];
        if (!next && !confirmed) return park(`turn ${key === "enabled" ? "memory" : key === "cloudEnabled" ? "cloud sync" : "auto-remember"} off`);
        touchMemory(await saveMemorySettings({
          ...mem.settings, [key]: next,
          ...(key === "cloudEnabled" ? { cloudMemoryExplicitOff: !next } : {}),
        }));
        return { result: `${key === "enabled" ? "Memory" : key === "cloudEnabled" ? "Cloud sync" : "Auto-remember"} ${next ? "on" : "off"}.` };
      }
      case "internal_memory_sync":
      case "internal_account_sync": {
        queueCloudSync();
        await runAutoSyncRef.current("voice");
        if (shouldDeferSyncForRealtime(liveState)) {
          return { result: "Sync is queued and runs right after we finish talking, so it never fights the conversation. Everything on this device is safe." };
        }
        const mem = memoryRef.current;
        return { result: mem?.settings.pendingSync
          ? "Sync is queued and will retry automatically. Everything on this device is safe."
          : "Everything syncs automatically in the background — memory, connectors and schedules are up to date." };
      }
      case "internal_memory_export":
        exportMemoryFile();
        return { result: "Memory copy downloaded. Keep it somewhere safe." };
      case "internal_memory_edit": {
        const mem = memoryRef.current;
        const match = argString(args, "match", "old");
        const replacement = argString(args, "text", "new", "replacement");
        const found = mem ? recallMemories(mem.records, match || text, 1)[0] : undefined;
        if (!found) return { error: "No saved memory matched that." };
        if (!replacement) return { error: `Found: ${found.text}. What should it say instead?` };
        const updated = await updateMemory(found.id, replacement);
        touchMemory(updated.state);
        if (!updated.record) return { error: updated.reason ?? "I could not save that." };
        return { result: `Updated memory: ${updated.record.text}` };
      }
      case "internal_memory_undo": {
        if (!lastSavedId) return { error: "Nothing just remembered to undo." };
        try {
          touchMemory(await deleteMemory(lastSavedId));
        } catch {
          return { error: "Starfall could not forget that just now. It is still saved; try again in a moment." };
        }
        setLastSavedId(null);
        return { result: "Undone. I forgot that." };
      }
      case "internal_schedules_settings": {
        const mem = memoryRef.current;
        if (!mem) return { error: "Schedules are still loading." };
        const setting = `${argString(args, "setting")} ${t}`;
        const enabled = argBool(args, text, "enabled", "on");
        if (/notif/.test(setting)) {
          await requestNotifications();
          return { result: notifMsg || `Notifications: ${readNotifPermission()}.` };
        }
        if (/always|24|overnight|closed/.test(setting) && !/key/.test(setting)) {
          const next = enabled ?? !mem.settings.cloud24;
          if (!next && !confirmed) return park("turn always-on schedules off");
          await uploadAutomation(next);
          return { result: cloud24Msg || `Always-on schedules ${next ? "on" : "off"}.` };
        }
        if (/key/.test(setting)) {
          const next = enabled ?? !mem.settings.cloudKeyVault;
          if (next && !confirmed) return park("keep your AI key in the encrypted cloud vault for overnight actions");
          touchMemory(await saveMemorySettings({ ...mem.settings, cloudKeyVault: next }));
          if (mem.settings.cloud24) await uploadAutomation(true, { silent: true })
            .catch(() => queueCloudSync(["automation"]));
          return { result: `AI key overnight ${next ? "on" : "off"}.` };
        }
        const paused = /pause/.test(setting) ? (enabled ?? true) : !(enabled ?? !mem.settings.schedulesPaused);
        touchMemory(await saveMemorySettings({ ...mem.settings, schedulesPaused: paused, schedulesPausedAt: Date.now() }));
        return { result: paused ? "All schedules paused." : "Schedules resumed." };
      }
      case "internal_schedule_update": {
        const mem = memoryRef.current;
        const match = argString(args, "match", "schedule", "title");
        const change = `${argString(args, "change", "action")} ${t}`;
        const schedule = (mem?.schedules ?? []).filter((x) => !x.deleted).find((x) =>
          (match && `${x.title} ${x.actionText}`.toLowerCase().includes(match.toLowerCase()))
          || x.title.toLowerCase().split(" ").some((w) => w.length > 3 && t.includes(w))
          || x.actionText.toLowerCase().split(" ").some((w) => w.length > 4 && t.includes(w)));
        if (!schedule) return { error: "No schedule matched that. Say list my schedules." };
        if (/delete|remove|cancel/.test(change)) {
          if (!confirmed) return park(`delete schedule “${schedule.title}”`);
          if (!await deleteScheduleHonest(schedule)) {
            return { error: "Starfall could not delete that schedule just now. It is still scheduled; try again in a moment." };
          }
          return { result: `Deleted schedule: ${schedule.title}.` };
        }
        if (/run|now/.test(change)) {
          await runScheduleRef.current(schedule, confirmed);
          return { result: `Running: ${schedule.title}.` };
        }
        if (/trust/.test(change)) {
          const next = argBool(args, text, "enabled", "trusted") ?? !schedule.trusted;
          if (next && !confirmed) return park(`trust “${schedule.title}” to send/delete without asking`);
          await upsertSchedule({ ...schedule, trusted: next, updatedAt: Date.now() });
          return { result: `${schedule.title} ${next ? "trusted" : "will ask first again"}.` };
        }
        if (/always|cloud|device/.test(change)) {
          const cloud = !/device|only here/.test(change);
          await upsertSchedule({ ...schedule, cloud, updatedAt: Date.now() });
          return { result: `${schedule.title}: ${cloud ? "always-on" : "this device only"}.` };
        }
        if (/snooze/.test(change)) {
          await upsertSchedule({ ...schedule, nextRunAt: Date.now() + 30 * 60_000, updatedAt: Date.now() });
          return { result: `Snoozed 30 minutes: ${schedule.title}.` };
        }
        const enabled = /resume|unpause|enable/.test(change) ? true
          : /pause|disable/.test(change) ? false : !schedule.enabled;
        await upsertSchedule({
          ...schedule, enabled, updatedAt: Date.now(),
          nextRunAt: enabled ? computeNextRun({ ...schedule, enabled: true }) : schedule.nextRunAt,
        });
        return { result: `${schedule.title} ${enabled ? "resumed" : "paused"}.` };
      }
      case "internal_event_schedule": {
        const condition = argString(args, "condition", "when");
        const actionText = argString(args, "action", "then", "do");
        const server = findServer() ?? serversRef.current.find((x) => x.status === "connected" && x.tools.some((tool) => tool.scope === "read" && tool.allowed));
        const toolName = argString(args, "tool")
          || server?.tools.find((tool) => tool.scope === "read" && tool.allowed)?.name || "";
        if (!condition || !actionText || !server || !toolName) {
          return { error: "I need a connected app to check, what to watch for, and what to do. Connect one first, or say it like: when new mail from my bank, remind me to check it." };
        }
        await upsertSchedule(makeEventSchedule({
          title: actionText, actionText, serverId: server.id, tool: toolName,
          condition, pollMinutes: 15,
        }));
        return { result: `Automatic schedule set: when ${condition}, then ${actionText}.` };
      }
      case "internal_connectors_list": {
        const list = serversRef.current.filter((x) => x.url || x.status === "connected");
        return { result: list.length
          ? list.map((x) => `${x.name}: ${x.paused ? "paused" : plainServerStatus(x)}, ${x.tools.length} actions`).join("; ")
          : "No connectors yet. Say connect Upsy, or give me a connector link." };
      }
      case "internal_connector_connect": {
        if (/upsy/.test(t) || argString(args, "connector").toLowerCase() === "upsy") {
          const upsy = await ensureUpsy();
          if (!upsy) return executeAppAction("internal_upsy_connect", intent);
          await testMcp(upsy);
          const after = serversRef.current.find((x) => x.id === "upsy-mcp");
          return { result: after?.status === "connected" ? `Upsy connected, ${after.tools.length} actions ready.` : "Upsy could not connect. Say connect Upsy to sign in again." };
        }
        const server = findServer();
        const targets = server ? [server] : serversRef.current.filter((x) => x.url && !x.paused);
        if (!targets.length) return { error: "No saved connector link yet. Give me a link, or say connect Upsy." };
        for (const target of targets) await testMcp({ ...target, paused: false });
        const ready = serversRef.current.filter((x) => targets.some((y) => y.id === x.id) && x.status === "connected");
        return { result: ready.length
          ? `Connected: ${ready.map((x) => `${x.name} (${x.tools.length} actions)`).join(", ")}.`
          : "Could not connect. Check the connector is awake, then say connect again." };
      }
      case "internal_connector_pause": {
        const server = findServer();
        if (!server) return { error: "Which connector? Say list connectors." };
        const paused = argBool(args, text, "paused") ?? (/resume|unpause/.test(t) ? false : true);
        updateServer(server.id, { paused });
        if (paused) void disconnectMcp(server.id);
        else void testMcp({ ...server, paused: false });
        return { result: `${server.name} ${paused ? "paused" : "resumed and connecting"}.` };
      }
      case "internal_connector_add": {
        const url = urlFrom(text, args);
        if (!url) return { error: "Give me the connector link and I will add and connect it." };
        const name = argString(args, "name", "connector") || "New connector";
        const created = { ...newMcpServer(), name, url };
        updateServers((list) => [...list, created]);
        await testMcp(created);
        const after = serversRef.current.find((x) => x.id === created.id);
        return { result: after?.status === "connected"
          ? `${name} added and connected, ${after.tools.length} actions ready.`
          : `${name} added, but it did not answer yet. Say connect ${name} to retry.` };
      }
      case "internal_connector_remove": {
        const server = findServer();
        if (!server) return { error: "Which connector should I remove?" };
        if (!confirmed) return park(`remove connector ${server.name}`);
        if (server.id === "upsy-mcp") {
          const gone = await fetchWithTimeout(UPSY_DISCONNECT_PATH,
            { method: "POST", credentials: "same-origin" }, 15_000)
            .then((res) => res.ok).catch(() => false);
          if (!gone) return { error: "Could not disconnect Upsy. It is still connected; try again in a moment." };
          upsyStatusCacheRef.current = { at: Date.now(), connected: false };
          setUpsyConnected(false);
          invalidateConnectionAttempt(server.id);
          void disconnectMcp(server.id);
          updateServers((list) => list.filter((x) => x.id !== server.id));
        } else if (!await disconnectConnector(server)) {
          return { error: `Could not disconnect ${server.name}. It is still connected; try again in a moment.` };
        }
        return { result: `${server.name} removed.` };
      }
      case "internal_connector_tool": {
        const server = findServer();
        const wanted = argString(args, "tool", "action").toLowerCase();
        const tool = server?.tools.find((x) =>
          x.name.toLowerCase() === wanted
          || x.name.toLowerCase().replaceAll("_", " ") === wanted
          || (wanted && x.name.toLowerCase().includes(wanted.replaceAll(" ", "_"))));
        if (!server || !tool) return { error: "Which connector action should I switch?" };
        const enabled = argBool(args, text, "enabled", "allow") ?? !tool.allowed;
        if (enabled && (tool.scope === "send" || tool.scope === "delete") && !confirmed) {
          return park(`turn on ${tool.name.replaceAll("_", " ")} on ${server.name}`);
        }
        updateServer(server.id, {
          tools: server.tools.map((x) => x.name === tool.name ? { ...x, allowed: enabled } : x),
        });
        return { result: `${tool.name.replaceAll("_", " ")} on ${server.name} ${enabled ? "on" : "off"}.` };
      }
      case "internal_upsy_connect": {
        const upsy = await ensureUpsy();
        if (upsy) {
          await testMcp(upsy);
          const after = serversRef.current.find((x) => x.id === "upsy-mcp");
          if (after?.status === "connected") return { result: `Upsy connected, ${after.tools.length} actions ready.` };
        }
        navigate({ page: "settings", section: "upsy" });
        window.location.href = UPSY_CONNECT_PATH;
        return { result: "Opening Upsy sign-in. Approve there and I will finish connecting automatically." };
      }
      case "internal_upsy_test": {
        const upsy = await ensureUpsy();
        if (!upsy) return { error: "Upsy is not signed in yet. Say connect Upsy." };
        await testMcp(upsy);
        const after = serversRef.current.find((x) => x.id === "upsy-mcp");
        return { result: after?.status === "connected" ? `Upsy works, ${after.tools.length} actions ready.` : "Upsy did not answer. Say connect Upsy to sign in again." };
      }
      case "internal_upsy_disconnect": {
        if (!confirmed) return park("disconnect Upsy");
        const gone = await fetchWithTimeout(UPSY_DISCONNECT_PATH,
          { method: "POST", credentials: "same-origin" }, 15_000)
          .then((res) => res.ok).catch(() => false);
        if (!gone) return { error: "Could not disconnect Upsy. It is still connected; try again in a moment." };
        upsyStatusCacheRef.current = { at: Date.now(), connected: false };
        invalidateConnectionAttempt("upsy-mcp");
        void disconnectMcp("upsy-mcp");
        updateServers((list) => list.filter((x) => x.id !== "upsy-mcp"));
        setUpsyConnected(false);
        return { result: "Upsy disconnected." };
      }
      case "internal_account_status":
        return { result: github?.user && github.owner
          ? "Your cloud is ready. Computer, memory and 24/7 jobs are on."
          : "Your cloud is not set up yet. Tap Cloudflare Free home in Settings — free, about a minute." };
      case "internal_account_sign_in":
        if (github?.user) return { result: `Already signed in as ${github.user.login}.` };
        if (!github?.configured) return { error: "Sign-in is off on this deployment. Everything stays on this device." };
        window.location.assign("/api/auth/cloudflare");
        return { result: "Opening Cloudflare sign-in. Approve there and I will finish setup automatically." };
      case "internal_account_sign_out": {
        if (!github?.user) return { result: "Already signed out." };
        if (!confirmed) return park("sign out of your account");
        const signedOut = await fetchWithTimeout("/api/auth/logout", { method: "POST" }, 10_000)
          .then((res) => res.ok).catch(() => false);
        if (!signedOut) return { error: "Could not sign out. Check your connection and try again." };
        setCachedGreeting(null);
        try { localStorage.removeItem(STORAGE_KEYS.greetingName); } catch { /* private mode */ }
        setGithub({ configured: true, user: null });
        return { result: "Signed out. This device keeps its local memory." };
      }
      case "internal_account_delete": {
        if (!confirmed) return park("delete your account cloud data");
        try {
          return { result: await deleteAccountHonest() };
        } catch {
          return { error: "Starfall could not confirm deleting your cloud data just now. Try again in a moment." };
        }
      }
      case "internal_key_status":
        return { result: keyReady
          ? "AI key ready. Voice and smart actions are on."
          : "No AI key yet. Say get my key and I will open the free key page." };
      case "internal_key_open":
        navigate({ page: "settings", section: "key" });
        window.open("https://aistudio.google.com/apikey", "_blank", "noopener,noreferrer");
        return { result: "Opened the free key page and AI key settings. Paste the key there only — never in chat — and I will check and save it." };
      case "internal_key_remove":
        if (!keyReady) return { result: "No AI key saved." };
        if (!confirmed) return park("remove your AI key");
        await removeKey();
        return { result: "AI key removed." };
      case "internal_install": {
        if (installed) return { result: "Starfall is already installed." };
        if (installEvent) {
          await installEvent.prompt();
          const choice = await installEvent.userChoice.catch(() => null);
          return { result: choice?.outcome === "accepted" ? "Installing Starfall." : "Install dismissed. Say install anytime." };
        }
        navigate({ page: "settings", section: "install" });
        return { result: "Opened install help for this browser." };
      }
      case "internal_update":
        if (!confirmed) return park(updateReady ? "reload to apply the Starfall update" : "reload Starfall to check for updates");
        window.location.reload();
        return { result: "Reloading Starfall." };
      case "internal_activity":
        return { result: feed.length
          ? feed.slice(0, 8).map((x) => `${x.at}: ${x.text}`).join("; ")
          : "No activity yet." };
      case "internal_activity_clear":
        setFeed([]);
        return { result: "Activity cleared." };
      case "internal_copy_reply": {
        const last = [...messagesRef.current].reverse().find((m) => m.role === "assistant");
        if (!last) return { error: "No reply to copy yet." };
        await copyAssistantMessage(last.id, last.text);
        return { result: "Copied my last reply." };
      }
      case "internal_attach":
        navigate({ page: "main" });
        fileInputRef.current?.click();
        return { result: "Choose files from this device." };
      case "internal_talk": {
        const start = argBool(args, text, "start") ?? !/stop|pause|quiet/.test(t);
        if (start) startTalking();
        else stopTalking();
        return { result: start ? "Listening." : "Paused." };
      }
      case "internal_notifications":
        await requestNotifications();
        return { result: notifMsg || `Notifications: ${readNotifPermission()}.` };
      case "internal_run_code": {
        if (!confirmed) return park("run code in the cloud sandbox");
        const code = argString(args, "code", "script");
        if (!code) return { error: "What code should I run?" };
        const language = /python/.test(argString(args, "language", "lang").toLowerCase())
          ? "python" : "javascript";
        try {
          const res = await fetchWithTimeout("/api/sandbox", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ language, code }),
          }, 60_000);
          const data = await res.json().catch(() => null) as
            { stdout?: string; stderr?: string; exitCode?: number; error?: string } | null;
          if (!res.ok || !data) return { error: data?.error || "Cloud sandbox could not run that." };
          const out = [data.stdout, data.stderr].filter(Boolean).join("\n").trim();
          return { result: out || `Ran with exit code ${data.exitCode ?? 0}. No output.` };
        } catch {
          return { error: "Cloud sandbox took too long or could not be reached, and Starfall could not confirm whether it ran. Check before trying again." };
        }
      }
      case "computer_list_files":
      case "computer_read_file":
      case "computer_write_file":
      case "computer_run":
      case "computer_snapshot":
      case "computer_export":
      case "computer_delete":
      case "computer_restore":
      case "computer_reset":
      case "browser_open":
      case "browser_read":
      case "browser_screenshot":
      case "browser_click":
      case "browser_type": {
        // Starfall Computer + cloud browser: one server-side internal
        // hand. Destructive/run actions park for the spoken yes first;
        // the server enforces the same gate again.
        const risky: Record<string, string> = {
          computer_run: "run that on the cloud computer",
          computer_delete: "delete that file from the computer",
          computer_restore: "restore that computer snapshot",
          computer_reset: "reset the computer workspace",
        };
        if (risky[action] && !confirmed) return park(risky[action]);
        const apiAction = action.replace(/^computer_/, "").replace(/_files$/, "")
          .replace(/^read_file$/, "read").replace(/^write_file$/, "write");
        const payload: Record<string, unknown> = {
          action: action.startsWith("browser_") ? action : apiAction,
          confirmed,
          path: argString(args, "path", "file"),
          text: typeof args.text === "string" ? args.text : argString(args, "content"),
          command: argString(args, "command", "cmd"),
          label: argString(args, "label", "name"),
          id: argString(args, "id", "snapshot"),
          url: argString(args, "url", "link"),
          target: argString(args, "target", "selector", "ref", "element"),
        };
        if (action === "browser_type") payload.text = String(args.text ?? "");
        try {
          const res = await fetchWithTimeout("/api/computer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          }, 45_000);
          const data = await res.json().catch(() => null) as Record<string, unknown> | null;
          if (data?.needs_confirmation && !confirmed) {
            return park(action.startsWith("browser_")
              ? "do that in the cloud browser" : "do that on the cloud computer");
          }
          if (!res.ok || !data) {
            return { error: String(data?.error ?? "The cloud computer could not do that right now.") };
          }
          if (action === "computer_list_files") {
            const files = (data.files as { path: string }[] | undefined) ?? [];
            return { result: files.length
              ? `On my computer: ${files.map((f) => f.path).join(", ")}.`
              : "My computer workspace is empty." };
          }
          if (action === "computer_read_file") {
            const file = data.file as { path: string; text: string; binary: boolean } | undefined;
            return { result: file?.binary
              ? `${file.path} is a binary file.`
              : file?.text || "That file is empty." };
          }
          if (action === "computer_run") {
            const out = [data.stdout, data.stderr].filter(Boolean).join("\n").trim();
            return { result: out || `Ran with exit code ${String(data.exitCode ?? 0)}. Files saved on my computer.` };
          }
          if (action === "computer_export") {
            const blob = new Blob([JSON.stringify(data.export, null, 2)],
              { type: "application/json" });
            const href = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = href; a.download = "starfall-computer-export.json"; a.click();
            URL.revokeObjectURL(href);
            return { result: "Downloaded a copy of my computer workspace." };
          }
          if (action.startsWith("browser_")) {
            const page = String(data.page ?? "").trim();
            const shotB64 = String(data.screenshotBase64 ?? "");
            const outputs = shotB64
              ? sanitizeOutputs([{ kind: "image", name: "Screenshot",
                  src: `data:image/png;base64,${shotB64}` }])
              : [];
            return {
              result: outputs.length
                ? "Here is the screenshot."
                : page ? page.slice(0, 4000) : "Done in the cloud browser.",
              ...(outputs.length ? { outputs } : {}),
            };
          }
          const status = data.status as { files?: number; snapshots?: unknown[] } | undefined;
          return { result: `Done. My computer has ${status?.files ?? 0} files and ${status?.snapshots?.length ?? 0} snapshots.` };
        } catch {
          return { error: "The cloud computer took too long or could not be reached, and Starfall could not confirm whether it ran. Check before trying again." };
        }
      }
      default:
        return { error: "I cannot do that inside Starfall yet. Say what can you do." };
    }
  };
  executeInternalRef.current = executeAppAction;

  // Upsy signed in from Settings/OAuth joins the connector list and
  // connects itself — no extra Connect tap, no manual setup.
  const upsyAutoJoinedRef = useRef(false);
  useEffect(() => {
    if (!upsyConnected) { upsyAutoJoinedRef.current = false; return; }
    if (upsyAutoJoinedRef.current) return;
    if (serversRef.current.some((x) => x.id === "upsy-mcp" && x.status === "connected")) {
      upsyAutoJoinedRef.current = true;
      return;
    }
    upsyAutoJoinedRef.current = true;
    void executeInternalRef.current("internal_upsy_test", {
      text: "connect upsy", source: "event", heardAt: Date.now(),
    });
  }, [upsyConnected]);


  return (
    <MotionConfig reducedMotion="user" transition={pageJump ? { duration: 0 } : undefined}>
    <LayoutGroup id="starfall">
    <div className={`shell${pageJump ? " is-page-jump" : ""}`}>
      {/* Skip link: first Tab stop jumps past the rail to the page.
          Hash routing owns location.hash, so focus moves by hand. */}
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main-content")?.focus({ preventScroll: true });
        }}
      >
        Skip to content
      </a>
      <div
        className={`panel-scrim ${panelOpen ? "is-open" : ""}`}
        aria-hidden="true"
        onClick={() => closePanel(true)}
      />

      <aside
        onPointerEnter={() => { void loadSettings(); }}
        onFocus={() => { void loadSettings(); }}
        id="side-panel"
        ref={sidePanelRef}
        className={`rail ${panelOpen ? "is-open" : ""}`}
        role={panelOpen ? "dialog" : undefined}
        aria-modal={panelOpen ? true : undefined}
        aria-label="Sidebar"
      >
        {/* No text animations in sidebar/settings (Shifat 2026-12-30
            22:53): label swaps instant plain text inside InstantText.
            Composer/chat prompt is never wrapped, untouched. */}
        <InstantText>
        <motion.div layout="position" className="rail-head">
          <motion.div layout="position" className="logo">
            <svg
              className="brand-star"
              width="21"
              height="21"
              viewBox="0 0 100 100"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M50 8 L60 40 L92 50 L60 60 L50 92 L40 60 L8 50 L40 40 Z" />
            </svg>
            <motion.span layout="position" className="brand-name">Starfall</motion.span>
          </motion.div>
          {/* Wrapper carries .panel-close: Button takes no className
              (zero overrides), and desktop CSS hides .panel-close —
              without it the dead close button showed on desktop. */}
          <span className="panel-close">
          <Button
            ref={panelCloseRef}
            type="button"
            variant="tertiary"
            size="M"
            tone="muted"
            onClick={() => closePanel(true)}
            aria-label="Close sidebar"
            title="Close sidebar"
          >
            {/* Static icon: morphing on panelOpen ran scale/rotate during
                the drawer slide and read as jitter. */}
            <SidebarSimple size={20} weight="fill" aria-hidden="true" />
          </Button>
          </span>
        </motion.div>

        <motion.div layout="position" className="rail-chats">
          <motion.div layout="position" className="rail-chat-head">
            <motion.span layout="position" className="rail-chat-title">Chat</motion.span>
            <motion.span layout="position" className="rail-chat-actions">
              <Button type="button" variant="tertiary" size="M" aria-label="New chat" title="New chat" onClick={startNewChat} motion="none">
                <Plus size={20} weight="regular" aria-hidden="true" />
              </Button>
              <Button ref={chatSearchBtnRef} type="button" variant="tertiary" size="M"  selected={chatSearchOpen} aria-label="Search chats" title="Search chats" aria-expanded={chatSearchOpen} aria-controls="rail-chat-search" motion="none" onClick={() => { setChatSearchOpen((v) => !v); if (chatSearchOpen) setChatSearch(""); }}>
                <MagnifyingGlass size={20} weight="regular" aria-hidden="true" />
              </Button>
            </motion.span>
          </motion.div>
          <MorphPresence open={chatSearchOpen} id="rail-chat-search">
            <label className="rail-search">
              <MagnifyingGlass size={16} weight="regular" aria-hidden="true" />
              <input autoFocus type="search" value={chatSearch} onChange={(e) => setChatSearch(e.target.value)} placeholder="Search chats" aria-label="Search chats" />
              <AnimatePresence initial={false} mode="popLayout">
                {chatSearch && (
                  <motion.span key="clear" {...morph} style={{ display: "inline-flex", flex: "none" }}>
                    <RowButton type="button" className="rail-search-clear" aria-label="Clear search" onClick={() => {
                      // Clearing removes this button itself; hand focus
                      // back to the search field first (same return as
                      // mcp-key Done) so keyboard place is not lost.
                      document.querySelector<HTMLInputElement>('input[aria-label="Search chats"]')?.focus({ preventScroll: true });
                      setChatSearch("");
                    }}><X size={16} weight="regular" aria-hidden="true" /></RowButton>
                  </motion.span>
                )}
              </AnimatePresence>
            </label>
          </MorphPresence>
          <MorphSwap fill activeKey={visibleChatSessions.length === 0 ? "empty" : "list"}>
          {visibleChatSessions.length === 0 ? (
            <motion.p {...morph} className="rail-chats-empty">
              {chatSearch ? "No chats found. Try a different search." : github?.user
                ? "Past chats will appear here."
                : "Past chats stay on this device. Sign in to sync them."}
            </motion.p>
          ) : (
            <HoverPillRows initial={morph.initial} animate={morph.animate} exit={morph.exit} className="rail-chat-list" role="list" aria-label="Past chats" pillRadius={`${shadeTokens.Radius.L}px`}>
              <AnimatePresence initial={false} mode="popLayout">
              {visibleChatSessions.map((chat) => {
                const isActive = chat.id === activeChatId && route.page === "main";
                return (
                  <motion.div {...morph} key={chat.id} role="listitem" data-chat-row={chat.id}>
                    <motion.div layout="position" data-hover-row className={`rail-chat-row ${isActive ? "is-active" : ""}`}>
                      <RowButton
                        type="button"
                        className="rail-chat-open"
                        data-chat-action="open"
                        aria-current={isActive ? "page" : undefined}
                        title={chat.title}
                        onClick={() => openChat(chat.id)}
                      >
                        <motion.span layout="position" className="rail-chat-name">{chat.title}</motion.span>
                        <motion.span layout="position" className="rail-chat-date">{chatDateLabel(chat.updatedAt)}</motion.span>
                      </RowButton>
                      <RowButton
                        type="button"
                        className="rail-chat-delete"
                        data-chat-action="delete"
                        aria-label={`Delete chat: ${chat.title}`}
                        title="Delete chat"
                        onClick={() => deleteChat(chat.id)}
                      >
                        <Trash size={15} weight="regular" aria-hidden="true" />
                      </RowButton>
                    </motion.div>
                  </motion.div>
                );
              })}
              </AnimatePresence>
            </HoverPillRows>
          )}
          </MorphSwap>
        </motion.div>

        <motion.div layout="position" className="rail-controls">
        <HoverPillRows as="nav" scrubBlocksScroll className="rail-nav" aria-label="Sections" pillRadius={`${shadeTokens.Radius.M}px`}>
          <motion.a layout="position"
            data-hover-row className={`rail-item ${route.page === "settings" && (route.section === "connectors" || route.section === "upsy") ? "active" : ""}`}
            href="#/settings/connectors"
            aria-current={route.page === "settings" && (route.section === "connectors" || route.section === "upsy") ? "page" : undefined}
            onClick={(e) => { e.preventDefault(); navigate({ page: "settings", section: "connectors" }); }}
          >
            {(railSection === "connectors" || railSection === "upsy") && (
              <motion.span layout="position" layoutId="rail-active-bg" transition={Spring.Segmented} className="rail-active-bg" data-layout="true" data-layout-id="rail-active-bg" aria-hidden="true" />
            )}
            <motion.span layout="position" className="rail-icon-box">
              <MorphIcon
                iconKey={`connectors-${route.page === "settings" && (route.section === "connectors" || route.section === "upsy") ? "active" : "idle"}`}
                size={18}
                rotate={8}
              >
                <Plug className="rail-icon" size={18} weight={route.page === "settings" && (route.section === "connectors" || route.section === "upsy") ? "bold" : "regular"} aria-hidden="true" />
              </MorphIcon>
            </motion.span>
            <motion.span layout="position" className="rail-label">Connectors</motion.span>
          </motion.a>
          <motion.a layout="position"
            data-hover-row className={`rail-item ${route.page === "settings" && route.section === "mcp" ? "active" : ""}`}
            href="#/settings/mcp"
            aria-current={route.page === "settings" && route.section === "mcp" ? "page" : undefined}
            onClick={(e) => { e.preventDefault(); navigate({ page: "settings", section: "mcp" }); }}
          >
            {railSection === "mcp" && (
              <motion.span layout="position" layoutId="rail-active-bg" transition={Spring.Segmented} className="rail-active-bg" data-layout="true" data-layout-id="rail-active-bg" aria-hidden="true" />
            )}
            <motion.span layout="position" className="rail-icon-box">
              <MorphIcon
                iconKey={`mcp-${route.page === "settings" && route.section === "mcp" ? "active" : "idle"}`}
                size={18}
                rotate={8}
              >
                <McpIcon className="rail-icon" size={18} aria-hidden="true" />
              </MorphIcon>
            </motion.span>
            <motion.span layout="position" className="rail-label">MCP</motion.span>
          </motion.a>
          <motion.a layout="position"
            data-hover-row className={`rail-item ${route.page === "settings" && (route.section === "memory") ? "active" : ""}`}
            href="#/settings/memory"
            aria-current={route.page === "settings" && (route.section === "memory") ? "page" : undefined}
            onClick={(e) => { e.preventDefault(); navigate({ page: "settings", section: "memory" }); }}
          >
            {railSection === "memory" && (
              <motion.span layout="position" layoutId="rail-active-bg" transition={Spring.Segmented} className="rail-active-bg" data-layout="true" data-layout-id="rail-active-bg" aria-hidden="true" />
            )}
            <motion.span layout="position" className="rail-icon-box">
              <MorphIcon
                iconKey={`memory-${route.page === "settings" && (route.section === "memory") ? "active" : "idle"}`}
                size={18}
                rotate={8}
              >
                <Brain className="rail-icon" size={18} weight={route.page === "settings" && (route.section === "memory") ? "bold" : "regular"} aria-hidden="true" />
              </MorphIcon>
            </motion.span>
            <motion.span layout="position" className="rail-label">Memory</motion.span>
          </motion.a>
          <motion.a layout="position"
            data-hover-row className={`rail-item ${route.page === "settings" && (route.section === "schedules") ? "active" : ""}`}
            href="#/settings/schedules"
            aria-current={route.page === "settings" && (route.section === "schedules") ? "page" : undefined}
            onClick={(e) => { e.preventDefault(); navigate({ page: "settings", section: "schedules" }); }}
          >
            {railSection === "schedules" && (
              <motion.span layout="position" layoutId="rail-active-bg" transition={Spring.Segmented} className="rail-active-bg" data-layout="true" data-layout-id="rail-active-bg" aria-hidden="true" />
            )}
            <motion.span layout="position" className="rail-icon-box">
              <MorphIcon
                iconKey={`schedules-${route.page === "settings" && (route.section === "schedules") ? "active" : "idle"}`}
                size={18}
                rotate={8}
              >
                <Clock className="rail-icon" size={18} weight={route.page === "settings" && (route.section === "schedules") ? "bold" : "regular"} aria-hidden="true" />
              </MorphIcon>
            </motion.span>
            <motion.span layout="position" className="rail-label">Schedules</motion.span>
          </motion.a>
          <motion.a layout="position"
            data-hover-row className={`rail-item ${route.page === "settings" && (route.section === "key") ? "active" : ""}`}
            href="#/settings/key"
            aria-current={route.page === "settings" && (route.section === "key") ? "page" : undefined}
            onClick={(e) => { e.preventDefault(); navigate({ page: "settings", section: "key" }); }}
          >
            {railSection === "key" && (
              <motion.span layout="position" layoutId="rail-active-bg" transition={Spring.Segmented} className="rail-active-bg" data-layout="true" data-layout-id="rail-active-bg" aria-hidden="true" />
            )}
            <motion.span layout="position" className="rail-icon-box">
              <MorphIcon
                iconKey={`key-${route.page === "settings" && (route.section === "key") ? "active" : "idle"}`}
                size={18}
                rotate={8}
              >
                <Key className="rail-icon" size={18} weight={route.page === "settings" && (route.section === "key") ? "bold" : "regular"} aria-hidden="true" />
              </MorphIcon>
            </motion.span>
            <motion.span layout="position" className="rail-label">AI key</motion.span>
          </motion.a>
          <AnimatePresence initial={false} mode="popLayout">
          {showInstallNav && (
            <motion.a {...morph}
              data-hover-row className={`rail-item ${route.page === "settings" && route.section === "install" ? "active" : ""}`}
              href="#/settings/install"
              aria-current={route.page === "settings" && route.section === "install" ? "page" : undefined}
              onClick={(e) => { e.preventDefault(); navigate({ page: "settings", section: "install" }); }}
            >
              {railSection === "install" && (
                <motion.span layout="position" layoutId="rail-active-bg" transition={Spring.Segmented} className="rail-active-bg" data-layout="true" data-layout-id="rail-active-bg" aria-hidden="true" />
              )}
              <motion.span layout="position" className="rail-icon-box">
                <MorphIcon
                  iconKey={`install-${route.page === "settings" && route.section === "install" ? "active" : "idle"}`}
                  size={18}
                 
                  rotate={8}
                >
                  <DownloadSimple className="rail-icon" size={18} weight={route.page === "settings" && route.section === "install" ? "bold" : "regular"} aria-hidden="true" />
                </MorphIcon>
              </motion.span>
              <motion.span layout="position" className="rail-label">Install</motion.span>
            </motion.a>
          )}
          </AnimatePresence>
        <motion.div layout="position" className="rail-bottom">
          <motion.a layout="position"
            data-hover-row className={`rail-item rail-account ${github?.user ? "" : github?.configured ? "" : "rail-local"} ${route.page === "settings" && route.section === "account" ? "active" : ""}`}
            href="#/settings/account"
            aria-current={route.page === "settings" && route.section === "account" ? "page" : undefined}
            onClick={(e) => { e.preventDefault(); navigate({ page: "settings", section: "account" }); }}
          >
            {railSection === "account" && (
              <motion.span layout="position" layoutId="rail-active-bg" transition={Spring.Segmented} className="rail-active-bg" data-layout="true" data-layout-id="rail-active-bg" aria-hidden="true" />
            )}
            {github?.user ? (
              <span key="user" style={{ display: "contents" }}>
                <motion.span layout="position" initial={false} className="account-avatar" aria-hidden="true">
                  {avatarUrl && !avatarFailed ? <img src={avatarUrl} alt="" width={20} height={20} referrerPolicy="no-referrer" onError={() => setAvatarTry((t) => t + 1)} /> : <span className={`avatar-initials${avatarInitials === "✦" ? " avatar-initials-mark" : ""}`}>{avatarInitials}</span>}
                </motion.span>
                <motion.span layout="position" initial={false} className="rail-account-label">{github.user.name || github.user.login}</motion.span>
              </span>
            ) : (
              <span key="guest" style={{ display: "contents" }}>
                <motion.span layout="position" className="rail-icon-box">
                  <MorphIcon
                    iconKey={`account-${route.page === "settings" && route.section === "account" ? "active" : "idle"}`}
                    size={18}
                   
                    rotate={8}
                  >
                    <UserCircle className="rail-icon" size={18} weight={route.page === "settings" && route.section === "account" ? "bold" : "regular"} aria-hidden="true" />
                  </MorphIcon>
                </motion.span>
                <motion.span layout="position" initial={false} className="rail-label">{github?.configured ? "Sign in" : "Account"}</motion.span>
              </span>
            )}
          </motion.a>
        </motion.div>
        </HoverPillRows>
        </motion.div>
        </InstantText>
      </aside>

      <div className={`app ${isSettings ? "is-settings" : ""}`}>
        <h1 className="sr-only">Starfall</h1>
        <header className="topbar">
          <div className="topbar-left">
            <Button 
              ref={menuBtnRef}
              type="button"
              variant="tertiary"
              size="M"
              tone="muted"
              inset="start"
              onClick={() => { unlockUiSounds(); setPanelOpen(true); playUiSound("panelOpen"); }}
              aria-label="Open sidebar"
              title="Open sidebar"
              aria-expanded={panelOpen}
              aria-controls="side-panel"
            >
              <SidebarSimple size={20} weight="regular" aria-hidden="true" />
            </Button>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className={`main-stage ${isSettings ? "is-settings" : hasThread ? "has-thread" : "is-empty"}`}
        >
          {/* One page at a time, instant jump cut: no page-transition
              layout morph on shells (Shifat 2026-12-30). */}
          <PageSwap fill activeKey={isSettings ? "settings" : "main"}>
          {!isSettings ? (
          <div key="main" className={`stage-canvas ${hasThread ? "has-thread" : "is-empty"}`}>
            <section className={`thread-area ${hasThread ? "has-thread" : "is-empty"}`} aria-label="Conversation">
              <PageSwap activeKey={hasThread ? "thread" : "greeting"}>
              {!hasThread ? (
                <HomeGreeting key="greeting" user={{ name: preferredName.trim() || github?.user?.name || (identityMatches(cachedGreeting?.login, github?.user?.login) ? cachedGreeting?.firstName : ""), login: github?.user?.login }} />
              ) : (
                <div key="thread" className="thread" role="log" aria-live="polite">
                  <AnimatePresence initial={false} mode="popLayout">
                  {messages.map((m) => (
                    <motion.div {...morph} key={m.id} className={`msg ${m.role}`}>
                      {!m.outputs?.length && m.attachments && m.attachments.length > 0 && (
                        <motion.div layout="position" className="msg-attachments">
                          {m.attachments.map((a, idx) => (
                            <motion.div layout="position" key={`${m.id}-att-${idx}`} className="msg-attach-chip">
                              {a.kind === "image" && a.previewUrl ? (
                                <img className="msg-attach-thumb" src={a.previewUrl} alt={a.name} />
                              ) : (
                                <span className="attach-icon" aria-hidden="true">
                                  {renderAttachmentIcon(a.kind, a.name)}
                                </span>
                              )}
                              <motion.span layout="position" className="attach-meta">
                                <span className="attach-name" title={a.name}>{a.name}</span>
                                <span className="attach-size">
                                  {formatFileSize(a.size)}{a.note ? ` · ${a.note}` : ""}
                                </span>
                              </motion.span>
                            </motion.div>
                          ))}
                        </motion.div>
                      )}
                      {(m.text || m.outputs?.length) && (() => {
                        const parsed = m.role === "assistant"
                          ? parseGenUi(m.text)
                          : { text: m.text, card: null };
                        return (
                          <>
                            {parsed.text && <motion.div layout="position" className="msg-text">{parsed.text}</motion.div>}
                            {m.outputs && <OutputView outputs={m.outputs} />}
                            {parsed.card && (
                              <GenUiCard card={parsed.card} onAction={sendPrompt} />
                            )}
                          </>
                        );
                      })()}
                      {m.role === "assistant" && m.text && (
                        <motion.div layout="position" className="msg-actions">
                          <Button 
                            type="button"
                            variant="tertiary"
                            size="M"
                            tone={copiedMsgId === m.id ? "success" : "muted"}
                            inset="start"
                            onClick={() => void copyAssistantMessage(m.id, m.text)}
                            aria-label={copiedMsgId === m.id ? `Copied message: ${m.text}` : `Copy message: ${m.text}`}
                            title={copiedMsgId === m.id ? "Copied" : "Copy"}
                          >
                            <AnimatedCopyIcon isCopied={copiedMsgId === m.id} />
                          </Button>
                          <span className="sr-only" role="status" aria-live="polite">
                            {copiedMsgId === m.id ? "Copied." : ""}
                          </span>
                        </motion.div>
                      )}
                    </motion.div>
                  ))}
                  </AnimatePresence>
                  <AnimatePresence initial={false} mode="popLayout">
                  {userText.trim() && (
                    <motion.div {...morph} key="user-stream" className="msg user streaming">{userText}</motion.div>
                  )}
                  {agentText.trim() && (
                    <motion.div {...morph} key="agent-stream" className="msg assistant streaming">{agentText}</motion.div>
                  )}
                  </AnimatePresence>
                </div>
              )}
              </PageSwap>

              <MorphPresence open={Boolean(pending)} className="confirm-bar" role="alert" collapseGap={shadeTokens.Space.L}>
                {pending && (<>
                  <motion.span layout="position">Allow <strong>{pending.tool.replaceAll("_", " ")}</strong> on {pending.server.name}?</motion.span>
                  <motion.div layout="position" className="row" onKeyDown={(e) => {
                    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelPending(); }
                  }}>
                    <Button  variant="primary" size="M" onClick={() => void confirmPending()}>Allow</Button>
                    <Button  variant="tertiary" size="M" onClick={cancelPending}>Cancel</Button>
                  </motion.div>
                </>)}
              </MorphPresence>
              <div ref={threadEndRef} />
            </section>

            <div className="composer-wrap">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={FILE_ACCEPT}
                style={{ display: "none" }}
                aria-hidden="true"
                tabIndex={-1}
                onChange={(e) => onPickFiles(e.target.files)}
              />
              {/* Strip stays mounted; chips are the only presence
                  layer. A MorphPresence strip exit never unmounted
                  when the last chip left (remove/send/clear): height
                  collapsed to 0 but the invisible chip + its focusable
                  remove button stayed in the DOM until the next pick
                  (2026-12-30 audit, measured 4s+). popLayout chip
                  exit is the proven path (removing one of two always
                  cleaned up); empty strip takes no height, composer
                  layout-glides as chips come and go. */}
              <motion.div layout="position" className="attach-strip" role="list"
                style={{ paddingBottom: attachments.length > 0 ? shadeTokens.Space.S : 0 }}>
                  <AnimatePresence initial={false} mode="popLayout">
                  {attachments.map((a) => (
                    <motion.div {...morph} key={a.id} className="attach-chip" role="listitem" data-layout="true" data-attachment-chip={a.id}>
                      {a.kind === "image" && a.previewUrl ? (
                        <img className="attach-thumb" src={a.previewUrl} alt="" />
                      ) : (
                        <span className="attach-icon" aria-hidden="true">
                          {renderAttachmentIcon(a.kind, a.name)}
                        </span>
                      )}
                      <motion.span layout="position" className="attach-meta">
                        <span className="attach-name" title={a.name}>{a.name}</span>
                        <span className="attach-size">{formatFileSize(a.size)}</span>
                      </motion.span>
                      <Button 
                        type="button"
                        variant="tertiary"
                        size="S"
                        tone="muted"
                        data-attachment-action="remove"
                        onClick={() => removeAttachment(a.id)}
                        aria-label={`Remove ${a.name}`}
                        title={`Remove ${a.name}`}
                      >
                        <X size={14} weight="regular" aria-hidden="true" />
                      </Button>
                    </motion.div>
                  ))}
                  </AnimatePresence>
              </motion.div>
              <motion.div layout="position" className="composer">
                <motion.div layout="position" className="composer-add-slot">
                  <Button 
                    type="button"
                    variant="tertiary"
                    size="M"
                    tone="muted"
                    data-attachment-add=""
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Add files"
                    title="Add files"
                  >
                    <motion.span
                      aria-hidden="true"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flex: "none",
                        pointerEvents: "none",
                      }}
                      animate={reducedMotion ? { rotate: 0, scale: 1 } : { rotate: attachments.length * 90, scale: attachments.length > 0 ? 1.06 : 1 }}
                      transition={reducedMotion ? { duration: 0 } : gentleSpring}
                    >
                      <Plus size={20} weight="regular" aria-hidden="true" />
                    </motion.span>
                  </Button>
                </motion.div>
                <motion.div layout="position" className={`composer-input-wrap ${composerOverflow ? "has-scroll-fade" : ""}`}>
                  <textarea
                    ref={composerRef}
                    rows={1}
                    value={typed}
                    placeholder="Speak or type…"
                    onChange={(e) => setTyped(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        sendTyped();
                      }
                    }}
                    aria-label="Speak or type"
                    onPaste={(e) => {
                      const files = Array.from(e.clipboardData.files);
                      if (files.length) { e.preventDefault(); onPickFiles(e.clipboardData.files); }
                    }}
                    onDrop={(e) => {
                      const files = Array.from(e.dataTransfer.files);
                      if (files.length) { e.preventDefault(); onPickFiles(e.dataTransfer.files); }
                    }}
                    onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
                  />
                </motion.div>
                <motion.div layout="position" className="composer-action-slot">
                {/* Fixed slot, primary pinned flush right: secondary mic
                    appears LEFT of it in the reserved space, so the
                    mic/send/stop button never moves between states. */}
                  <AnimatePresence initial={false} mode="popLayout">
                  {!activeWorking && typed.trim() && (
                    <motion.span key="mic" {...morph} style={{ display: "inline-flex", flex: "none" }}>
                    <Button type="button" variant="tertiary" size="M" tone="muted" onClick={startTalking} aria-label="Talk" title="Talk">
                      <Microphone size={18} weight="fill" aria-hidden="true" />
                    </Button>
                    </motion.span>
                  )}
                  </AnimatePresence>
                  <MagneticGlowButton
                    type="button"
                    onPointerDown={() => { if (!typed.trim() && liveState === "off") void liveTokenPrewarmRef.current?.warm(); }}
                    onClick={activeWorking ? stopActive : typed.trim() ? sendTyped : startTalking}
                    aria-label={activeWorking ? "Stop" : typed.trim() ? "Send" : "Talk"}
                    title={activeWorking ? "Stop" : typed.trim() ? "Send" : "Talk"}
                  >
                    <MorphIcon iconKey={activeWorking ? "stop" : typed.trim() ? "send" : "mic"} size={20}>
                      {activeWorking
                        ? <Stop size={20} weight="fill" aria-hidden="true" />
                        : typed.trim()
                          ? <ArrowUp size={20} weight="regular" aria-hidden="true" />
                          : <Microphone size={20} weight="fill" aria-hidden="true" />}
                    </MorphIcon>
                  </MagneticGlowButton>
                </motion.div>
              </motion.div>
            </div>
          </div>
          ) : (
          <div key="settings" className="page-stage">
          <InstantText>
          <Suspense fallback={null}>
          <HoverLayerGroup className="settings-hover-group">
          <SettingsView
            initialDetail={route.section}
            onCloseSettings={() => navigate({ page: "main" })}
            onSelectDetail={(next) => navigate({ page: "settings", section: next })}
            onUpsyConnectionChange={handleUpsyConnectionChange}
            onTestUpsy={async () => {
              const upsy = await ensureUpsyServer();
              return upsy ? testMcp(upsy) : false;
            }}
            onNotify={notifyFromSettings}
            upsyConnected={upsyConnected}
            upsyServerStatus={servers.find((x) => x.id === "upsy-mcp")?.status}
            summaries={{
              // Positive = set up and live (Content 1 meta, like the
              // detail pages' is-connected status); empty/off/paused
              // stays Content 2 so the root list scans by strength.
              connectors: {
                text: connectedCount ? `${connectedCount} connected` : "None",
                positive: connectedCount > 0,
              },
              // MCP meta is live state like every sibling row (visual
              // audit 2026-12-31): it hard-coded "Guide", the only
              // non-state in the status column, on the page that holds
              // the link, OAuth and revocable keys. Key count parallels
              // Memory's "n saved"; empty until loaded, never a guess.
              mcp: {
                text: mcpKeysLoaded
                  ? mcpKeys.length
                    ? `${mcpKeys.length} key${mcpKeys.length === 1 ? "" : "s"}`
                    : "No keys"
                  : mcpKeysError
                    ? "Could not load"
                    : "",
                positive: mcpKeysLoaded && mcpKeys.length > 0,
              },
              memory: {
                text: memory?.settings.enabled ? `${savedMemoryCount} saved` : "Off",
                positive: Boolean(memory?.settings.enabled && savedMemoryCount > 0),
              },
              schedules: {
                text: !memory
                  ? "0 active"
                  : memory.settings.schedulesPaused
                    ? "Paused"
                    : `${activeScheduleCount} active`,
                positive: Boolean(memory && !memory.settings.schedulesPaused && activeScheduleCount > 0),
              },
              key: { text: keyReady ? "Saved" : "Not set", positive: keyReady },
              account: {
                text: github?.user
                  ? (github.user.name || github.user.login)
                  : github?.configured
                    ? "Signed out"
                    : "This device",
                positive: Boolean(github?.user),
              },
              showInstall: showInstallNav,
            }}
            renderSectionContent={(section) => {
              // Pods in the main list; customs only under Custom
              // connectors — one card each, never duplicates.
              const isBuilderPreset = (s: McpServerConfig) => !catalogForServer(s);
              const upsyServer = servers.find((s) => s.id === "upsy-mcp");
              const upsyStatusLabel = upsyDisplayStatus(upsyConnected, upsyServer?.status);
              const upsyStatusTone = upsyStatusLabel === "Connected"
                ? "is-connected"
                : upsyStatusLabel === "Connecting…"
                  ? "is-connecting"
                  : upsyStatusLabel === "Can't reach"
                    ? "is-error"
                    : "";
              // Upsy has its canonical row/detail above; do not render a second
              // upsy-mcp row whose pill can disagree with it.
              const startConnectVercel = () => {
                window.location.assign("/api/auth/cloudflare");
              };
              /* Same actions wrapper as every other settings card
                 (visual audit 2027-01-01, proximity lens): as a bare
                 card child, Sign in sat at the card's related 8px gap
                 under its helper — the same step as title->helper, so
                 the one primary action read as a third line of the
                 text chunk — in both places it appears (Account cloud
                 card, Connectors Computer card), while sibling card
                 actions (Remove, Manage usage) take the group 16px
                 (card gap + actions margin). Helper->action is one
                 boundary everywhere. */
              const connectVercelButton = (
                <motion.div layout="position" className="settings-card-actions">
                  <Button
                    type="button"
                    variant="primary"
                    size="M"
                    fullWidth
                    onClick={startConnectVercel}
                  >
                    Sign in with Cloudflare
                  </Button>
                </motion.div>
              );
              const cloudSetupCard = (
                <motion.section layout="position" className="settings-card" aria-label="Your Starfall cloud">
                  <motion.div layout="position" className="settings-card-head">
                    <motion.h3 layout="position" className="settings-card-title">Your Starfall cloud</motion.h3>
                    <motion.span layout="position" className="settings-status-pill" role="status">
                      Not set up
                    </motion.span>
                  </motion.div>
                  <motion.p layout="position" className="settings-card-helper">
Computer workspace, memory and 24/7 jobs — free on your Cloudflare. Private, only you.
                  </motion.p>
                  {connectVercelButton}
                </motion.section>
              );
              const primaryServers = servers.filter((s) => s.id !== "upsy-mcp" && !isBuilderPreset(s));
              const builderServers = servers.filter((s) => s.id !== "upsy-mcp" && isBuilderPreset(s));

              const renderConnectorItem = (server: McpServerConfig) => {
                const isConnected = server.status === "connected";
                const isPairing = server.status === "connecting";
                const isExpanded = expandedServerId === server.id;
                // Quiet choice: Bearer/custom headers OR OAuth.
                const showOAuth = !isConnected && Boolean(server.url)
                  && (oauthReadyIds.includes(server.id) || needsServerAuth(server)
                    || isBuilderPreset(server));
                const routeLabel = plainRouteLabel(server.route);
                const showNote = Boolean(server.note) && !(server.status === "not-tested" && DEFAULT_PRESET_NOTES.has(server.note));
                const statusTone = isConnected
                  ? "is-connected"
                  : isPairing
                    ? "is-connecting"
                    : (server.status === "unreachable" || server.status === "needs-https")
                      ? "is-error"
                      : "";
                return (
                  <motion.li {...morph} data-hover-row data-hover-card className="settings-row-item settings-expandable-card" key={server.id}>
                    <RowButton
                      type="button"
                      className="settings-row-btn connector-row-btn"
                      aria-expanded={isExpanded}
                      aria-controls={`connector-body-${server.id}`}
                      onClick={() => setExpandedServerId((cur) => (cur === server.id ? null : server.id))}
                    >
                      <motion.span layout="position" className="settings-row-lead">
                        <ConnectorAppIcon catalogId={catalogForServer(server)?.id} />
                        <motion.span layout="position" className="settings-row-text">
                          <motion.span layout="position" className="settings-row-label">{server.name}</motion.span>
                        </motion.span>
                      </motion.span>
                      <motion.span layout="position" className="settings-row-trail">
                        <CaretDown
                          size={16}
                          aria-hidden="true"
                          className={`settings-chevron ${isExpanded ? "is-open" : ""}`}
                        />
                      </motion.span>
                      {/* Helper spans the full row width on its own line
                          (visual audit 2026-12-30): inside the lead column
                          it measured 156px of the 336px row and wrapped to
                          3 lines beside an empty right half. */}
                      <motion.span layout="position" className="connector-row-helper">
                        {/* Status leads the helper line inline (visual
                            audit 2026-12-30): as a right column beside
                            the helper it stole 92px, leaving the helper
                            184px of 276px and wrapping DroidPod/WinPod
                            to 3 lines (rows 110px vs 90px siblings) at
                            360px. In the title trail it squeezed the
                            label column to 156px and wrapped long names
                            to 2 lines. Leading the helper line keeps one
                            predictable status spot at the label edge,
                            the helper flows at full width after it, and
                            the chevron alone keeps the title line. */}
                        <MorphSwap className="connector-row-helper-text" activeKey={isConnected && server.tools.length > 0 ? "tools" : DEFAULT_PRESET_NOTES.has(server.note) ? "note" : "none"}>
                        <span className={`settings-status-pill connector-row-status ${statusTone}`}>
                          {plainServerStatus(server)}{routeLabel ? ` · ${routeLabel}` : ""}
                        </span>
                        {isConnected && server.tools.length > 0 ? (
                          <span className="settings-row-helper">
                            {" · "}{server.tools.length} action{server.tools.length === 1 ? "" : "s"} ready
                          </span>
                        ) : DEFAULT_PRESET_NOTES.has(server.note) ? (
                          <span className="settings-row-helper">{" · "}{server.note}</span>
                        ) : null}
                        </MorphSwap>
                      </motion.span>
                    </RowButton>
                    <AccordionBody open={isExpanded} id={`connector-body-${server.id}`} className="settings-disclosure-body connector-body">
                        <MorphPresence open={showNote} collapseGap={shadeTokens.Space.M}>
                          {/* Failure reason reads error (visual audit
                              2027-01-01, contrast lens): when a connect
                              fails this note is the error itself ("Could
                              not reach this connector…"), but it wore the
                              helper's Base Content 2 at the same 14/400
                              as the calm helper under it, so the reason
                              whispered like an explanation. Same
                              is-error condition as the row status pill;
                              calm notes (Ready, Connecting…) stay grey. */}
                          <p className={`settings-card-helper${server.status === "unreachable" || server.status === "needs-https" || (oauthFailedNote?.id === server.id && oauthFailedNote.note === server.note) ? " is-error" : ""}`}>{server.note}</p>
                        </MorphPresence>
                        <motion.p layout="position" className="settings-card-helper">{cloudLabel(server)}</motion.p>
                        {(() => { const catalog = catalogForServer(server); return catalog ? (
                          <motion.div layout="position" className="settings-subblock">
                            {catalog.instructions.map((line) => (
                              <motion.p layout="position" className="settings-card-helper" key={line}>{line}</motion.p>
                            ))}
                            <motion.p layout="position" className="settings-card-helper connector-guide-links">
                              {catalog.links.map((link) => (
                                <a key={link.url} className="settings-link" href={link.url} target="_blank" rel="noreferrer">{link.label}</a>
                              ))}
                            </motion.p>
                          </motion.div>
                        ) : null; })()}
                        <motion.div layout="position" className="settings-input-row">
                          <ShadeInput
                            variant="row"
                            type="text"
                            value={server.url}
                            placeholder="Remote MCP server link (https://…)"
                            ariaLabel={`${server.name} link`}
                            wrapperStyle={{ flex: 1, minWidth: 0 }}
                            onChange={(e) => updateServer(server.id, { url: e.target.value })}
                            onPaste={(e) => {
                              const pasted = e.clipboardData.getData("text").trim();
                              if (pasted.startsWith("https://")) {
                                e.preventDefault();
                                const next = { ...server, url: pasted };
                                updateServer(server.id, { url: pasted });
                                window.setTimeout(() => void testMcp(next), 50);
                              }
                            }}
                          />
                        </motion.div>
                        <motion.div layout="position" className="settings-input-row">
                          {/* "Only if needed" lives on the always-visible
                              label, not in the placeholder (visual audit
                              2026-12-31): at 360px the placeholder measured
                              292px in a 288px field, so the browser clipped
                              it to "...needs ..." and hid the one fact that
                              says the key is optional. The short placeholder
                              now fits whole on phone and desktop. */}
                          <span className="mono" aria-hidden="true">Authorization: Bearer — only if needed</span>
                          <ShadeInput
                            variant="row"
                            type="password"
                            value={server.token}
                            placeholder={server.serverSide && !server.token
                              ? "Saved on server — paste to replace"
                              : "Paste your key only"}
                            ariaLabel={`${server.name} Authorization Bearer key`}
                            autoComplete="off"
                            wrapperStyle={{ flex: 1, minWidth: 0 }}
                            onChange={(e) => updateServer(server.id, { token: e.target.value })}
                          />
                        </motion.div>
                        <motion.p layout="position" className="settings-card-helper">
                          Header is filled for you — paste your key only, no OAuth needed.
                          Or sign in with OAuth below if this server offers it.
                          {github?.user
                            ? " Saved encrypted on your server, never shown again."
                            : " Sign in with Cloudflare to save it encrypted on your server."}
                        </motion.p>
                        <motion.div layout="position" className="settings-card-actions connector-actions" style={{ position: "relative" }}>
                          {/* Paused takes the Resume/Disconnect pair, never
                              Connect (visual audit 2027-01-02, hierarchy
                              lens): a paused connector reloaded as
                              not-tested showed Connect as the one primary
                              plus OAuth, and tapping it only toasted
                              "Resume to connect" — with no Resume button
                              anywhere on the card, and no Disconnect
                              either. Resume is the primary that works;
                              Connect returns once it is unpaused. */}
                          <MorphSwap activeKey={isConnected || server.paused ? "connected" : "connect"}>
                          {!isConnected && !server.paused ? (
                            <motion.div layout="position" className="settings-card-actions" style={{ position: "relative", marginTop: 0 }}>
                              <AnimatePresence initial={false} mode="popLayout">
                              {Boolean(server.url) && (
                                <motion.span key="connect" {...morph} style={{ display: "inline-flex" }}>
                                <Button
                                  type="button"
                                  variant="primary"
                                  size="M"
                                  aria-label={isPairing ? `Connecting to ${server.name}…` : `Connect ${server.name}`}
                                  onClick={() => void testMcp(server)}
                                >
                                  {isPairing ? "Connecting…" : "Connect"}
                                </Button>
                                </motion.span>
                              )}
                              {showOAuth && (
                                <motion.span key="oauth" {...morph} style={{ display: "inline-flex" }}>
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="M"
                                  disabled={Boolean(oauthStartingId)}
                                  aria-label={`Sign in to ${server.name} with OAuth`}
                                  onClick={() => {
                                    if (oauthStartingRef.current) return;
                                    setOauthStartingId(server.id);
                                    savePendingIntent(window.localStorage, { serverId: server.id, text: typedRef.current, now: Date.now() });
                                    void startOAuth(server.id, server.url).catch((err) => {
                                      const msg = err instanceof Error ? err.message : "Sign-in unavailable.";
                                      setOauthFailedNote({ id: server.id, note: msg });
                                      updateServer(server.id, { note: msg });
                                      log(msg, "mcp");
                                    }).finally(() => {
                                      if (oauthStartingRef.current === server.id) setOauthStartingId("");
                                    });
                                  }}
                                >
                                  <LabelSlot active={oauthStartingId === server.id ? "Starting…" : "Sign in with OAuth"} candidates={["Sign in with OAuth", "Starting…"]} />
                                </Button>
                                </motion.span>
                              )}
                              </AnimatePresence>
                            </motion.div>
                          ) : (
                            <motion.div layout="position" className="settings-card-actions" style={{ marginTop: 0 }}>
                              <Button
                                type="button"
                                variant={server.paused ? "primary" : "secondary"}
                                size="M"
                                aria-label={server.paused ? `Resume ${server.name}` : `Pause ${server.name}`}
                                onClick={() => {
                                  if (!server.paused) { updateServer(server.id, { paused: true }); return; }
                                  updateServer(server.id, { paused: false });
                                  void testMcp({ ...server, paused: false });
                                }}
                              >
                                <MorphIcon iconKey={server.paused ? "play" : "pause"} size={16}>
                                  {server.paused
                                    ? <Play size={16} weight="regular" aria-hidden="true" />
                                    : <Pause size={16} weight="regular" aria-hidden="true" />}
                                </MorphIcon>
                                <LabelSlot active={server.paused ? "Resume" : "Pause"} candidates={["Pause", "Resume"]} />
                              </Button>
                              <Button 
                                type="button"
                                variant="destructive"
                                size="M"
                                data-connector-action="disconnect"
                                aria-label={`Disconnect ${server.name}`}
                                onClick={() => { void disconnectConnector(server)
                                  .then((gone) => {
                                    if (gone) setExpandedServerId((cur) => (cur === server.id ? null : cur));
                                  }); }}
                              >
                                Disconnect
                              </Button>
                            </motion.div>
                          )}
                          </MorphSwap>
                        </motion.div>
                        <MoreDisclosure label="Custom headers" ariaLabel={`Custom headers for ${server.name}`}>
                            <motion.p layout="position" className="settings-card-helper">
                              Custom headers, one per line as Name: value.
                              {server.serverSide && !server.headers
                                ? " Saved headers stay on your server — paste to replace."
                                : ""}
                            </motion.p>
                            <motion.div layout="position" className="settings-input-row">
                              <ShadeTextArea
                                value={server.headers}
                                placeholder={"x-api-key: your-key\nX-Workspace: my-workspace"}
                                ariaLabel={`${server.name} custom headers`}
                                autoComplete="off"
                                rows={3}
                                style={{ backgroundColor: "var(--shade-base-surface-2)", borderRadius: `${shadeTokens.Radius.L}px`, minHeight: shadeTokens.Space["9XL"] }}
                                onChange={(e) => updateServer(server.id, { headers: e.target.value })}
                              />
                            </motion.div>
                            <MorphPresence open={Boolean(server.serverSide)} collapseGap={shadeTokens.Space.M}>
                              <motion.div layout="position" className="settings-card-actions">
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="M"
                                  aria-label={`Remove saved key & headers for ${server.name}`}
                                  onClick={() => void clearConnectorAuth(server.id)}
                                >
                                  Remove saved key &amp; headers
                                </Button>
                              </motion.div>
                            </MorphPresence>
                            <motion.div layout="position" className="settings-input-row">
                              <ShadeInput
                                variant="row"
                                type="text"
                                value={server.proxyUrl}
                                placeholder="Relay link (optional, builders)"
                                ariaLabel={`${server.name} relay link`}
                                autoComplete="off"
                                wrapperStyle={{ flex: 1, minWidth: 0 }}
                                onChange={(e) => updateServer(server.id, { proxyUrl: e.target.value })}
                              />
                            </motion.div>
                        </MoreDisclosure>
                        <MorphPresence open={isConnected && server.tools.length > 0} collapseGap={shadeTokens.Space.M}>
                          <MoreDisclosure label={`${server.tools.length} actions`} ariaLabel={`${server.tools.length} actions for ${server.name}`} bodyClassName="tool-list">
                              <AnimatePresence initial={false} mode="popLayout">
                              {server.tools.map((tool) => (
                                <motion.label {...morph} key={tool.name} data-hover-row className="tool-row">
                                  <input
                                    type="checkbox"
                                    checked={tool.allowed}
                                    onChange={(e) => updateServer(server.id, {
                                      tools: server.tools.map((t) => t.name === tool.name ? { ...t, allowed: e.target.checked } : t),
                                    })}
                                  />
                                  <motion.span layout="position" className="mono">{tool.name.replaceAll("_", " ")}</motion.span>
                                </motion.label>
                              ))}
                              </AnimatePresence>
                          </MoreDisclosure>
                        </MorphPresence>
                    </AccordionBody>
                  </motion.li>
                );
              };

              return (
                <motion.div layout="position" className="settings-body" ref={settingsContentRef}>
                  {section === "connectors" && (
                    <motion.section layout="position" className="settings-section" id="connectors" aria-labelledby="connectors-heading">
                      <h2 id="connectors-heading" className="sr-only">Connectors</h2>
                      <motion.div layout="position" className="settings-detail-stack">
                        <motion.div layout="position" className="settings-group">
                          <HoverPillRows as="ul" className="settings-row-list" pillRadius={`${shadeTokens.Radius.L}px`}>
                            <motion.li layout="position" className="settings-row-item">
                              <RowButton
                                type="button"
                                data-hover-row className="settings-row-btn connector-row-btn"
                                onClick={() => navigate({ page: "settings", section: "upsy" })}
                              >
                                <motion.span layout="position" className="settings-row-lead">
                                  <ConnectorAppIcon catalogId="upsy" />
                                  <motion.span layout="position" className="settings-row-text">
                                    <motion.span layout="position" className="settings-row-label">Upsy</motion.span>
                                  </motion.span>
                                </motion.span>
                                <motion.span layout="position" className="settings-row-trail">
                                  <CaretRight size={16} aria-hidden="true" />
                                </motion.span>
                                <span className="connector-row-helper">
                                  <span className={`settings-status-pill connector-row-status ${upsyStatusTone}`}>
                                    {upsyStatusLabel}
                                  </span>
                                  <span className="settings-row-helper connector-row-helper-text">{" · "}Your apps and memory — runs in the cloud.</span>
                                </span>
                              </RowButton>
                            </motion.li>
                            <AnimatePresence initial={false} mode="popLayout">
                            {primaryServers.map(renderConnectorItem)}
                            </AnimatePresence>
                          </HoverPillRows>
                        </motion.div>

                        <motion.section layout="position" className="settings-card connector-tail-computer" data-layout="true" aria-label="Starfall Computer">
                          <motion.div layout="position" className="settings-card-head">
                            <motion.span layout="position" className="settings-row-lead">
                              <span className="settings-row-icon" aria-hidden="true">
                                <Desktop size={20} weight="bold" aria-hidden="true" />
                              </span>
                              <motion.span layout="position" className="settings-row-text">
                                <motion.h3 layout="position" className="settings-card-title">Computer</motion.h3>
                              </motion.span>
                            </motion.span>
                          </motion.div>
                          {/* Status leads the helper line at the label edge,
                              like every connector row above (visual audit
                              2027-01-02): in the head's right slot it was
                              the one state outside the left scanning
                              column, sitting where the rows above put
                              their chevron, so it read as an affordance
                              and a state scan down the list missed it. */}
                          <motion.p layout="position" className="settings-card-helper connector-tail-helper">
                            <span className={`settings-status-pill connector-tail-status${github?.owner ? " is-connected" : ""}`} role="status">
                              {github?.owner ? "Ready" : "Not set up"}
                            </span>
                            {" · "}
                            {github?.owner
                              ? `Your cloud computer and browser. ${computerStatus ? `${computerStatus.files} files, ${computerStatus.snapshots.length} snapshots.` : "Files stay between sessions."} Just ask.`
                              : connectStarted
                                ? "Private Cloudflare Free home. Sign in to continue."
                                : "Free on Cloudflare, with private storage included. Nothing to copy."}
                          </motion.p>
                          <MorphPresence open={Boolean(!github?.owner && github?.deployOwn)} collapseGap={shadeTokens.Space.S}>
                            {connectVercelButton}
                          </MorphPresence>
                        </motion.section>

                        <motion.section layout="position" data-hover-row data-hover-card className="settings-card settings-disclosure settings-expandable-card connector-tail-custom" data-layout="true">
                          <RowButton
                            type="button"
                            className="settings-disclosure-trigger"
                            aria-expanded={moreConnectorsOpen}
                            aria-controls="custom-connectors-body"
                            onClick={() => setMoreConnectorsOpen((prev) => !prev)}
                          >
                            <motion.span layout="position" className="settings-row-lead">
                              <ConnectorAppIcon />
                              <motion.span layout="position" className="settings-row-text">
                                <motion.span layout="position" className="settings-row-label">Custom connectors</motion.span>
                              </motion.span>
                            </motion.span>
                            <CaretDown
                              size={16}
                              aria-hidden="true"
                              className={`settings-chevron ${moreConnectorsOpen ? "is-open" : ""}`}
                            />
                            {/* Helper on its own full-width line, indented
                                to the label edge (visual audit 2027-01-02):
                                inside the lead column it measured 168px of
                                the 232px row at 280px and wrapped to 4 lines
                                beside an empty chevron column, while every
                                connector row above and the Computer helper
                                run full width. Same settings-list-helper
                                pattern as the settings list rows. */}
                            <motion.span layout="position" className="settings-row-helper settings-list-helper">Add any remote MCP server by its https link — Bearer key, custom headers, or OAuth.</motion.span>
                          </RowButton>
                          <AccordionBody open={moreConnectorsOpen} id="custom-connectors-body" collapseGap={shadeTokens.Space.S}>
                              <MorphPresence open={builderServers.length > 0} collapseGap={shadeTokens.Space.M}>
                                <HoverPillRows as="ul" className="settings-row-list" pillRadius={`${shadeTokens.Radius.L}px`}>
                                  <AnimatePresence initial={false} mode="popLayout">
                                  {builderServers.map(renderConnectorItem)}
                                  </AnimatePresence>
                                </HoverPillRows>
                              </MorphPresence>
                              <motion.div layout="position" className="settings-card-actions" data-custom-connector-add>
                                <Button 
                                  type="button"
                                  variant="secondary"
                                  size="M"
                                  onClick={() => {
                                    const created = newMcpServer();
                                    updateServers((list) => [...list, created]);
                                    setExpandedServerId(created.id);
                                  }}
                                >
                                  <Plus size={16} weight="regular" aria-hidden="true" />
                                  <span>Add custom connector</span>
                                </Button>
                              </motion.div>
                              <motion.div layout="position" className="settings-subblock">
                                <motion.h3 layout="position" className="settings-card-title">For builders</motion.h3>
                                <motion.p layout="position" className="settings-card-helper">
                                  Connect your own tools or agents using the Starfall link: <span className="mono">/mcp</span>.
                                </motion.p>
                              </motion.div>
                          </AccordionBody>
                        </motion.section>
                        {/* Status first: this explanation used to open the page,
                            pushing every connector status below a six-line
                            wall on phone. It closes the page verbatim as
                            reference; each row already names its own state. */}
                        <motion.p layout="position" className="settings-card-helper connector-tail-note">Remote MCP servers only — no local connectors. Upsy, InstaBox and your pods by default, plus any remote MCP server by link, with a Bearer key, custom headers, or OAuth. Everything runs on your server, even when your machine is off. Starfall asks before anything risky.</motion.p>
                      </motion.div>
                    </motion.section>
                  )}

                  {section === "mcp" && (
                    <motion.section layout="position" className="settings-section" id="mcp" aria-labelledby="mcp-heading">
                      <h2 id="mcp-heading" className="sr-only">MCP</h2>
                      <motion.div layout="position" className="settings-detail-stack">
                        <motion.div layout="position" className="settings-group">
                          <motion.h3 layout="position" className="settings-group-heading">Your MCP link</motion.h3>
                          <motion.div layout="position" className="settings-input-row">
                            <motion.span layout="position" className="mono mcp-guide-url">{`${window.location.origin}/mcp`}</motion.span>
                            {/* Primary = first step of the OAuth path below (copy the
                                link); creating a full-access key is the "Or" path and
                                stays secondary, so the one loud button never pulls
                                the eye to the riskier route first. While a shown-once
                                key is on screen the primary moves to Copy config
                                below (visual audit 2026-12-31): the loud Copy link
                                was the wrong copy target then, and the right one sat
                                secondary below the fold. One primary, on the
                                irreversible step. */}
                            <Button type="button" variant={mcpKeyOnce ? "secondary" : "primary"} size="M" enableSuccess successLabel="Copied"
                              onClick={() => navigator.clipboard
                                ? navigator.clipboard.writeText(`${window.location.origin}/mcp`)
                                  .then(() => { setCopiedMcp(true); return true; }, () => false)
                                : false}>
                              <AnimatedCopyIcon isCopied={copiedMcp} /><span>Copy link</span>
                            </Button>
                          </motion.div>
                        </motion.div>
                        <motion.div layout="position" className="settings-group">
                          <motion.h3 layout="position" className="settings-group-heading">Connect with OAuth</motion.h3>
                          <motion.ol layout="position" className="cloud-steps">
                            <motion.li layout="position"><span>1</span> Add the link as a remote MCP server in your agent.</motion.li>
                            <motion.li layout="position"><span>2</span> It discovers OAuth automatically and opens Starfall sign-in.</motion.li>
                            <motion.li layout="position"><span>3</span> Approve once — the agent gets a Bearer token.</motion.li>
                          </motion.ol>
                        </motion.div>
                        <motion.div layout="position" className="settings-group">
                          <motion.h3 layout="position" className="settings-group-heading">Or use an API key</motion.h3>
                          <motion.p layout="position" className="settings-card-helper">Create a key, copy it once, send it as Authorization: Bearer. Revoke anytime.</motion.p>
                          <MorphPresence open={Boolean(mcpKeyOnce)} collapseGap={shadeTokens.Space.M}>
                            {/* Copy first, code after (visual audit 2026-12-31):
                                the 284px code block pushed Copy config to y804,
                                below the 800px fold, so the one shown-once action
                                was invisible until scrolling. Actions lead, the
                                config stays below for manual checking. */}
                            <motion.div layout="position" className="settings-card-actions">
                              <Button type="button" variant="primary" size="M" enableSuccess successLabel="Copied"
                                data-mcp-key-action="copy-config"
                                onClick={() => navigator.clipboard
                                  ? navigator.clipboard.writeText(mcpKeyConfig)
                                    .then(() => { setCopiedMcpKey(true); return true; }, () => false)
                                  : false}>
                                <AnimatedCopyIcon isCopied={copiedMcpKey} /><span>Copy config</span>
                              </Button>
                              <Button type="button" variant="tertiary" size="M"
                                data-mcp-key-action="dismiss-once"
                                onClick={() => {
                                  document.querySelector<HTMLElement>("[data-mcp-key-create]")?.focus();
                                  setMcpKeyOnce("");
                                  setCopiedMcpKey(false);
                                }}>
                                <span>Done</span>
                              </Button>
                            </motion.div>
                            <pre className="mcp-guide-code">{mcpKeyConfig}</pre>
                          </MorphPresence>
                          <motion.div layout="position" className="settings-card-actions">
                            <Button type="button" variant="secondary" size="M" data-mcp-key-create="true"
                              disabled={Boolean(mcpKeyBusy)}
                              onClick={() => {
                                if (mcpKeyBusyRef.current) return;
                                setMcpKeyBusy("create");
                                void fetchWithTimeout("/api/mcp-server?action=keys",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"API key"})},15_000)
                                  .then(r=>r.json().catch(()=>null).then(j=>({r,j})))
                                  .then(({r,j})=>{
                                    if (!r.ok || !j?.key) throw new Error("create failed");
                                    setMcpKeyOnce(j.key); setCopiedMcpKey(false); loadMcpKeys();
                                  })
                                  .catch(()=>{ setKeyMsg("API key could not be created just now. Check the list below, then try again in a moment."); loadMcpKeys(); })
                                  .finally(()=>setMcpKeyBusy(""));
                              }}>
                              <LabelSlot active={mcpKeyBusy === "create" ? "Creating…" : "Create API key"} candidates={["Create API key", "Creating…"]} />
                            </Button>
                          </motion.div>
                          {mcpKeysError && (
                            <>
                              <motion.p layout="position" role="alert" className="settings-card-helper is-error">Your API keys could not be loaded just now. Any keys you already made are still active — try again to see and revoke them.</motion.p>
                              <motion.div layout="position" className="settings-card-actions">
                                <Button type="button" variant="secondary" size="M" data-mcp-keys-retry="true"
                                  onClick={() => loadMcpKeys()}>
                                  <span>Try again</span>
                                </Button>
                              </motion.div>
                            </>
                          )}
                          <AnimatePresence initial={false} mode="popLayout">
                          {mcpKeys.map(k=>(
                            <motion.div {...morph} className="settings-input-row" key={k.id} data-mcp-key-row={k.id}>
                              {/* Key identity leads its row (visual audit
                                  2026-12-31): every key is named "API key",
                                  so a 12px muted prefix was the only thing
                                  telling rows apart beside a one-tap,
                                  irreversible Revoke. Name/prefix read at
                                  body size with the created moment under
                                  it, so the key being revoked is the most
                                  recognisable thing in the row. */}
                              <motion.span layout="position" className="mcp-key-identity">
                                <span className="mono mcp-key-name">{k.name} · {k.prefix}…</span>
                                {k.createdAt ? <span className="mcp-key-created">Created {formatScheduleMoment(k.createdAt)}</span> : null}
                              </motion.span>
                              <Button type="button" variant="destructive" size="M"
                                data-mcp-key-action="revoke"
                                disabled={Boolean(mcpKeyBusy)}
                                aria-label={`Revoke API key: ${k.name} ${k.prefix}…`}
                                onClick={() => {
                                  if (mcpKeyBusyRef.current) return;
                                  const ae = document.activeElement;
                                  if (ae instanceof HTMLElement) {
                                    const rows = [...document.querySelectorAll<HTMLElement>("[data-mcp-key-row]")]
                                      .filter((row) => mcpKeys.some((x) => x.id === row.dataset.mcpKeyRow));
                                    const row = ae.closest<HTMLElement>("[data-mcp-key-row]");
                                    if (row && row.dataset.mcpKeyRow === k.id) {
                                      mcpKeyFocusReturnRef.current = { index: rows.indexOf(row) };
                                    }
                                  }
                                  setMcpKeyBusy(k.id);
                                  void fetchWithTimeout("/api/mcp-server?action=keys/revoke",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:k.id})},15_000)
                                    .then(r=>r.json().catch(()=>null).then(j=>({r,j})))
                                    .then(({r,j})=>{ if (!r.ok || j?.ok === false) throw new Error("revoke failed"); loadMcpKeys(); })
                                    .catch(()=>{
                                      mcpKeyFocusReturnRef.current = null;
                                      setKeyMsg("That API key could not be revoked just now. It is still active; try again in a moment.");
                                      loadMcpKeys();
                                    })
                                    .finally(()=>setMcpKeyBusy(""));
                                }}>
                                <LabelSlot active={mcpKeyBusy === k.id ? "Revoking…" : "Revoke"} candidates={["Revoke", "Revoking…"]} />
                              </Button>
                            </motion.div>
                          ))}
                          </AnimatePresence>
                        </motion.div>
                        <motion.div layout="position" className="settings-group">
                          <motion.h3 layout="position" className="settings-group-heading">Tools it gets</motion.h3>
                          <motion.p layout="position" className="settings-card-helper">
                            Memory recall/remember/forget, past chats, schedules,
                            speak/confirm, connectors, run Starfall's agent, ask its
                            models, computer files/browser, account controls, and
                            the full API catalog + call. Secrets are never returned;
                            destructive calls need confirmation.
                          </motion.p>
                        </motion.div>
                        {/* Link first: this explanation used to open the page,
                            pushing the link and Copy below a six-line wall on
                            phone. It closes the page verbatim as reference,
                            same as Connectors; the steps above already say
                            what to do. */}
                        <motion.p layout="position" className="settings-card-helper">
                          Starfall is also a remote MCP server with full platform
                          access: memory, chats, schedules, connectors, Starfall's
                          agent and models, computer, and every API — more than
                          this UI shows. Auth is OAuth or an API key, sent as
                          Authorization: Bearer. Nothing else works.
                        </motion.p>
                      </motion.div>
                    </motion.section>
                  )}

                  {section === "memory" && (
                    <motion.section layout="position" className="settings-section" id="memory" aria-labelledby="memory-heading">
                      <h2 id="memory-heading" className="sr-only">Memory</h2>
                      <motion.div layout="position" className="settings-detail-stack">
                        <AnimatePresence initial={false} mode="popLayout">
                        {!memory ? (
                          <motion.p key="loading" {...morph} className="hint">Loading memory…</motion.p>
                        ) : (
                          <motion.div key="ready" layout="position" className="settings-detail-stack"
                            initial={reducedMotion ? false : { scale: 0.99, y: shadeTokens.Space.S }}
                            animate={{ scale: 1, y: 0, transition: appearTransition }}
                            exit={reducedMotion ? { scale: 1, y: 0 } : { scale: 0.99, y: -shadeTokens.Space.S, transition: departTransition }}>
                          <motion.section layout="position" data-hover-row data-hover-card className="settings-card settings-disclosure settings-expandable-card" data-layout="true">
                              <RowButton
                                type="button"
                                className="settings-disclosure-trigger"
                                data-memory-add=""
                                aria-expanded={addMemoryOpen}
                                aria-controls="add-memory-body"
                                onClick={() => setAddMemoryOpen((prev) => !prev)}
                              >
                                <motion.span layout="position" className="settings-row-text">
                                  <motion.span layout="position" className="settings-row-label">Add a memory</motion.span>
                                  <span className="settings-row-helper">Save a preference, person, or note.</span>
                                </motion.span>
                                <CaretDown
                                  size={16}
                                  aria-hidden="true"
                                  className={`settings-chevron ${addMemoryOpen ? "is-open" : ""}`}
                                />
                              </RowButton>
                              <AccordionBody open={addMemoryOpen} id="add-memory-body" collapseGap={shadeTokens.Space.S}>
                                  <motion.div layout="position">
                                  <motion.div layout="position" className="field-row">
                                    <ShadeSelect className="shade-select" ariaLabel="Memory kind" value={newMemKind} triggerStyle={{ backgroundColor: "var(--shade-base-surface-2)", borderRadius: `${shadeTokens.Radius.L}px` }}
                                      options={MEMORY_KINDS.map((k) => ({ value: k.id, label: k.label }))}
                                      onChange={(e) => setNewMemKind(e.target.value as MemoryKind)} />
                                    {/* Wrapping field (visual audit 2026-12-30): a
                                        one-line input scrolled the start of a normal
                                        memory sentence off the left edge, so what
                                        would be saved could not be proofread before
                                        Save. Same words/type token, text wraps. */}
                                    <ShadeTextArea
                                      value={newMemText}
                                      placeholder="Remember that…"
                                      ariaLabel="New memory"
                                      rows={2}
                                      style={{ ...shadeTokens.Type.Readable.Body.M, backgroundColor: "var(--shade-base-surface-2)", borderRadius: `${shadeTokens.Radius.L}px`, minHeight: shadeTokens.Space["7XL"], flex: 1, minWidth: 0 }}
                                      onChange={(e) => { setNewMemText(e.target.value); setNewMemMsg(""); }}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter" && !e.shiftKey && newMemText.trim()) {
                                          e.preventDefault();
                                          void saveNewMemory();
                                        }
                                      }}
                                    />
                                    <Button 
                                      type="button"
                                      variant={newMemText.trim() ? "primary" : "secondary"}
                                      size="M"
                                      align="start"
                                      disabled={!newMemText.trim()}
                                      enableSuccess={Boolean(newMemText.trim() && !looksSecret(newMemText))}
                                      successLabel="Saved"
                                      onClick={() => saveNewMemory()}
                                    >
                                      <Brain size={18} weight="regular" aria-hidden="true" />
                                      <span>Save</span>
                                    </Button>
                                  </motion.div>
                                  {newMemMsg && (
                                    <motion.p layout="position" role="alert" className="settings-card-helper is-error" style={{ marginTop: shadeTokens.Space.S }}>{newMemMsg}</motion.p>
                                  )}
                                  </motion.div>
                              </AccordionBody>
                            </motion.section>

                            <motion.div layout="position" className="settings-group">
                              <motion.h3 layout="position" className="settings-group-heading">Saved memories</motion.h3>
                              <motion.p layout="position" className="settings-card-helper">Read first, before your chat. Secrets are never saved.</motion.p>
                              <MorphSwap activeKey={visibleRecords(memory.records).length === 0 ? "empty" : "list"}>
                              {visibleRecords(memory.records).length === 0 ? (
                                <motion.div layout="position" className="settings-card">
                                  <motion.p layout="position" className="settings-card-helper">
                                    Nothing saved yet. Tap &ldquo;Add a memory&rdquo; or say &ldquo;Remember that I prefer morning reminders.&rdquo;
                                  </motion.p>
                                </motion.div>
                              ) : (
                                <HoverPillRows as="ul" className="settings-row-list" pillRadius={`${shadeTokens.Radius.L}px`}>
                                  <AnimatePresence initial={false} mode="popLayout">
                                  {visibleRecords(memory.records).map((r) => (
                                    <motion.li {...morph} className="settings-row-item settings-record-item" key={r.id} data-memory-row={r.id}>
                                      <motion.div layout="position" className="settings-record-head">
                                        <motion.span layout="position" className="pill">{MEMORY_KINDS.find((k) => k.id === r.kind)?.label ?? r.kind}</motion.span>
                                        {editMemId !== r.id && (
                                          <Button
                                            type="button"
                                            variant="tertiary"
                                            size="M"
                                            aria-label={`Edit memory: ${r.text}`} title="Edit"
                                            onClick={() => { setEditMemId(r.id); setEditMemText(r.text); setEditMemMsg(""); }}
                                          >
                                            <PencilSimple size={18} weight="regular" aria-hidden="true" />
                                          </Button>
                                        )}
                                      </motion.div>
                                      <MorphSwap activeKey={editMemId === r.id ? "edit" : "view"}>
                                      {editMemId === r.id ? (
                                        <motion.div layout="position">
                                        <motion.div layout="position" className="field-row">
                                          {/* Wrapping field, same as Add a memory
                                              (visual audit 2026-12-31): the one-line
                                              input ellipsized a normal memory
                                              sentence, so the end of the text being
                                              corrected could not be read before Save.
                                              Same ShadeTextArea, type token and fill
                                              as the Add field; text wraps. */}
                                          <ShadeTextArea
                                            value={editMemText}
                                            ariaLabel={`Edit memory: ${r.text}`}
                                            rows={2}
                                            style={{ ...shadeTokens.Type.Readable.Body.M, backgroundColor: "var(--shade-base-surface-2)", borderRadius: `${shadeTokens.Radius.L}px`, minHeight: shadeTokens.Space["7XL"], flex: 1, minWidth: 0 }}
                                            onChange={(e) => { setEditMemText(e.target.value); setEditMemMsg(""); }}
                                            onKeyDown={(e) => {
                                              // Enter saves, same as Add a memory
                                              // and the AI key field above.
                                              if (e.key === "Enter" && !e.shiftKey && editMemText.trim()) {
                                                e.preventDefault();
                                                void saveEditMemory(r.id);
                                              }
                                            }}
                                          />
                                          <motion.div layout="position" className="row btn-row-action">
                                            <Button 
                                              type="button"
                                              variant={editMemText.trim() && editMemText.trim() !== r.text.trim() ? "primary" : "secondary"}
                                              size="M"
                                              disabled={!editMemText.trim()}
                                              enableSuccess={Boolean(editMemText.trim() && editMemText.trim() !== r.text.trim() && !looksSecret(editMemText))}
                                              successLabel="Saved"
                                              aria-label={`Save memory: ${r.text}`}
                                              onClick={() => saveEditMemory(r.id)}
                                            >
                                              <Check size={16} weight="regular" aria-hidden="true" />
                                              <span>Save</span>
                                            </Button>
                                            <Button
                                              type="button"
                                              variant="tertiary"
                                              size="M"
                                              aria-label={`Cancel editing memory: ${r.text}`}
                                              onClick={() => { setEditMemId(null); setEditMemMsg(""); }}
                                            >
                                              Cancel
                                            </Button>
                                          </motion.div>
                                        </motion.div>
                                        <motion.div layout="position" className="settings-card-actions memory-forget-actions">
                                          <Button
                                            type="button"
                                            variant="destructive"
                                            size="M"
                                            data-memory-action="forget"
                                            aria-label={`Forget memory: ${r.text}`}
                                            onClick={() => {
                                              const ae = document.activeElement;
                                              if (ae instanceof HTMLElement) {
                                                const rows = [...document.querySelectorAll<HTMLElement>("[data-memory-row]")]
                                                  .filter((row) => visibleRecords(memory.records).some((x) => x.id === row.dataset.memoryRow));
                                                const row = ae.closest<HTMLElement>("[data-memory-row]");
                                                if (row && row.dataset.memoryRow === r.id) {
                                                  memoryFocusReturnRef.current = { index: rows.indexOf(row) };
                                                }
                                              }
                                              void deleteMemory(r.id).then(touchMemory).catch(() => {
                                                memoryFocusReturnRef.current = null;
                                                announceSettings("Starfall could not forget that just now. It is still saved; try again in a moment.", "memory");
                                                playUiSound("error");
                                              });
                                            }}
                                          >
                                            <Trash size={18} weight="regular" aria-hidden="true" />
                                            <span>Forget</span>
                                          </Button>
                                        </motion.div>
                                        {editMemMsg && (
                                          <motion.p layout="position" role="alert" className="settings-card-helper is-error" style={{ marginTop: shadeTokens.Space.S }}>{editMemMsg}</motion.p>
                                        )}
                                        </motion.div>
                                      ) : (
                                        <motion.div layout="position">
                                          <motion.p layout="position" className="settings-record-text">{r.text}</motion.p>
                                        </motion.div>
                                      )}
                                      </MorphSwap>
                                    </motion.li>
                                  ))}
                                  </AnimatePresence>
                                </HoverPillRows>
                              )}
                              </MorphSwap>
                            </motion.div>

                            

                            

                            <MorphPresence open={syncMsg.startsWith("Your code:")} collapseGap={shadeTokens.Space["2XL"]}>
                              <p className="hint" role="status">{syncMsg}</p>
                            </MorphPresence>

                            {/* While one memory is being edited its card
                                already shows that memory's Forget pill, so
                                the global Forget everything stays hidden
                                until editing ends: two same-colour,
                                same-verb destructive pills 56px apart
                                forced a scope guess (one vs all, and
                                with a single saved memory both delete
                                the same record, only one with a
                                confirm). One Forget on screen at a
                                time; the global one returns on
                                Save/Cancel (visual audit 2026-12-31). */}
                            <MorphPresence open={visibleRecords(memory.records).length > 0 && !editMemId} collapseGap={shadeTokens.Space["2XL"]}>
                            <motion.div layout="position" className="settings-danger-row">
                              <MorphSwap activeKey={confirmForgetAll ? "confirm" : "action"}>
                              {!confirmForgetAll ? (
                                <Button 
                                  type="button"
                                  variant="destructive"
                                  size="M"
                                  onClick={() => setConfirmForgetAll(true)}
                                >
                                  Forget everything
                                </Button>
                              ) : (
                                <motion.div layout="position" className="account-confirm-row">
                                  {/* Confirm question reads as a question
                                      (visual audit 2026-12-31): it wore the
                                      12px status pill ("paused" size) while
                                      Keep/Yes stood 48px tall, and the
                                      inline row wrapped Yes alone under
                                      Keep. Same pattern as Delete cloud
                                      data: label-size question, pair
                                      together below. */}
                                  <motion.span layout="position" className="settings-row-label">Forget all memories?</motion.span>
                                  <motion.div layout="position" className="account-actions-pair">
                                  <Button 
                                    type="button"
                                    variant="primary"
                                    size="M"
                                    onClick={() => setConfirmForgetAll(false)}
                                  >
                                    Keep
                                  </Button>
                                  <Button 
                                    type="button"
                                    variant="destructive"
                                    size="M"
                                    onClick={() => {
                                      // Say "forgot" only after the write lands;
                                      // on failure the confirm stays open for
                                      // one-tap retry (audit 2027-01-02). The
                                      // write is local tombstones; sync to
                                      // other devices is queued and can fail,
                                      // so claim synced devices only as
                                      // pending, never done (same audit).
                                      void forgetEverything().then((state) => {
                                        touchMemory(state);
                                        setConfirmForgetAll(false);
                                        log("Forgot everything on this device. Your synced devices forget it when sync finishes.", "memory");
                                      }).catch(() => {
                                        announceSettings("Starfall could not forget everything just now. Your memories are still saved; try again in a moment.", "memory");
                                        playUiSound("error");
                                      });
                                    }}
                                  >
                                    Yes, forget all
                                  </Button>
                                  </motion.div>
                                </motion.div>
                              )}
                              </MorphSwap>
                            </motion.div>
                            </MorphPresence>
                          </motion.div>
                        )}
                        </AnimatePresence>
                      </motion.div>
                    </motion.section>
                  )}

                  {section === "schedules" && (
                    <motion.section layout="position" className="settings-section" id="schedules" aria-labelledby="schedules-heading">
                      <h2 id="schedules-heading" className="sr-only">Schedules</h2>
                      <motion.div layout="position" className="settings-detail-stack">
                        <AnimatePresence initial={false} mode="popLayout">
                        {!memory ? (
                          <motion.p key="loading" {...morph} className="hint">Loading schedules…</motion.p>
                        ) : (
                          <motion.div key="ready" layout="position" className="settings-detail-stack"
                            initial={reducedMotion ? false : { scale: 0.99, y: shadeTokens.Space.S }}
                            animate={{ scale: 1, y: 0, transition: appearTransition }}
                            exit={reducedMotion ? { scale: 1, y: 0 } : { scale: 0.99, y: -shadeTokens.Space.S, transition: departTransition }}>
                            <motion.section layout="position" className="settings-card">
                              <motion.h3 layout="position" className="settings-card-title">Add a schedule</motion.h3>
                              <motion.div layout="position" className="settings-input-row">
                                {/* Plain-words schedule is a sentence, not a
                                    short code: a one-line input scrolled its
                                    start (day + time) out of sight at 360px,
                                    so the user confirmed what they could no
                                    longer read. The existing ShadeTextArea
                                    wraps the whole sentence (visual audit
                                    2026-12-30); Enter still submits.
                                    flex basis 0% like every other settings
                                    input: basis auto claimed the full row
                                    at 360px and wrapped the + button below
                                    the field, detached from what it adds. */}
                                <ShadeTextArea
                                  value={schedWords}
                                  placeholder="Every weekday 9am open WhatsApp…"
                                  ariaLabel="New schedule in plain words"
                                  rows={2}
                                  style={{ ...shadeTokens.Type.Readable.Body.M, backgroundColor: "var(--shade-base-surface-2)", borderRadius: `${shadeTokens.Radius.L}px`, minHeight: shadeTokens.Space["7XL"], flex: "1 1 0%", minWidth: 0 }}
                                  onChange={(e) => setSchedWords(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" && !e.shiftKey && schedWords.trim()) {
                                      e.preventDefault();
                                      void submitScheduleWords(schedWords);
                                    }
                                  }}
                                />
                                <Button
                                  type="button"
                                  variant={schedWords.trim() ? "primary" : "secondary"}
                                  size="M"
                                  data-schedule-add
                                  enableSuccess={Boolean(schedWords.trim())}
                                  successLabel="Added"
                                  aria-label="Add schedule" title="Add schedule"
                                  onClick={() => schedWords.trim() ? submitScheduleWords(schedWords) : false}
                                >
                                  <Plus size={18} weight="regular" aria-hidden="true" />
                                </Button>
                              </motion.div>
                            </motion.section>

                            <MorphPresence open={Boolean(pendingSchedRun)} className="confirm-bar" role="alert" collapseGap={shadeTokens.Space["2XL"]}>
                              {pendingSchedRun && (<>
                                <motion.span layout="position">Run <strong>{pendingSchedRun.actionText}</strong>?</motion.span>
                                <motion.div layout="position" className="row" onKeyDown={(e) => {
                                  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setPendingSchedRun(null); }
                                }}>
                                  <Button 
                                    type="button"
                                    variant="primary"
                                    size="M"
                                    onClick={() => {
                                      const run = pendingSchedRun;
                                      setPendingSchedRun(null);
                                      void runScheduleRef.current(run, true);
                                    }}
                                  >
                                    Allow
                                  </Button>
                                  <Button 
                                    type="button"
                                    variant="tertiary"
                                    size="M"
                                    data-schedule-action="cancel-run"
                                    onClick={() => setPendingSchedRun(null)}
                                  >
                                    Cancel
                                  </Button>
                                </motion.div>
                              </>)}
                            </MorphPresence>

                            <MorphPresence open={cloudQueue.length > 0} collapseGap={shadeTokens.Space["2XL"]}>
                              <motion.div layout="position" className="settings-group">
                                <motion.h3 layout="position" className="settings-group-heading">Needs your yes</motion.h3>
                                <HoverPillRows as="ul" className="settings-row-list" pillRadius={`${shadeTokens.Radius.L}px`}>
                                  <AnimatePresence initial={false} mode="popLayout">
                                  {cloudQueue.map((item) => (
                                    <motion.li {...morph} className="settings-row-item settings-record-item" key={item.id} data-cloud-confirm={item.id}>
                                      <motion.p layout="position" className="settings-record-text">{item.actionText}</motion.p>
                                      <motion.p layout="position" className="hint">Waited in your cloud since {formatScheduleMoment(item.at)}. Risky steps never run silently.</motion.p>
                                      <motion.div layout="position" className="settings-card-actions">
                                        <Button
                                          type="button"
                                          variant="primary"
                                          size="M"
                                          data-cloud-action="allow"
                                          onClick={() => {
                                            const schedule = memory.schedules.find((x) => x.id === item.scheduleId && !x.deleted);
                                            clearCloudConfirm(item.id, false);
                                            if (schedule) void runScheduleRef.current(schedule, true);
                                          }}
                                        >
                                          Allow
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="tertiary"
                                          size="M"
                                          data-cloud-action="dismiss"
                                          onClick={() => clearCloudConfirm(item.id)}
                                        >
                                          Dismiss
                                        </Button>
                                      </motion.div>
                                    </motion.li>
                                  ))}
                                  </AnimatePresence>
                                </HoverPillRows>
                              </motion.div>
                            </MorphPresence>

                            <MorphPresence open={cloudHistory.length > 0} collapseGap={shadeTokens.Space["2XL"]}>
                              <motion.div layout="position" className="settings-group">
                                <motion.h3 layout="position" className="settings-group-heading">Ran in your cloud</motion.h3>
                                <HoverPillRows as="ul" className="settings-row-list" pillRadius={`${shadeTokens.Radius.L}px`}>
                                  <AnimatePresence initial={false} mode="popLayout">
                                  {cloudHistory.map((h, i) => (
                                    <motion.li {...morph} className="settings-row-item settings-record-item" key={`${h.at}-${i}`}>
                                      <motion.p layout="position" className="settings-record-text">{h.note}</motion.p>
                                      {/* Failed run wears the error tone (visual audit
                                          2027-01-01, contrast lens): "could not finish"
                                          read in the same Content 2 grey, same 12/400,
                                          as "done" and "held for quiet hours" beside
                                          it, so the one row that needs attention was
                                          indistinguishable by strength from success.
                                          Same .err tone as .status .err; done/held/
                                          waiting stay calm grey. */}
                                      <motion.p layout="position" className="hint">{formatScheduleMoment(h.at)} · <span className={h.status.startsWith("failed") ? "err" : undefined}>{h.status.startsWith("ran:") ? "done" : h.status === "reminder-pushed" ? "reminded" : h.status === "held-quiet-hours" ? "held for quiet hours" : h.status.startsWith("failed") ? "could not finish" : h.status.startsWith("queued") ? "waiting for your yes" : "done"}</span></motion.p>
                                    </motion.li>
                                  ))}
                                  </AnimatePresence>
                                </HoverPillRows>
                              </motion.div>
                            </MorphPresence>

                            <motion.div layout="position" className="settings-group">
                              <motion.h3 layout="position" className="settings-group-heading">Scheduled</motion.h3>
                              <MorphSwap activeKey={memory.schedules.filter((x) => !x.deleted).length === 0 ? "empty" : "list"}>
                              {memory.schedules.filter((x) => !x.deleted).length === 0 ? (
                                <motion.div layout="position" className="settings-card">
                                  <motion.p layout="position" className="settings-card-helper">
                                    No schedules yet. Try: &ldquo;Every weekday 9am remind me to drink water.&rdquo;
                                  </motion.p>
                                </motion.div>
                              ) : (
                                <HoverPillRows as="ul" className="settings-row-list" pillRadius={`${shadeTokens.Radius.L}px`}>
                                  <AnimatePresence initial={false} mode="popLayout">
                                  {memory.schedules.filter((x) => !x.deleted).map((schedule) => (
                                    <motion.li {...morph} className="settings-row-item settings-record-item" key={schedule.id} data-schedule-row={schedule.id}>
                                      <motion.div layout="position" className="settings-record-head">
                                        {/* Pause first in DOM so it can float and the
                                            title wraps around it (visual audit
                                            2027-01-02): a long title then takes the
                                            full card measure below the icon instead
                                            of a narrow column beside empty space.
                                            Title/status are not focusable, so tab
                                            order is unchanged. */}
                                        <Button
                                          type="button"
                                          variant="tertiary"
                                          size="M"
                                          aria-label={`${schedule.enabled ? "Pause" : "Resume"} schedule: ${schedule.title}`} title={schedule.enabled ? "Pause" : "Resume"}
                                          onClick={() => updateScheduleFromSettings({
                                            ...schedule, enabled: !schedule.enabled, updatedAt: Date.now(),
                                            nextRunAt: !schedule.enabled ? computeNextRun({ ...schedule, enabled: true }) : schedule.nextRunAt,
                                          })}
                                        >
                                          <MorphIcon iconKey={schedule.enabled ? "pause" : "play"} size={18}>
                                            {schedule.enabled
                                              ? <Pause size={18} weight="regular" aria-hidden="true" />
                                              : <Play size={18} weight="regular" aria-hidden="true" />}
                                          </MorphIcon>
                                        </Button>
                                        <motion.strong layout="position" className="settings-row-label">{schedule.title}</motion.strong>
                                        {/* Cadence once: describeSchedule below already
                                            opens with it ("Weekdays 9:00 AM — …"), so a
                                            recurrence pill on every card repeated it and
                                            buried "paused" inside the duplicate. The pill
                                            now shows only what the sentence cannot say —
                                            automatic, paused — so paused is the one
                                            distinct mark in the list (visual audit
                                            2026-12-31). */}
                                        {/* Pause-all is a pause too (visual audit
                                            2026-12-31): with the global toggle on,
                                            the card still read fully active — no
                                            pill, Next run shown — so the one place
                                            schedules are read hid the one state
                                            that stops them all. Same pill, same
                                            word as an individual pause. */}
                                        {(schedule.kind === "event" || !schedule.enabled || memory.settings.schedulesPaused) && (
                                          <motion.span layout="position" className={`pill${schedule.enabled && !memory.settings.schedulesPaused ? "" : " is-paused"}`}>{schedule.kind === "event" ? "automatic" : ""}{schedule.kind === "event" && (!schedule.enabled || memory.settings.schedulesPaused) ? " · " : ""}{schedule.enabled && !memory.settings.schedulesPaused ? "" : "paused"}</motion.span>
                                        )}
                                      </motion.div>
                                      <motion.p layout="position" className="settings-record-text">{scheduleCardLine(schedule)}</motion.p>
                                      {/* Paused means no next run (visual audit
                                          2027-01-02): the pill said "paused" in
                                          Content 1 while this line still promised
                                          "Next: <time>" / "Checks every N min"
                                          under it — one card, two states, and the
                                          promise was the longer text. A paused
                                          card (its own pause or pause-all) shows
                                          only its last run; the cadence sentence
                                          above already says when it would run. */}
                                      {(schedule.enabled && !memory.settings.schedulesPaused) || schedule.lastRunAt ? (
                                        <motion.p layout="position" className="hint">
                                          {schedule.enabled && !memory.settings.schedulesPaused
                                            ? <>
                                                {schedule.kind === "time" && schedule.nextRunAt
                                                  ? `Next: ${formatScheduleMoment(schedule.nextRunAt, schedule.timezone)} (${schedule.timezone})`
                                                  : schedule.kind === "event"
                                                    ? `Checks every ${schedule.pollMinutes} min`
                                                    : "No next run"}
                                                {schedule.lastRunAt ? ` · last ${formatScheduleMoment(schedule.lastRunAt, schedule.timezone)}` : ""}
                                              </>
                                            : `Last: ${formatScheduleMoment(schedule.lastRunAt as number, schedule.timezone)}`}
                                        </motion.p>
                                      ) : null}
                                      <MoreDisclosure label="More" ariaLabel={`More actions for schedule: ${schedule.title}`} bodyClassName="record-more-actions" flush>
                                        <Button 
                                          type="button"
                                          variant="tertiary"
                                          size="M"
                                          aria-label={`Snooze 30m schedule: ${schedule.title}`}
                                          onClick={() => updateScheduleFromSettings({
                                            ...schedule, nextRunAt: Date.now() + 30 * 60_000, updatedAt: Date.now(),
                                          })}
                                        >
                                          Snooze 30m
                                        </Button>
                                        {/* Mode pills always filled (visual audit
                                            2026-12-31): the label already names the
                                            current mode (Ask first/Trusted,
                                            Always-on/This device), so fill must mean
                                            "this mode is current" for both. Fill by
                                            raw boolean made default Ask first plain
                                            beside filled Always-on — Ask first read
                                            as off, the safety state inverted. One-shot
                                            Snooze/Run now stay plain tertiary. */}
                                        <Button 
                                          type="button"
                                          variant="secondary"
                                          size="M"
                                          aria-pressed={schedule.trusted}
                                          aria-label={`${schedule.trusted ? "Trusted" : "Ask first"} schedule: ${schedule.title}`}
                                          onClick={() => updateScheduleFromSettings({ ...schedule, trusted: !schedule.trusted, updatedAt: Date.now() })}
                                        >
                                          <LabelSlot active={schedule.trusted ? "Trusted" : "Ask first"} candidates={["Trusted", "Ask first"]} />
                                        </Button>
                                        <Button 
                                          type="button"
                                          variant="secondary"
                                          size="M"
                                          aria-pressed={schedule.cloud !== false}
                                          aria-label={`${schedule.cloud !== false ? "Always-on" : "This device"} schedule: ${schedule.title}`}
                                          onClick={() => updateScheduleFromSettings({ ...schedule, cloud: schedule.cloud === false, updatedAt: Date.now() })}
                                        >
                                          <LabelSlot active={schedule.cloud !== false ? "Always-on" : "This device"} candidates={["Always-on", "This device"]} />
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="tertiary"
                                          size="M"
                                          data-schedule-run={schedule.id}
                                          aria-label={`Run now schedule: ${schedule.title}`}
                                          onClick={() => void runScheduleRef.current(schedule)}
                                        >
                                          <Play size={16} weight="regular" aria-hidden="true" />
                                          <span>Run now</span>
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="destructive"
                                          size="M"
                                          data-schedule-action="delete"
                                          aria-label={`Delete schedule: ${schedule.title}`}
                                          onClick={() => {
                                            const ae = document.activeElement;
                                            if (ae instanceof HTMLElement) {
                                              const rows = [...document.querySelectorAll<HTMLElement>("[data-schedule-row]")]
                                                .filter((row) => memory.schedules.some((x) => !x.deleted && x.id === row.dataset.scheduleRow));
                                              const row = ae.closest<HTMLElement>("[data-schedule-row]");
                                              if (row && row.dataset.scheduleRow === schedule.id) {
                                                scheduleFocusReturnRef.current = { index: rows.indexOf(row) };
                                              }
                                            }
                                            void deleteScheduleHonest(schedule);
                                          }}
                                        >
                                          <Trash size={16} weight="regular" aria-hidden="true" />
                                          <span>Delete</span>
                                        </Button>
                                      </MoreDisclosure>
                                    </motion.li>
                                  ))}
                                  </AnimatePresence>
                                </HoverPillRows>
                              )}
                              </MorphSwap>
                            </motion.div>


                            <motion.div layout="position" className="settings-group">
                              <motion.h3 layout="position" className="settings-group-heading">Alerts</motion.h3>
                              <HoverPillRows className="settings-row-list" role="group" aria-label="Schedule alerts" pillRadius={`${shadeTokens.Radius.L}px`}>
                                <SwitchRow
                                  label="Pause all schedules"
                                  description="Temporarily stop all scheduled runs."
                                  checked={memory.settings.schedulesPaused}
                                  onToggle={() => void saveMemorySettings({ ...memory.settings, schedulesPaused: !memory.settings.schedulesPaused, schedulesPausedAt: Date.now() }).then(touchMemory).catch(() => announceSettings("Starfall could not change that just now. Schedules are unchanged; try again in a moment.", "schedules"))}
                                />
                                <SwitchRow
                                  label="Notifications"
                                  descriptionTone={notifPerm === "denied" || notifPerm === "unsupported" ? "warning" : undefined}
                                  description={notifPerm === "denied"
                                    ? "Blocked in browser settings. Allow notifications there to get alerts."
                                    : notifPerm === "unsupported"
                                      ? "Not supported in this browser."
                                      : notifPerm === "granted"
                                        ? "On. Change it in browser settings."
                                        : "Get alerts when a scheduled task runs."}
                                  checked={notifPerm === "granted"}
                                  disabled={notifPerm !== "default"}
                                  onToggle={() => void requestNotifications()}
                                />
                              </HoverPillRows>
                              {/* Explanation closes the Alerts group, action
                                  first — same order as Connectors and MCP.
                                  Inside the group it sits at the group's
                                  24px text rhythm; as a page-stack sibling
                                  it floated 44px below Notifications, past
                                  the 32px page gap, reading as a new
                                  section with no heading (visual audit
                                  2026-12-31). */}
                              <motion.p layout="position" className="settings-card-helper">Runs in your cloud, even with the app closed and phone off. Quiet 9:30 PM–6:30 AM. Risky steps ask first.</motion.p>
                            </motion.div>
                          </motion.div>
                        )}
                        </AnimatePresence>
                      </motion.div>
                    </motion.section>
                  )}

                  {section === "key" && (
                    <motion.section layout="position" className="settings-section" id="key" aria-labelledby="key-heading">
                      <h2 id="key-heading" className="sr-only">AI key</h2>
                      <motion.div layout="position" className="settings-detail-stack">
                        <MorphSwap activeKey={keyReady ? "ready" : "paste"} collapseGap={shadeTokens.Space["2XL"]}>
                        {keyReady ? (
                          <motion.section layout="position" className="settings-card">
                            <motion.div layout="position" className="settings-card-head">
                              <motion.h3 layout="position" className="settings-card-title">Gemini key</motion.h3>
                              <motion.span layout="position" className="settings-status-pill is-connected mono">{keyMask}</motion.span>
                            </motion.div>
                            <motion.p layout="position" className="settings-card-helper">{github?.user ? "Saved encrypted in your cloud. This device never holds it." : "Sign in with Cloudflare to save it encrypted in your cloud."}</motion.p>
                            {/* No get-a-key button once a key is saved
                                (visual audit 2026-12-31): this state has
                                no paste field, so a newly created key had
                                nowhere to go — the button was a dead end
                                given the same weight as Remove. It stays
                                beside Save in the paste state, where the
                                new key can actually be entered. */}
                            <motion.div layout="position" className="settings-card-actions">
                              <Button
                                type="button"
                                variant="destructive"
                                size="M"
                                disabled={keyBusy}
                                onClick={() => void removeKey()}
                              >
                                <Trash size={16} weight="regular" aria-hidden="true" />
                                <LabelSlot active={keyBusy ? "Removing…" : "Remove"} candidates={["Remove", "Removing…"]} />
                              </Button>
                            </motion.div>

                            <motion.div layout="position" className="ai-settings">
                              <motion.div layout="position" className="ai-setting"><motion.span layout="position">Gemini model</motion.span>
                                <ShadeSelect className="shade-select" ariaLabel="Gemini model" value={ai.geminiModel} triggerStyle={{ backgroundColor: "var(--shade-base-surface-2)", borderRadius: `${shadeTokens.Radius.L}px` }}
                                  options={GEMINI_MODELS.map((m) => ({ value: m.id, label: m.label }))}
                                  onChange={(e) => setAi({ ...ai, geminiModel: e.target.value })} /></motion.div>
                              <motion.div layout="position" className="ai-setting"><motion.span layout="position">Voice</motion.span>
                                <ShadeSelect className="shade-select" ariaLabel="Gemini voice" value={voice} triggerStyle={{ backgroundColor: "var(--shade-base-surface-2)", borderRadius: `${shadeTokens.Radius.L}px` }}
                                  options={LIVE_VOICES.map((v) => ({ value: v, label: v }))}
                                  onChange={(e) => { setVoice(e.target.value); try { localStorage.setItem(STORAGE_KEYS.voice, e.target.value); } catch { /* private mode */ } }} /></motion.div>
                              <motion.div layout="position" className="ai-setting ai-setting-segmented"><motion.span layout="position">Thinking</motion.span>
                                <SegmentedTab ariaLabel="Thinking" layoutId="gemini-thinking" activeTab={thinking}
                                  tabs={[{ id: "MINIMAL", title: "Fast" }, { id: "LOW", title: "Balanced" }, { id: "MEDIUM", title: "Deep" }, { id: "HIGH", title: "Deepest" }]}
                                  onTabClick={(id) => { setThinking(id as ThinkingLevel); try { localStorage.setItem(STORAGE_KEYS.thinking, id); } catch { /* private mode */ } }} /></motion.div>
                              <motion.div layout="position" className="ai-setting ai-setting-segmented"><motion.span layout="position">Creativity</motion.span>
                                <SegmentedTab ariaLabel="Creativity" layoutId="gemini-creativity" activeTab={ai.geminiCreativity}
                                  tabs={[{ id: "calm", title: "Calm" }, { id: "balanced", title: "Balanced" }, { id: "creative", title: "Creative" }]}
                                  onTabClick={(id) => setAi({ ...ai, geminiCreativity: id as AiSettings["geminiCreativity"] })} /></motion.div>
                              <motion.div layout="position" className="ai-setting ai-setting-segmented"><motion.span layout="position">Gemini reply length</motion.span>
                                <SegmentedTab ariaLabel="Gemini reply length" layoutId="gemini-length" activeTab={ai.geminiLength}
                                  tabs={[{ id: "short", title: "Short" }, { id: "normal", title: "Normal" }, { id: "long", title: "Long" }]}
                                  onTabClick={(id) => setAi({ ...ai, geminiLength: id as AiSettings["geminiLength"] })} /></motion.div>
                            </motion.div>
                            <motion.p layout="position" className="hint">
                              Free keys ($0) may be used by Google to improve its services; paid keys are not.
                            </motion.p>
                          </motion.section>
                        ) : (
                          <motion.section layout="position" className="settings-card">
                            <motion.p layout="position" className="settings-card-helper">
                              {github?.user ? "Free, no card. Saved encrypted in your cloud, never on this device." : "Free, no card. Sign in with Cloudflare to save it encrypted in your cloud."}
                            </motion.p>
                            <motion.div layout="position" className="settings-input-row">
                              {/* Field locks while Checking… (audit
                                  2027-01-02): it stayed editable during
                                  the save, so a newer key pasted
                                  mid-check was silently wiped when the
                                  old key's success cleared the field and
                                  flipped to Saved — reading as if the
                                  new key had saved. */}
                              <ShadeInput
                                type="password"
                                value={keyInput}
                                disabled={keyBusy}
                                placeholder="Paste your free key…"
                                onChange={(e) => setKeyInput(e.target.value)}
                                onKeyDown={(e) => { if (e.key === "Enter") void saveKey(); }}
                                ariaLabel="AI key"
                                autoComplete="off"
                                wrapperStyle={{ flex: 1, minWidth: 0 }}
                                style={{ backgroundColor: "var(--shade-base-surface-2)", borderRadius: `${shadeTokens.Radius.L}px` }}
                              />
                            </motion.div>
                            <motion.div layout="position" className="settings-card-actions">
                              <Button
                                type="button"
                                variant="primary"
                                size="M"
                                disabled={keyBusy}
                                enableSuccess={Boolean(keyInput.trim()) && !keyBusy}
                                successLabel="Saved"
                                onClick={() => saveKey()}
                              >
                                <LabelSlot active={keyBusy ? "Checking…" : "Save"} candidates={["Save", "Checking…"]} />
                              </Button>
                              <Button 
                                type="button"
                                variant="secondary"
                                size="M"
                                onClick={() => window.open("https://aistudio.google.com/apikey", "_blank", "noopener,noreferrer")}
                              >
                                Get free key
                              </Button>
                            </motion.div>
                            {/* No Gemini tuning selectors until a key is
                                saved (visual audit 2027-01-02): model,
                                voice, thinking, creativity and reply
                                length cannot act yet, so five full-
                                strength labels and controls buried the
                                one next step and pushed the ChatGPT
                                card off the first phone screen — the
                                same rule the ChatGPT card below already
                                follows. They appear in the saved-key
                                card above; the free-key privacy hint
                                stays here, beside the get-key button. */}
                            <motion.p layout="position" className="hint">
                              Free keys ($0) may be used by Google to improve its services; paid keys are not.
                            </motion.p>
                          </motion.section>
                        )}
                        </MorphSwap>
                        <motion.section layout="position" className="settings-card">
                          <motion.div layout="position" className="settings-card-head">
                            <motion.h3 layout="position" className="settings-card-title">ChatGPT plan</motion.h3>
                            <motion.span layout="position" className={`settings-status-pill${chatgpt?.connected ? " is-connected" : ""}`}>{chatgpt?.connected ? "Using ChatGPT plan" : "Optional"}</motion.span>
                          </motion.div>
                          <motion.p layout="position" className="settings-card-helper">
                            {chatgpt?.connected
                              ? `${chatgpt.modelName ?? "GPT"} answers typed replies on your plan. Voice stays Gemini.`
                              : "Plus or Pro can bring GPT here, no API key. Free plan cannot share usage yet."}
                          </motion.p>

                          {/* Disconnected: model/reasoning/length cannot act
                              yet and Voice duplicates the Gemini voice above,
                              so the controls stay hidden until connected —
                              Continue is the one visible next step, not a
                              button buried under dead controls. */}
                          <MorphPresence open={Boolean(chatgpt?.connected)} collapseGap={shadeTokens.Space.S}>
                          <motion.div layout="position" className="ai-settings">
                            <motion.div layout="position" className="ai-setting"><motion.span layout="position">ChatGPT model</motion.span>
                              <ShadeSelect className="shade-select" ariaLabel="ChatGPT model" value={ai.chatgptModel} disabled={!chatgpt?.connected} triggerStyle={{ backgroundColor: "var(--shade-base-surface-2)", borderRadius: `${shadeTokens.Radius.L}px` }}
                                /* Plan-default label stays short (visual audit
                                   2027-01-02): appending the model name made
                                   the trigger ellipsize at 280px (209px label
                                   in 196px, "GPT-5.2 Thin...") while the card
                                   helper directly above already names the
                                   model in full — one place, no truncation. */
                                options={[{ value: "", label: "Plan default" }, ...(chatgpt?.models ?? []).map((m) => ({ value: m.slug, label: m.name }))]}
                                onChange={(e) => setAi({ ...ai, chatgptModel: e.target.value })} /></motion.div>
                            {/* No Voice control in this card (visual audit
                                2026-12-31): it duplicated the Gemini Voice
                                select above — same value, same setter — so
                                the page showed two Voice pickers for one
                                setting, grouped as if ChatGPT had its own.
                                The helper above already says voice stays
                                Gemini; that one picker is the place. */}
                            <motion.div layout="position" className="ai-setting ai-setting-segmented"><motion.span layout="position">Reasoning</motion.span>
                              <SegmentedTab ariaLabel="Reasoning" layoutId="chatgpt-reasoning" activeTab={ai.chatgptReasoning}
                                tabs={[{ id: "low", title: "Fast" }, { id: "medium", title: "Balanced" }, { id: "high", title: "Deep" }]}
                                onTabClick={(id) => setAi({ ...ai, chatgptReasoning: id as AiSettings["chatgptReasoning"] })} /></motion.div>
                            <motion.div layout="position" className="ai-setting ai-setting-segmented"><motion.span layout="position">ChatGPT reply length</motion.span>
                              <SegmentedTab ariaLabel="ChatGPT reply length" layoutId="chatgpt-length" activeTab={ai.chatgptLength}
                                tabs={[{ id: "short", title: "Short" }, { id: "normal", title: "Normal" }, { id: "long", title: "Long" }]}
                                onTabClick={(id) => setAi({ ...ai, chatgptLength: id as AiSettings["chatgptLength"] })} /></motion.div>
                          </motion.div>
                          </MorphPresence>
                          <motion.div layout="position" className="settings-card-actions" style={{ position: "relative" }}>
                            <MorphSwap activeKey={chatgpt?.connected ? "connected" : "connect"}>
                            {chatgpt?.connected ? (
                              <motion.div layout="position" className="settings-card-actions" style={{ marginTop: 0 }}>
                                <Button type="button" variant="secondary" size="M"
                                  onClick={() => window.open("https://chatgpt.com/settings/usage", "_blank", "noopener,noreferrer")}>
                                  Manage usage
                                </Button>
                                <Button type="button" variant="destructive" size="M"
                                  data-chatgpt-action="disconnect"
                                  disabled={Boolean(chatgptBusy)}
                                  onClick={() => {
                                    if (chatgptBusyRef.current) return;
                                    setChatgptBusy("disconnect");
                                    void fetchWithTimeout("/api/chatgpt", { method: "DELETE" }, 20_000)
                                      .then((r) => {
                                        if (!r.ok) throw new Error("disconnect failed");
                                        setChatgpt({ connected: false });
                                        setKeyMsg("ChatGPT disconnected. Gemini is your lane again.");
                                      })
                                      .catch(() => setKeyMsg("ChatGPT could not disconnect just now. It is still connected; try again in a moment."))
                                      .finally(() => setChatgptBusy(""));
                                  }}>
                                  <LabelSlot active={chatgptBusy === "disconnect" ? "Disconnecting…" : "Disconnect"} candidates={["Disconnect", "Disconnecting…"]} />
                                </Button>
                              </motion.div>
                            ) : (
                              <motion.div layout="position" className="settings-card-actions" style={{ marginTop: 0 }}>
                              <Button type="button" variant="secondary" size="M"
                                disabled={Boolean(chatgptBusy)}
                                onClick={() => {
                                  if (chatgptBusyRef.current) return;
                                  setChatgptBusy("start");
                                  void fetchWithTimeout("/api/chatgpt/start", { method: "POST" }, 15_000)
                                    .then((r) => r.json()).then((d) => {
                                      if (d?.authorizeUrl) {
                                        setChatgptStarted(true);
                                        const opened = window.open(d.authorizeUrl, "_blank", "noopener,noreferrer");
                                        if (opened) {
                                          setChatgptAuthorizeUrl("");
                                          setKeyMsg("Sign in to ChatGPT in the new tab. It will land on a 127.0.0.1 page that does not load — that is expected. Copy that full address and paste it below.");
                                        } else {
                                          // Blocked popup: never claim a tab
                                          // that does not exist. Keep the
                                          // address for a direct tap below.
                                          setChatgptAuthorizeUrl(d.authorizeUrl);
                                          setKeyMsg("Your browser blocked the ChatGPT sign-in tab. Tap Open ChatGPT sign-in below, sign in there, then copy the 127.0.0.1 address it lands on and paste it here.");
                                        }
                                      } else setKeyMsg(d?.error ? `ChatGPT sign-in could not start: ${d.error}` : "ChatGPT sign-in could not start. Nothing changed; Gemini stays your lane.");
                                    }).catch(() => setKeyMsg("ChatGPT sign-in could not start. Nothing changed; Gemini stays your lane."))
                                    .finally(() => setChatgptBusy(""));
                                }}>
                                <LabelSlot active={chatgptBusy === "start" ? "Starting…" : "Continue with ChatGPT"} candidates={["Continue with ChatGPT", "Starting…"]} />
                              </Button>
                              <MorphPresence open={chatgptStarted} collapseGap={shadeTokens.Space.S}>
                                {chatgptAuthorizeUrl ? (
                                  <motion.div layout="position" className="settings-card-actions" style={{ marginTop: 0, marginBottom: shadeTokens.Space.S }}>
                                    <Button type="button" variant="primary" size="M" data-chatgpt-action="open-signin"
                                      onClick={() => window.open(chatgptAuthorizeUrl, "_blank", "noopener,noreferrer")}>
                                      Open ChatGPT sign-in
                                    </Button>
                                  </motion.div>
                                ) : null}
                                <motion.div layout="position" className="field-row" data-chatgpt-paste="true">
                                  {/* Same mid-flight edit wipe as the
                                      AI key field above: lock while
                                      connecting. */}
                                  <ShadeInput type="text" value={chatgptPaste}
                                    disabled={Boolean(chatgptBusy)}
                                    placeholder="Paste the 127.0.0.1 address here…"
                                    ariaLabel="ChatGPT callback address"
                                    wrapperStyle={{ flex: 1, minWidth: 0 }}
                                    style={{ backgroundColor: "var(--shade-base-surface-2)", borderRadius: `${shadeTokens.Radius.L}px` }}
                                    onChange={(e) => setChatgptPaste(e.target.value)} />
                                  <Button type="button" variant="primary" size="M" align="start"
                                    disabled={!chatgptPaste.trim() || Boolean(chatgptBusy)}
                                    onClick={() => {
                                      if (chatgptBusyRef.current) return;
                                      setChatgptBusy("complete");
                                      // Server exchange + model list can take
                                      // ~30s worst case; deadline sits above it.
                                      void fetchWithTimeout("/api/chatgpt/complete", {
                                        method: "POST", headers: { "Content-Type": "application/json" },
                                        body: JSON.stringify({ callbackUrl: chatgptPaste.trim() }),
                                      }, 45_000).then((r) => r.json()).then((d) => {
                                        setKeyMsg(d?.message ?? "ChatGPT was not connected. Nothing changed; Gemini stays your lane.");
                                        if (d?.ok) {
                                          setChatgptPaste(""); setChatgptStarted(false); setChatgptAuthorizeUrl("");
                                          void fetchWithTimeout("/api/chatgpt", {}, 10_000).then((r) => r.ok ? r.json() : null).then(setChatgpt).catch(() => undefined);
                                        }
                                      }).catch(() => setKeyMsg("ChatGPT was not connected. Nothing changed; Gemini stays your lane."))
                                        .finally(() => setChatgptBusy(""));
                                    }}>
                                    <LabelSlot active={chatgptBusy === "complete" ? "Connecting…" : "Finish connecting"} candidates={["Finish connecting", "Connecting…"]} />
                                  </Button>
                                </motion.div>
                              </MorphPresence>
                              </motion.div>
                            )}
                            </MorphSwap>
                          </motion.div>
                        </motion.section>
                      </motion.div>
                    </motion.section>
                  )}

                  {section === "account" && (
                    <motion.section layout="position" className="settings-section" id="account" aria-labelledby="account-heading">
                      <h2 id="account-heading" className="sr-only">Account</h2>
                      <motion.div layout="position" className="settings-detail-stack">
                        <MorphSwap activeKey={github?.user ? "user" : github?.configured ? "configured" : "device"} className="settings-detail-stack" collapseGap={shadeTokens.Space["2XL"]}>
                        {github?.user ? (
                          <>
                            <motion.div layout="position" className="account-profile">
                              <motion.span layout="position" className="account-profile-avatar" aria-hidden="true">
                                  {avatarUrl && !avatarFailed ? <img src={avatarUrl} alt="" width={44} height={44} referrerPolicy="no-referrer" onError={() => setAvatarTry((t) => t + 1)} /> : <span className={`avatar-initials avatar-initials-lg${avatarInitials === "✦" ? " avatar-initials-mark" : ""}`}>{avatarInitials}</span>}
                                </motion.span>
                              <motion.div layout="position" className="account-profile-meta">
                                <motion.strong layout="position" className="account-profile-name">{github.user.name || github.user.login}</motion.strong>
                                <motion.span layout="position" className="account-profile-handle">{github.user.login.includes("@") ? github.user.login : `@${github.user.login}`}</motion.span>
                              </motion.div>
                              <motion.span layout="position" className="pill account-status-pill">Signed in</motion.span>
                            </motion.div>
                            <MorphSwap activeKey={github.owner ? "ready" : github.hosted ? "hosted" : "setup"}>
                            {github.hosted ? (
                              <motion.section layout="position" className="settings-card" aria-label="Your hosted Starfall">
                                <motion.div layout="position" className="settings-card-head">
                                  <motion.h3 layout="position" className="settings-card-title">Your hosted Starfall</motion.h3>
                                  <motion.span layout="position" className="settings-status-pill is-connected" role="status">Ready</motion.span>
                                </motion.div>
                                <motion.p layout="position" className="settings-card-helper">
                                  Hosting, storage and sign-in only — no AI credits included. Add your own free Gemini key for AI; connectors and 24/7 jobs need your own Cloudflare.
                                </motion.p>
                              </motion.section>
                            ) : github.owner ? (
                              <motion.section layout="position" className="settings-card" aria-label="Your Starfall cloud">
                                <motion.div layout="position" className="settings-card-head">
                                  <motion.h3 layout="position" className="settings-card-title">Your Starfall cloud</motion.h3>
                                  <motion.span layout="position" className="settings-status-pill is-connected" role="status">Ready</motion.span>
                                </motion.div>
                                <motion.p layout="position" className="settings-card-helper">
                                  Computer, memory and 24/7 jobs are on.
                                </motion.p>
                              </motion.section>
                            ) : cloudSetupCard}
                            </MorphSwap>
                          </>
                        ) : github?.configured ? (
                          <>
                            {cloudSetupCard}
                          </>
                        ) : (
                          <motion.section layout="position" className="settings-card">
                            <motion.h3 layout="position" className="settings-card-title">This device</motion.h3>
                            <motion.p layout="position" className="settings-card-helper">
                              Sign-in is off here. Everything stays on this device.
                            </motion.p>
                          </motion.section>
                        )}
                        </MorphSwap>

                        <MorphPresence open={syncMsg.startsWith("Your code:")} collapseGap={shadeTokens.Space["2XL"]}>
                          <p className="hint" role="status">{syncMsg}</p>
                        </MorphPresence>

                        <motion.div layout="position" className="settings-group">
                          <motion.h3 layout="position" className="settings-group-heading">Preferences</motion.h3>
                          <HoverPillRows className="settings-row-list" role="group" aria-label="Preferences" pillRadius={`${shadeTokens.Radius.L}px`}>
                            <SwitchRow
                              label="Sound"
                              description="Tones for talk and actions."
                              checked={soundsOn}
                              onToggle={() => { const next = !soundsOn; setSoundsOn(next); setSoundsEnabled(next); }}
                            />
                            {/* No hover StateLayer on tabs (Shifat 2026-12-30). */}
                            <motion.div layout="position" className="settings-theme-row" role="group" aria-label="Theme">
                              <motion.span layout="position" className="settings-row-text">
                                <motion.span layout="position" className="settings-row-label">Theme</motion.span>
                                <span className="settings-row-helper">System, light, or dark.</span>
                              </motion.span>
                              <motion.span layout="position" className="settings-theme-segmented">
                                <SegmentedTab ariaLabel="Theme" layoutId="theme" activeTab={themeMode}
                                  tabs={[{ id: "system", title: "System" }, { id: "light", title: "Light" }, { id: "dark", title: "Dark" }]}
                                  onTabClick={(id) => setThemeMode(id as ShadeThemeMode)} />
                              </motion.span>
                            </motion.div>
                          </HoverPillRows>
                        </motion.div>
                        {/* Account actions last (visual audit 2026-12-31):
                            everyday Preferences first, Sign out and the
                            destructive Delete after them — never two
                            full-width pills, one red, between the cloud
                            status and Sound/Theme. */}
                        {github?.user ? (
                        <motion.div layout="position" className="account-actions">
                          <MorphPresence open={Boolean(github.entryUrl)}>
                          {github.entryUrl ? (
                            <Button type="button" variant="secondary" size="M"
                             
                              fullWidth
                              onClick={() => window.location.assign(`${github.entryUrl}/api/auth/cloudflare?next=provision`)}>
                              <span>Update Starfall</span>
                            </Button>
                          ) : null}
                          </MorphPresence>
                            <Button
                              type="button"
                              variant="secondary"
                              size="M"
                              label="Sign out"
                              icon={<SignOut weight="regular" aria-hidden="true" />}
                             
                             
                              fullWidth
                              onClick={() => void fetchWithTimeout("/api/auth/logout", { method: "POST" }, 10_000).then((res) => { if (!res.ok) throw new Error("logout failed"); setCachedGreeting(null); try { localStorage.removeItem(STORAGE_KEYS.greetingName); } catch { /* private mode */ } setGithub({ configured: true, user: null }); window.location.hash=""; window.location.reload(); }).catch(() => log("Could not sign out. Check your connection and try again.", "account"))}
                            >
                            </Button>
                          <MorphSwap activeKey={confirmDeleteAccount ? "confirm" : "action"}>
                          {!confirmDeleteAccount ? (
                            <Button 
                              type="button"
                              variant="destructive"
                              size="M"
                              label="Delete account data"
                              icon={<Trash weight="regular" aria-hidden="true" />}
                             
                             
                              fullWidth
                              onClick={() => setConfirmDeleteAccount(true)}
                            >
                            </Button>
                          ) : (
                            <motion.div layout="position" className="account-confirm-row">
                              <motion.span layout="position" className="settings-row-label">Delete cloud data?</motion.span>
                              {/* No fullWidth in a row pair: Button fullWidth is
                                  width:100% + flex:none, so two of them push the
                                  second off-screen (2026-12-30 audit: destructive
                                  action at left 344/right 656 on 360px).
                                  Auto width = same confirm pattern as Forget all. */}
                              {/* Safe choice is the one primary (visual audit
                                  2026-12-31): plain tertiary Keep beside filled
                                  destructive Yes made the irreversible tap the
                                  most salient target. Same in Forget-all. */}
                              <motion.div layout="position" className="account-actions-pair">
                                <Button
                                  type="button"
                                  variant="primary"
                                  size="M"
                                  onClick={() => setConfirmDeleteAccount(false)}
                                >
                                  Keep
                                </Button>
                              <Button
                                  type="button"
                                  variant="destructive"
                                  size="M"
                                  onClick={() => {
                                    void deleteAccountHonest()
                                      .then((msg) => {
                                        setConfirmDeleteAccount(false);
                                        setSyncMsg(msg);
                                      })
                                      .catch(() => setSyncMsg("Starfall could not confirm deleting your cloud data just now. Try again in a moment."));
                                  }}
                                >
                                  Yes, delete
                                </Button>
                              </motion.div>
                            </motion.div>
                          )}
                          </MorphSwap>
                        </motion.div>
                        ) : null}
                      </motion.div>
                    </motion.section>
                  )}


                  {section === "install" && (
                    <motion.section layout="position" className="settings-section" id="install" aria-labelledby="install-heading">
                      <h2 id="install-heading" className="sr-only">Install</h2>
                      <motion.div layout="position" className="settings-detail-stack">
                        <motion.section layout="position" className="settings-card">
                          <motion.h3 layout="position" className="settings-card-title">
                            {installed ? "Installed" : "Add to home screen"}
                          </motion.h3>
                          <motion.p layout="position" className="settings-card-helper">
                            {!installed && installEvent
                              ? "Add Starfall to your home screen for quick access."
                              : !installed && isIos()
                                ? "On iPhone or iPad: tap Share, then Add to Home Screen."
                                : installed
                                  ? "Starfall is already installed on this device."
                                  : "Open your browser menu and choose Install app or Add to Home Screen."}
                          </motion.p>
                          {/* One back per page (visual audit
                              2026-12-31): this card used to add its own
                              "Back" under the instruction, but it went
                              to main while the header arrow goes to the
                              Settings list — two identical arrows, two
                              destinations, and only on non-iOS browsers
                              without an install prompt. The header back
                              is the one way out, like every other
                              settings page; the card keeps only the
                              Install action when the browser offers it. */}
                          <MorphSwap activeKey={!installed && installEvent ? "install" : "none"} collapseGap={shadeTokens.Space.S}>
                          {!installed && installEvent ? (
                            <motion.div layout="position" className="settings-card-actions">
                              <Button
                                type="button"
                                variant="primary"
                                size="M"
                                onClick={() => {
                                  void installEvent.prompt();
                                  void installEvent.userChoice.then(() => setInstallEvent(null));
                                }}
                              >
                                <DownloadSimple size={16} weight="regular" aria-hidden="true" />
                                <span>Install</span>
                              </Button>
                            </motion.div>
                          ) : null}
                          </MorphSwap>
                        </motion.section>
                      </motion.div>
                    </motion.section>
                  )}
                </motion.div>
              );
            }}
          />
          </HoverLayerGroup>
          </Suspense>
          </InstantText>
          </div>
          )}
          </PageSwap>
        </main>
      </div>
      <ToastStack
        toasts={toasts}
        aboveComposer={!isSettings}
        reducedMotion={reducedMotion}
        onDismiss={dismissToast}
        onPause={pauseToast}
        onResume={resumeToast}
      />
    </div>
    </LayoutGroup>
    </MotionConfig>
  );
}
