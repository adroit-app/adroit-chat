import {
  breakdownCells,
  breakdownParts,
  type ContextBreakdown,
  type ContextPart,
  type ContextReading,
  partShare,
  tokens,
} from "@adroit-app/chat-core";
import { html, nothing, type TemplateResult } from "lit";
import { icon } from "./icons.ts";

/** What the panel over the composer is drawn from, and what it does. */
export interface ContextPanelView {
  /** What fills the context window, as last read. */
  reading: ContextReading;
  /** Reads it again, after it failed. */
  retry(): void;
  /** Closes the panel, focus back where it was opened from when `refocus`. */
  hide(refocus: boolean): void;
}

/** How many cells the window is drawn as. */
const CELLS = 100;

/** How many colours tell the parts apart; the parts after them share a neutral one. */
const HUES = 8;

/** What fills the context window: a picture of it, then its parts with their tokens. */
export function contextPanel({ reading, retry, hide }: ContextPanelView): TemplateResult {
  const { told, error } = reading;
  return html`<div
    class="context-panel"
    role="dialog"
    aria-label="What fills the context window"
    aria-busy=${reading.reading ? "true" : "false"}
    tabindex="-1"
    @focusout=${(e: FocusEvent) => {
      const next = e.relatedTarget as Node | null;
      if (!next || !(e.currentTarget as HTMLElement).contains(next)) hide(false);
    }}
    @keydown=${(e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      hide(true);
    }}
  >
    ${
      error
        ? html`<div class="unsent context-error" role="alert">
            ${icon("alertCircle", 12)}
            <span class="why">Could not read what fills the context window: ${error.summary}</span>
            <button type="button" title="Try again" aria-label="Try again" @click=${(e: Event) => {
              // The button goes with the error; focus lost with it would close the panel.
              (e.currentTarget as HTMLElement).closest<HTMLElement>(".context-panel")?.focus();
              retry();
            }}>
              ${icon("refresh", 11)}
            </button>
          </div>`
        : nothing
    }
    ${
      told
        ? breakdownTemplate(told)
        : error
          ? nothing
          : html`<div class="context-reading" role="status">Reading the context window…</div>`
    }
  </div>`;
}

function breakdownTemplate(told: ContextBreakdown): TemplateResult {
  const { used, reserved, deferred, free } = breakdownParts(told);
  const look = (part: ContextPart | null) => {
    if (part === null) return "free";
    if (part.kind === "reserved") return "reserved";
    const at = used.indexOf(part);
    return at < HUES ? `hue-${at + 1}` : "other";
  };
  const share = (n: number) => partShare(n, told.size);
  const row = (part: ContextPart) => rowTemplate(part, look(part), share(part.tokens));
  return html`<div class="context-head">
      <span class="context-title">Context window</span>
      ${told.model ? html`<span class="context-model">${told.model}</span>` : nothing}
      <span class="context-total"
        >${tokens(told.used)} of ${tokens(told.size)} tokens · ${share(told.used)}</span
      >
    </div>
    <div class="context-cells" role="img" aria-label="${share(told.used)} of the context window used">
      ${breakdownCells(told, CELLS).map((part) => {
        const name = part?.name ?? "Free";
        const size = part?.tokens ?? free;
        return html`<span
          class="cell ${look(part)}"
          title="${name}: ${tokens(size)} tokens, ${share(size)}"
        ></span>`;
      })}
    </div>
    <div class="context-parts">
      ${used.map(row)}
      ${free > 0 ? rowTemplate({ name: "Free", tokens: free, kind: "free" }, "free", share(free)) : nothing}
      ${reserved.map(row)}
    </div>
    ${
      deferred.length > 0
        ? html`<div class="context-parts deferred">
            <div class="context-group">Outside the window until needed</div>
            ${deferred.map((part) => rowTemplate(part, null, null))}
          </div>`
        : nothing
    }`;
}

/** One part: its colour in the picture, its name and its tokens; what it is made of opens under it. */
function rowTemplate(part: ContextPart, look: string | null, share: string | null): TemplateResult {
  const items = part.items ?? [];
  const line = html`<span class=${look === null ? "swatch none" : `swatch ${look}`}></span
    ><span class="part-name">${part.name}${
      items.length > 0 ? html`<span class="chevron">${icon("chevronRight", 11)}</span>` : nothing
    }</span><span class="part-tokens">${tokens(part.tokens)}</span
    ><span class="part-share">${share ?? nothing}</span>`;
  if (items.length === 0) return html`<div class="context-part">${line}</div>`;
  return html`<details>
    <summary class="context-part">${line}</summary>
    ${items.map(
      (item) => html`<div class="context-item">
        <span class="item-name" title=${item.name}>${item.name}</span>
        ${item.source ? html`<span class="item-source">${item.source}</span>` : nothing}
        <span class="part-tokens">${tokens(item.tokens)}</span>
      </div>`,
    )}
  </details>`;
}
