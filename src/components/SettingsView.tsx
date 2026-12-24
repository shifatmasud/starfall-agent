import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeft } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { Brain } from "@phosphor-icons/react/dist/csr/Brain";
import { CaretDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { Clock } from "@phosphor-icons/react/dist/csr/Clock";
import { DownloadSimple } from "@phosphor-icons/react/dist/csr/DownloadSimple";
import { GearSix } from "@phosphor-icons/react/dist/csr/GearSix";
import { Key } from "@phosphor-icons/react/dist/csr/Key";
import { Link as LinkIcon } from "@phosphor-icons/react/dist/csr/Link";
import { Plug } from "@phosphor-icons/react/dist/csr/Plug";
import { UserCircle } from "@phosphor-icons/react/dist/csr/UserCircle";
import { Button } from "./core/Button";
import { RowButton } from "./primitives";
import { gentleSpring } from "../motion";
import { McpIcon } from "./McpIcon";
import { HoverLayerGroup, HoverPillRows } from "./core/HoverPillRows";
import { shadeTokens } from "../theme";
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


import { UPSY_CONNECT_PATH, UPSY_DISCONNECT_PATH, UPSY_STATUS_PATH, upsyState } from "../connectors";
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
    connectors: string;
    memory: string;
    schedules: string;
    key: string;
    account: string;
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
    void fetch(UPSY_STATUS_PATH, { credentials: "same-origin" })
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
      const res = await fetch(UPSY_DISCONNECT_PATH,
        { method: "POST", credentials: "same-origin" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setUpsyStatus("not_connected");
      notifyUpsy("Disconnected from Upsy.", "neutral");
      onUpsyConnectionChange?.(false);
    } catch {
      setUpsyStatus("error");
      notifyUpsy("Could not disconnect Upsy. Try again in a moment.", "error",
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
    <div className="settings-page settings-list-first" aria-labelledby="settings-title">
      <div className="settings-header">
        <Button transition={gentleSpring} 
          type="button"
          variant="tertiary"
          size="M"
          customRadius="full"
          className="settings-back"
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
          {detail === null && (
            <GearSix className="settings-title-icon" size={22} weight="bold" aria-hidden="true" />
          )}
          <span>{detail === null ? "Settings" : DETAIL_TITLES[detail]}</span>
        </h2>
      </div>

      {detail === null ? (
        <HoverLayerGroup className="settings-groups settings-scroll">
          <motion.section layout="position" className="settings-group" aria-labelledby="sg-connections">
            <h3 id="sg-connections" className="settings-group-heading">{SETTINGS_GROUPS[0].label}</h3>
            <HoverPillRows as="ul" scrubBlocksScroll className="settings-row-list">
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.connectors = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("connectors")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><Plug size={20} weight="bold" aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">Connectors</span>
                      <span className="settings-row-helper">Upsy, pods and links Starfall can use.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.connectors}</span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </span>
                </RowButton>
              </motion.li>
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.mcp = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("mcp")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><McpIcon size={20} aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">MCP</span>
                      <span className="settings-row-helper">Let other agents use Starfall.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">Guide</span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </span>
                </RowButton>
              </motion.li>
            </HoverPillRows>
          </motion.section>

          <motion.section layout="position" className="settings-group" aria-labelledby="sg-remember">
            <h3 id="sg-remember" className="settings-group-heading">{SETTINGS_GROUPS[1].label}</h3>
            <HoverPillRows as="ul" scrubBlocksScroll className="settings-row-list">
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.memory = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("memory")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><Brain size={20} weight="bold" aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">Memory</span>
                      <span className="settings-row-helper">Facts Starfall remembers.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.memory}</span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </span>
                </RowButton>
              </motion.li>
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.schedules = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("schedules")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><Clock size={20} weight="bold" aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">Schedules</span>
                      <span className="settings-row-helper">Tasks Starfall runs later.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.schedules}</span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </span>
                </RowButton>
              </motion.li>
            </HoverPillRows>
          </motion.section>

          <motion.section layout="position" className="settings-group" aria-labelledby="sg-setup">
            <h3 id="sg-setup" className="settings-group-heading">{SETTINGS_GROUPS[2].label}</h3>
            <HoverPillRows as="ul" scrubBlocksScroll className="settings-row-list">
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.key = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("key")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><Key size={20} weight="bold" aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">AI key</span>
                      <span className="settings-row-helper">Gemini voice key.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.key}</span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </span>
                </RowButton>
              </motion.li>
              <motion.li layout="position" className="settings-row-item">
                <RowButton
                  ref={(el) => { rowRefs.current.account = el; }}
                  type="button"
                  data-hover-row className="settings-row-btn"
                  onClick={() => openDetail("account")}
                >
                  <span className="settings-row-lead">
                    <span className="settings-row-icon"><UserCircle size={20} weight="bold" aria-hidden="true" /></span>
                    <span className="settings-row-text">
                      <span className="settings-row-label">Account</span>
                      <span className="settings-row-helper">Profile, theme, sound, backup.</span>
                    </span>
                  </span>
                  <span className="settings-row-trail">
                    <span className="settings-row-meta">{summaries.account}</span>
                    <CaretRight size={16} weight="bold" aria-hidden="true" />
                  </span>
                </RowButton>
              </motion.li>
              {summaries.showInstall && (
                <motion.li layout="position" className="settings-row-item">
                  <RowButton
                    ref={(el) => { rowRefs.current.install = el; }}
                    type="button"
                    data-hover-row className="settings-row-btn"
                    onClick={() => openDetail("install")}
                  >
                    <span className="settings-row-lead">
                      <span className="settings-row-icon"><DownloadSimple size={20} weight="bold" aria-hidden="true" /></span>
                      <span className="settings-row-text">
                        <span className="settings-row-label">Install app</span>
                        <span className="settings-row-helper">Add Starfall to your home screen.</span>
                      </span>
                    </span>
                    <span className="settings-row-trail">
                      <CaretRight size={16} weight="bold" aria-hidden="true" />
                    </span>
                  </RowButton>
                </motion.li>
              )}
            </HoverPillRows>
          </motion.section>
        </HoverLayerGroup>
      ) : detail === "upsy" ? (
        <motion.div key={detail} layout="position" className="settings-detail-stack settings-scroll" ref={disclosureScopeRef}>
          {/* ONE Upsy connector, server-side only: one state, one pill,
              one Connect. No client token, no second step. */}
          <motion.section layout="position" className="settings-card">
            {(() => {
              const state = upsyState(upsyStatus === "connected");
              const busy = upsyStatus === "connecting" || upsyStatus === "disconnecting";
              const pill = busy || upsyStatus === "error" ? upsySummary : state.pill;
              return (
                <>
                  <div className="settings-card-head">
                    <h3 className="settings-card-title">Your apps and memory</h3>
                    <span
                      className={`settings-status-pill ${state.pill === "Connected" ? "is-connected" : `is-${upsyStatus}`}`}
                      role="status"
                      aria-live="polite"
                    >
                      {pill}
                    </span>
                  </div>
                  <p className="settings-card-helper">
                    {state.action === "none"
                      ? "Runs in the cloud, even when your machine is off."
                      : "Connect once. Runs in the cloud, even when your machine is off."}
                  </p>
                  {state.action === "connect" && (
                    <Button transition={gentleSpring}
                      type="button"
                      variant="primary"
                      size="M"
                      customRadius={shadeTokens.Radius.L}
                      style={{ width: "100%" }}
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
                  )}
                  {upsyStatus === "connected" && (
                    <div className="settings-card-actions">
                      <Button transition={gentleSpring}
                        type="button"
                        variant="secondary"
                        size="M"
                        customRadius={shadeTokens.Radius.L}
                        onClick={() => void handleTestConnection()}
                      >
                        Test connection
                      </Button>
                      <Button transition={gentleSpring}
                        type="button"
                        variant="destructive"
                        size="M"
                        customRadius={shadeTokens.Radius.L}
                        onClick={() => void handleDisconnectUpsy()}
                      >
                        Disconnect
                      </Button>
                    </div>
                  )}
                </>
              );
            })()}
          </motion.section>
        </motion.div>
      ) : (
        <motion.div key={detail} layout="position" className="settings-detail-stack settings-scroll">{renderSectionContent(detail)}</motion.div>
      )}
    </div>
  );
}
