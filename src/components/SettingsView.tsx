import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { ArrowLeft } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { Brain } from "@phosphor-icons/react/dist/csr/Brain";
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { Clock } from "@phosphor-icons/react/dist/csr/Clock";
import { DownloadSimple } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { GearSix } from "@phosphor-icons/react/dist/csr/GearSix";
import { Key } from "@phosphor-icons/react/dist/csr/Key";
import { Link as LinkIcon } from "@phosphor-icons/react/dist/csr/Link";
import { Plug } from "@phosphor-icons/react/dist/csr/Plug";
import { UserCircle } from "@phosphor-icons/react/dist/csr/UserCircle";
import { Button } from "./core/Button";
import { PageSwap, MorphSwap, RowButton, useMorphItemProps } from "./primitives";
import { McpIcon } from "./McpIcon";
import { HoverLayerGroup, HoverPillRows } from "./core/HoverPillRows";
import { SETTINGS_GROUPS } from "../route";

export type SettingsDetailId =
  | "upsy"
  | "connectors"
  | "mcp"
  | "memory"
  | "schedules"
  | "key"
  | "account"
  | "install";

type UpsyStatus = "not_connected" | "connecting" | "connected" | "error" | "disconnecting";

/** Root-row status: positive = something is set up and live, so it
 *  takes Content 1 like .settings-status-pill.is-connected on the
 *  detail pages; empty/off stays Content 2 with the helper. */
export interface RowSummary {
  text: string;
  positive?: boolean;
}


import { UPSY_CONNECT_PATH, UPSY_DISCONNECT_PATH, UPSY_STATUS_PATH, upsyState } from "../connectors";
import { fetchWithTimeout } from "../connecting";
import type { ToastNotice, ToastTone } from "../toasts";
export interface SettingsViewProps {
  /** Initial detail section when navigated via deep link; null = list-first. */
  initialDetail: SettingsDetailId | null;
  onCloseSettings: () => void;
  onSelectDetail: (detail: SettingsDetailId | null) => void;
  onUpsyConnectionChange?: (connected: boolean) => void;
  /** Test the server-side Upsy connection (App owns the MCP session). */
  onTestUpsy?: () => Promise<boolean>;
  /** Status outcomes join App's stacked bottom-center popups. */
  onNotify?: (notice: ToastNotice, record?: boolean) => void;
  /** Server already holds the Upsy grant; never flash Not connected. */
  upsyConnected?: boolean;
  /** Live connector status from App; wins over credential-presence guesses. */
  upsyServerStatus?: "not-tested" | "connecting" | "connected" | "unreachable" | "needs-https";
  summaries: {
    connectors: RowSummary;
    mcp: RowSummary;
    memory: RowSummary;
    schedules: RowSummary;
    key: RowSummary;
    account: RowSummary;
    showInstall: boolean;
  };
  renderSectionContent: (
    section: Exclude<SettingsDetailId, "upsy">,
  ) => React.ReactNode;
}

const DETAIL_TITLES: Record<SettingsDetailId, string> = {
  upsy: "Upsy",
  connectors: "Connectors",
  mcp: "MCP",
  memory: "Memory",
  schedules: "Schedules",
  key: "AI key",
  account: "Account",
  install: "Install",
};

const DETAIL_ICONS: Record<SettingsDetailId, React.ReactNode> = {
  upsy: <Plug size={22} weight="bold" aria-hidden="true" />,
  connectors: <Plug size={22} weight="bold" aria-hidden="true" />,
  mcp: <McpIcon size={22} aria-hidden="true" />,
  memory: <Brain size={22} weight="bold" aria-hidden="true" />,
  schedules: <Clock size={22} weight="bold" aria-hidden="true" />,
  key: <Key size={22} weight="bold" aria-hidden="true" />,
  account: <UserCircle size={22} weight="bold" aria-hidden="true" />,
  install: <DownloadSimple size={22} weight="bold" aria-hidden="true" />,
};

/**
 * ChatGPT-style list-first Settings for Starfall:
 * - Grouped, scannable rows first (one primary action per row, >= 48px touch targets).
 * - Tapping a row drills into its detail via Motion animateView (reduced-motion safe).
 * - Dedicated Upsy detail: one server-side Connect (api/upsy.ts), no client token.
 * - Uses Shade-DS Button clone and getBorder1px CSS vars exclusively (zero plain CSS borders).
 */
