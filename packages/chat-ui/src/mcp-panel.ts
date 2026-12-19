import {
  isSignInPage,
  type McpAction,
  type McpChange,
  type McpServer,
  type McpServers,
} from "@adroit-app/chat-core";
import { html, nothing, type TemplateResult } from "lit";
import { icon } from "./icons.ts";

/** What the panel over the composer is drawn from, and what it does. */
export interface McpPanelView {
  mcp: McpServers;
  /** Reads the servers again. */
  retry(): void;
  change(server: string, change: McpChange): void;
  /** Opens a sign-in's page in the user's browser. */
  openPage(url: string): void;
  /** Closes the panel, focus back on the input when `refocus`. */
  hide(refocus: boolean): void;
}

const STATUS: Record<McpServer["status"], string> = {
  connected: "Connected",
  connecting: "Connecting…",
  needs_sign_in: "Needs sign-in",
  failed: "Failed",
  disabled: "Off",
  unknown: "Unknown",
};

const ACTION: Record<McpAction, string> = {
  enable: "Turn on",
  disable: "Turn off",
  reconnect: "Reconnect",
  sign_in: "Sign in",
  sign_out: "Sign out",
  finish_sign_in: "Finish",
};

/** The agent's MCP servers, how each stands and what can be done about it. */
export function mcpPanel(view: McpPanelView): TemplateResult {
  const { mcp, retry, hide } = view;
  return html`<div
    class="context-panel mcp-panel"
    role="dialog"
    aria-label="MCP servers"
    aria-busy=${mcp.reading || mcp.changing ? "true" : "false"}
    tabindex="-1"
    @focusout=${(e: FocusEvent) => {
      const panel = e.currentTarget as HTMLElement;
      const next = e.relatedTarget as Node | null;
      // No next: the window lost focus, as to the sign-in's page, or a button went with its action.
      if (next && !panel.contains(next)) hide(false);
    }}
    @keydown=${(e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      hide(true);
    }}
  >
    <div class="context-head">
      <span class="context-title">MCP servers</span>
      <button type="button" class="mcp-close" title="Close" aria-label="Close" @click=${() => hide(true)}>
        ${icon("x", 12)}
      </button>
    </div>
    ${
      mcp.error
        ? html`<div class="unsent context-error" role="alert">
            ${icon("alertCircle", 12)}
            <span class="why">Could not read the MCP servers: ${mcp.error.summary}</span>
            <button type="button" title="Try again" aria-label="Try again" @click=${(e: Event) => {
              (e.currentTarget as HTMLElement).closest<HTMLElement>(".mcp-panel")?.focus();
              retry();
            }}>
              ${icon("refresh", 11)}
            </button>
          </div>`
        : nothing
    }
    ${
      mcp.servers
        ? mcp.servers.length > 0
          ? html`<ul class="mcp-servers">${mcp.servers.map((server) => serverTemplate(server, view))}</ul>`
          : html`<div class="mcp-none">The agent has no MCP servers.</div>`
        : mcp.error
          ? nothing
          : html`<div class="mcp-none" role="status">Reading the MCP servers…</div>`
    }
  </div>`;
}

function serverTemplate(server: McpServer, view: McpPanelView): TemplateResult {
  const { mcp, change } = view;
  const changing = mcp.changing?.server === server.name ? mcp.changing.action : null;
  const failed = mcp.failed?.server === server.name ? mcp.failed.error.summary : null;
  const error = failed ?? server.error;
  const tools = server.tools ?? [];
  const signIn = mcp.signIns.find((s) => s.server === server.name);
  return html`<li class="mcp-server" data-server=${server.name}>
    <div class="mcp-line">
      <span class="mcp-dot ${server.status}"></span>
      <span class="mcp-name" title=${server.name}>${server.name}</span>
      ${server.scope ? html`<span class="item-source">${server.scope}</span>` : nothing}
      <span class="mcp-status">${STATUS[server.status] ?? STATUS.unknown}</span>
    </div>
    ${error ? html`<div class="mcp-error" role=${failed ? "alert" : nothing}>${error}</div>` : nothing}
    ${
      tools.length > 0
        ? html`<details class="mcp-tools">
            <summary>
              ${tools.length === 1 ? "1 tool" : `${tools.length} tools`}<span class="chevron"
                >${icon("chevronRight", 11)}</span
              >
            </summary>
            <div>${tools.join(", ")}</div>
          </details>`
        : nothing
    }
    <div class="mcp-actions">
      ${(server.actions ?? []).map(
        (action) => html`<button
          type="button"
          aria-label="${ACTION[action]}: ${server.name}"
          ?disabled=${mcp.changing !== null}
          @click=${(e: Event) => {
            // A disabled button lets go of focus, and the keys of the panel with it.
            (e.currentTarget as HTMLElement).closest<HTMLElement>(".mcp-panel")?.focus();
            change(server.name, { action });
          }}
        >
          ${changing === action ? `${ACTION[action]}…` : ACTION[action]}
        </button>`,
      )}
    </div>
    ${signIn ? signInTemplate(server.name, signIn.url, view) : nothing}
  </li>`;
}

/** A sign-in under way: its page, and where its last address goes when that page is elsewhere. */
function signInTemplate(server: string, url: string, view: McpPanelView): TemplateResult {
  const { mcp, change, openPage } = view;
  if (!isSignInPage(url)) {
    return html`<div class="mcp-error" role="alert">The server gave no web page to sign in at.</div>`;
  }
  return html`<div class="mcp-sign-in">
    <button type="button" class="mcp-page" @click=${() => openPage(url)}>
      ${icon("externalLink", 12)} Open the sign-in page
    </button>
    <details>
      <summary>The browser could not open the last page?</summary>
      <div class="mcp-finish">
        <input
          type="text"
          autocomplete="off"
          spellcheck="false"
          placeholder="Paste its address"
          aria-label="Address of the last page: ${server}"
          @keydown=${(e: KeyboardEvent) => {
            if (e.key !== "Enter" || e.isComposing) return;
            e.preventDefault();
            finish(e.currentTarget as HTMLInputElement);
          }}
        />
        <button
          type="button"
          ?disabled=${mcp.changing !== null}
          @click=${(e: Event) => {
            const input = (e.currentTarget as HTMLElement).previousElementSibling;
            finish(input as HTMLInputElement);
          }}
        >
          ${ACTION.finish_sign_in}
        </button>
      </div>
    </details>
  </div>`;

  function finish(input: HTMLInputElement) {
    const callbackUrl = input.value.trim();
    if (!callbackUrl || mcp.changing) return;
    input.value = "";
    change(server, { action: "finish_sign_in", callbackUrl });
  }
}