export function SettingsView({
  initialDetail,
  onCloseSettings,
  onSelectDetail,
  onUpsyConnectionChange,
  onTestUpsy,
  onNotify,
  upsyConnected = false,
  upsyServerStatus,
  summaries,
  renderSectionContent,
}: SettingsViewProps) {
  // Detail is controlled by the route (initialDetail prop). App owns the ONE
  // animateView for every route change; a second animateView here used to
  // interrupt/skip the first, so drill-in transitions rendered instant.
  const detail = initialDetail;
  const morph = useMorphItemProps();
  const lastRowIdRef = useRef<SettingsDetailId | null>(initialDetail);
  const rowRefs = useRef<Partial<Record<SettingsDetailId, HTMLButtonElement | null>>>({});
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const disclosureScopeRef = useRef<HTMLDivElement | null>(null);

  // Upsy connection state — one server-side grant, zero split. The
  // browser only asks the server whether Upsy is connected.
  const [upsyStatus, setUpsyStatus] = useState<UpsyStatus>(upsyConnected ? "connected" : "not_connected");
  const [lastAction, setLastAction] = useState<"connect" | "test" | "disconnect" | null>(null);
  useEffect(() => {
    if (detail !== "upsy") return;
    void fetchWithTimeout(UPSY_STATUS_PATH, { credentials: "same-origin" }, 10_000)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { connected?: boolean } | null) => {
        if (!d) return;
        setUpsyStatus(d.connected ? "connected" : "not_connected");
        onUpsyConnectionChange?.(Boolean(d.connected));
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);
  const notifyUpsy = useCallback((
    text: string,
    tone: ToastTone,
    opts: { record?: boolean; actionLabel?: string; onAction?: () => void } = {},
  ) => {
    onNotify?.(
      { key: "upsy-status", text, tone, actionLabel: opts.actionLabel, onAction: opts.onAction },
      opts.record ?? true,
    );
  }, [onNotify]);

  const openDetail = useCallback(
    (next: SettingsDetailId) => {
      lastRowIdRef.current = next;
      onSelectDetail(next);
    },
    [onSelectDetail],
  );

  const backToList = useCallback(() => {
    onSelectDetail(null);
  }, [onSelectDetail]);

  useEffect(() => {
    if (detail !== null) {
      headingRef.current?.focus({ preventScroll: true });
    } else if (lastRowIdRef.current) {
      rowRefs.current[lastRowIdRef.current]?.focus({ preventScroll: true });
    }
  }, [detail]);

  useEffect(() => {
    if (detail === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        backToList();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detail, backToList]);

  /* ---- Upsy Actions: one Connect (server OAuth), Test, Disconnect ---- */

  const handleConnectUpsy = () => {
    setUpsyStatus("connecting");
    setLastAction("connect");
    notifyUpsy("Opening Upsy sign-in…", "neutral", { record: false });
    // Same server does the whole OAuth; chains Cloudflare sign-in if needed.
    window.location.href = UPSY_CONNECT_PATH;
  };

  const handleTestConnection = useCallback(async () => {
    setUpsyStatus("connecting");
    setLastAction("test");
    notifyUpsy("Testing Upsy connection…", "neutral", { record: false });
    const ok = await onTestUpsy?.().catch(() => false);
    if (ok) {
      setUpsyStatus("connected");
      notifyUpsy("Upsy connection verified.", "success");
    } else {
      setUpsyStatus("error");
      notifyUpsy("Could not reach Upsy. Tap Connect Upsy to sign in again.", "error",
        { actionLabel: "Connect Upsy", onAction: handleConnectUpsy });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifyUpsy, onTestUpsy]);

  const handleDisconnectUpsy = async () => {
    setUpsyStatus("disconnecting");
    setLastAction("disconnect");
    try {
      const res = await fetchWithTimeout(UPSY_DISCONNECT_PATH,
        { method: "POST", credentials: "same-origin" }, 15_000);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setUpsyStatus("not_connected");
      notifyUpsy("Disconnected from Upsy.", "neutral");
      onUpsyConnectionChange?.(false);
    } catch {
      // Still connected server-side: return to the connected card so
      // Disconnect stays reachable after the toast fades. The generic
      // "error" state flipped the card to Connect Upsy only — the one
      // action that contradicts a failed disconnect (audit 2027-01-02).
      setUpsyStatus("connected");
      notifyUpsy("Could not disconnect Upsy. It is still connected; try again in a moment.", "error",
        { actionLabel: "Retry", onAction: () => void handleDisconnectUpsy() });
    }
  };

  const upsySummary =
    upsyServerStatus === "unreachable" || upsyServerStatus === "needs-https"
      ? "Can't reach"
      : upsyServerStatus === "connected" || upsyStatus === "connected"
        ? "Connected"
        : upsyStatus === "connecting"
          ? "Connecting…"
          : upsyStatus === "disconnecting"
            ? "Disconnecting…"
            : upsyStatus === "error"
              ? "Needs attention"
              : "Not connected";


  return (
    <LayoutGroup id="settings">
    <div className="settings-page settings-list-first" aria-labelledby="settings-title">
      <div className="settings-header">
        <Button 
          type="button"
          variant="tertiary"
          size="M"
          inset="start"
          onClick={detail === null ? onCloseSettings : backToList}
          aria-label={detail === null ? "Back to Starfall" : "Back to Settings list"}
        >
          <ArrowLeft size={20} weight="regular" aria-hidden="true" />
        </Button>
        <h2
          id="settings-title"
          ref={headingRef}
          className="settings-title"
          tabIndex={-1}
        >
          {detail === null ? (
            <>
              <GearSix className="settings-title-icon" size={22} weight="bold" aria-hidden="true" />
              <span>Settings</span>
            </>
          ) : (
            <>
              {/* Page instant, no transition (Shifat 2026-12-30
                  22:33): icon and title swap instantly, no slide,
                  no ease/spring, no shared-element page morph. */}
              <span className="settings-title-icon" style={{ display: "inline-flex" }}>
                {DETAIL_ICONS[detail]}
              </span>
              <span>{DETAIL_TITLES[detail]}</span>
            </>
          )}
        </h2>
      </div>

      {/* One settings page at a time (list <-> detail): instant
          jump cut, no page transition morph (Shifat 2026-12-30). */}
      {/* No fill (visual audit 2027-01-02): a flex:1 stage shrank
          under long pages, content overflowed it, and the scroller's
          Space 9XL bottom reserve never entered the scroll area —
          last action flush with the screen edge. Content-sized
          stage (flex:none via .settings-page > :not(.settings-header))
          makes the reserve real; short pages look the same. */}
      <PageSwap activeKey={detail ?? "list"}>
      {detail === null ? (
        <HoverLayerGroup className="settings-groups">
          <motion.section layout="position" className="settings-group" aria-labelledby="sg-connections">
            <motion.h3 layout="position" id="sg-connections" className="settings-group-heading">{SETTINGS_GROUPS[0].label}</motion.h3>
            <HoverPillRows as="ul" scrubBlocksScroll className="settings-row-list">
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.connectors = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("connectors")}
                >
                  <motion.span layout="position" className="settings-row-lead">
                    <motion.span className="settings-row-icon"><Plug size={20} weight="bold" aria-hidden="true" /></motion.span>
                    <motion.span layout="position" className="settings-row-text">
                      <motion.span className="settings-row-label">Connectors</motion.span>
                    </motion.span>
                  </motion.span>
                  <motion.span layout="position" className="settings-row-trail">
                    <motion.span layout="position" className={`settings-row-meta${summaries.connectors.positive ? " is-positive" : ""}`}>{summaries.connectors.text}</motion.span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </motion.span>
                  <span className="settings-row-helper settings-list-helper">Upsy, pods and links.</span>
                </RowButton>
              </motion.li>
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.mcp = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("mcp")}
                >
                  <motion.span layout="position" className="settings-row-lead">
                    <motion.span className="settings-row-icon"><McpIcon size={20} aria-hidden="true" /></motion.span>
                    <motion.span layout="position" className="settings-row-text">
                      <motion.span className="settings-row-label">MCP</motion.span>
                    </motion.span>
                  </motion.span>
                  <motion.span layout="position" className="settings-row-trail">
                    <motion.span layout="position" className={`settings-row-meta${summaries.mcp.positive ? " is-positive" : ""}`}>{summaries.mcp.text}</motion.span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </motion.span>
                  <span className="settings-row-helper settings-list-helper">Let other agents use Starfall.</span>
                </RowButton>
              </motion.li>
            </HoverPillRows>
          </motion.section>

          <motion.section layout="position" className="settings-group" aria-labelledby="sg-remember">
            <motion.h3 layout="position" id="sg-remember" className="settings-group-heading">{SETTINGS_GROUPS[1].label}</motion.h3>
            <HoverPillRows as="ul" scrubBlocksScroll className="settings-row-list">
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.memory = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("memory")}
                >
                  <motion.span layout="position" className="settings-row-lead">
                    <motion.span className="settings-row-icon"><Brain size={20} weight="bold" aria-hidden="true" /></motion.span>
                    <motion.span layout="position" className="settings-row-text">
                      <motion.span className="settings-row-label">Memory</motion.span>
                    </motion.span>
                  </motion.span>
                  <motion.span layout="position" className="settings-row-trail">
                    <motion.span layout="position" className={`settings-row-meta${summaries.memory.positive ? " is-positive" : ""}`}>{summaries.memory.text}</motion.span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </motion.span>
                  <span className="settings-row-helper settings-list-helper">Facts Starfall remembers.</span>
                </RowButton>
              </motion.li>
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.schedules = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("schedules")}
                >
                  <motion.span layout="position" className="settings-row-lead">
                    <motion.span className="settings-row-icon"><Clock size={20} weight="bold" aria-hidden="true" /></motion.span>
                    <motion.span layout="position" className="settings-row-text">
                      <motion.span className="settings-row-label">Schedules</motion.span>
                    </motion.span>
                  </motion.span>
                  <motion.span layout="position" className="settings-row-trail">
                    <motion.span layout="position" className={`settings-row-meta${summaries.schedules.positive ? " is-positive" : ""}`}>{summaries.schedules.text}</motion.span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </motion.span>
                  <span className="settings-row-helper settings-list-helper">Tasks Starfall runs later.</span>
                </RowButton>
              </motion.li>
            </HoverPillRows>
          </motion.section>

          <motion.section layout="position" className="settings-group" aria-labelledby="sg-setup">
            <motion.h3 layout="position" id="sg-setup" className="settings-group-heading">{SETTINGS_GROUPS[2].label}</motion.h3>
            <HoverPillRows as="ul" scrubBlocksScroll className="settings-row-list">
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.key = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("key")}
                >
                  <motion.span layout="position" className="settings-row-lead">
                    <motion.span className="settings-row-icon"><Key size={20} weight="bold" aria-hidden="true" /></motion.span>
                    <motion.span layout="position" className="settings-row-text">
                      <motion.span className="settings-row-label">AI key</motion.span>
                    </motion.span>
                  </motion.span>
                  <motion.span layout="position" className="settings-row-trail">
                    <motion.span layout="position" className={`settings-row-meta${summaries.key.positive ? " is-positive" : ""}`}>{summaries.key.text}</motion.span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </motion.span>
                  <span className="settings-row-helper settings-list-helper">Gemini voice key.</span>
                </RowButton>
              </motion.li>
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.account = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("account")}
                >
                  <motion.span layout="position" className="settings-row-lead">
                    <motion.span className="settings-row-icon"><UserCircle size={20} weight="bold" aria-hidden="true" /></motion.span>
                    <motion.span layout="position" className="settings-row-text">
                      <motion.span className="settings-row-label">Account</motion.span>
                    </motion.span>
                  </motion.span>
                  <motion.span layout="position" className="settings-row-trail">
                    <motion.span layout="position" className={`settings-row-meta${summaries.account.positive ? " is-positive" : ""}`}>{summaries.account.text}</motion.span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </motion.span>
                  <span className="settings-row-helper settings-list-helper">Profile, theme, sound.</span>
                </RowButton>
              </motion.li>
              <AnimatePresence initial={false} mode="popLayout">
              {summaries.showInstall && (
                <motion.li {...morph} className="settings-row-item">
                  <RowButton
                    ref={(el) => { rowRefs.current.install = el; }}
                    type="button"
                    data-hover-row className="settings-row-btn"
                    onClick={() => openDetail("install")}
                  >
                    <motion.span layout="position" className="settings-row-lead">
                      <motion.span className="settings-row-icon"><DownloadSimple size={20} weight="bold" aria-hidden="true" /></motion.span>
                      <motion.span layout="position" className="settings-row-text">
                        <motion.span className="settings-row-label">Install app</motion.span>
                      </motion.span>
                    </motion.span>
                    <motion.span layout="position" className="settings-row-trail">
                      <CaretRight size={16} weight="bold" aria-hidden="true" />
                    </motion.span>
                    <span className="settings-row-helper settings-list-helper">Add Starfall to your home screen.</span>
                  </RowButton>
                </motion.li>
              )}
              </AnimatePresence>
            </HoverPillRows>
          </motion.section>
        </HoverLayerGroup>
      ) : detail === "upsy" ? (
        <div key={detail} className="settings-detail-stack" ref={disclosureScopeRef}>
          {/* ONE Upsy connector, server-side only: one state, one pill,
              one Connect. No client token, no second step. */}
          <motion.section layout="position" className="settings-card">
            {(() => {
              // Disconnecting is still connected until the server says
              // otherwise: keep the connected actions (disabled), never
              // flash a disabled Connect Upsy mid-disconnect.
              const connectedLike = upsyStatus === "connected" || upsyStatus === "disconnecting";
              const state = upsyState(connectedLike);
              const busy = upsyStatus === "connecting" || upsyStatus === "disconnecting";
              // Saved credential but unreachable server (visual audit
              // 2026-12-31): the Connectors list already reads "Can't
              // reach" in error red, but this page's pill fell back to
              // state.pill and read "Connected" — two pages, opposite
              // status, and once the error toast faded nothing here
              // showed the break. The summary wins whenever the server
              // is unreachable, exactly like busy/error already did.
              const unreachable = upsyServerStatus === "unreachable" || upsyServerStatus === "needs-https";
              const pill = busy || upsyStatus === "error" || unreachable ? upsySummary : state.pill;
              const pillClass = pill === "Connected"
                ? "is-connected"
                : unreachable || upsyStatus === "error"
                  ? "is-error"
                  : `is-${upsyStatus}`;
              return (
                <>
                  <motion.div layout="position" className="settings-card-head">
                    <motion.h3 layout="position" className="settings-card-title">Your apps and memory</motion.h3>
                    <span
                      className={`settings-status-pill ${pillClass}`}
                      role="status"
                      aria-live="polite"
                    >
                      {pill}
                    </span>
                  </motion.div>
                  <motion.p layout="position" className="settings-card-helper">
                    {state.action === "none"
                      ? "Runs in the cloud, even when your machine is off."
                      : "Connect once. Runs in the cloud, even when your machine is off."}
                  </motion.p>
                  <MorphSwap activeKey={connectedLike ? "connected" : state.action === "connect" ? "connect" : "none"}>
                  {state.action === "connect" && (
                    /* Same actions wrapper as the connected branch below
                       (visual audit 2027-01-01, proximity lens): as a bare
                       card child, Connect sat at the card's related 8px
                       gap under the helper — the same step as title->helper,
                       so the one primary action read as a third line of the
                       text chunk — while Test/Disconnect in this same card
                       take the group 16px (card gap + actions margin).
                       Helper->action is one boundary in both states. */
                    <motion.div layout="position" className="settings-card-actions">
                      <Button
                        type="button"
                        variant="primary"
                        size="M"
                        fullWidth
                        disabled={busy}
                        onClick={handleConnectUpsy}
                      >
                        <LinkIcon size={16} aria-hidden="true" />
                        <span>
                          {upsyStatus === "connecting" && lastAction === "connect"
                            ? "Starting sign-in…"
                            : "Connect Upsy"}
                        </span>
                      </Button>
                    </motion.div>
                  )}
                  {connectedLike && (
                    <motion.div layout="position" className="settings-card-actions">
                      <Button
                        type="button"
                        variant="secondary"
                        size="M"
                        disabled={busy}
                        onClick={() => void handleTestConnection()}
                      >
                        Test connection
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="M"
                        disabled={busy}
                        data-connector-action="disconnect"
                        onClick={() => void handleDisconnectUpsy()}
                      >
                        {upsyStatus === "disconnecting" ? "Disconnecting…" : "Disconnect"}
                      </Button>
                    </motion.div>
                  )}
                  </MorphSwap>
                </>
              );
            })()}
          </motion.section>
        </div>
      ) : (
        <div key={detail} className="settings-detail-stack">{renderSectionContent(detail)}</div>
      )}
      </PageSwap>
    </div>
    </LayoutGroup>
  );
}
