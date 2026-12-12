import type { SessionSetting, SettingChoice, SettingPick } from "@adroit-app/chat-core";
import { html, nothing, type TemplateResult } from "lit";
import { movedSelection } from "./composer.ts";
import { icon } from "./icons.ts";

/** What the composer's picks are drawn from, and what they do. */
export interface PicksView {
  /** The session's settings: a pick for each the agent offers, the others read only. */
  picks: SessionSetting[];
  /** The connection can change a setting; without it the picks only show their values. */
  changeable: boolean;
  /** The option a change waits on the agent's answer for. */
  changing: string | null;
  /** The option whose list of choices is open. */
  open: string | null;
  /** Opens the list of `configId`'s choices, its value now focused. */
  show(configId: string): void;
  /** Closes the open list, focus back on its pick when `refocus`. */
  hide(refocus: boolean): void;
  /** Changes `configId` to `value`. */
  choose(configId: string, value: string): void;
}

/**
 * The session's settings: each the agent offers a pick that opens its choices
 * in place, each it does not, what the host started it with, its value alone.
 */
export function picksTemplate(view: PicksView): TemplateResult | typeof nothing {
  if (view.picks.length === 0) return nothing;
  return html`<span class="composer-picks"
    >${view.picks.map((p) => (isPick(p) ? pickTemplate(view, p) : fixedTemplate(p)))}</span
  >`;
}

const isPick = (s: SessionSetting): s is SettingPick => s.option !== undefined;

/** A setting the agent offers no choice of: read, not opened. */
function fixedTemplate(setting: SessionSetting): TemplateResult {
  return html`<span
    class=${`composer-pick fixed ${setting.category}`}
    role="note"
    title="${setting.label}: ${setting.value}, as the agent was started; it offers no other"
    aria-label="${setting.label}: ${setting.value}"
    ><span class="pick-value">${setting.value}</span></span
  >`;
}

function pickTemplate(view: PicksView, pick: SettingPick): TemplateResult {
  const { configId } = pick.option;
  const open = view.open === configId;
  const changing = view.changing === configId;
  return html`<span
    class=${`composer-pick ${pick.category}${open ? " open" : ""}${changing ? " changing" : ""}`}
    data-config-id=${configId}
    @focusout=${(e: FocusEvent) => {
      if (!open) return;
      const next = e.relatedTarget as Node | null;
      if (!next || !(e.currentTarget as HTMLElement).contains(next)) view.hide(false);
    }}
  >
    <button
      type="button"
      title=${pick.label}
      aria-label="${pick.label}: ${pick.value}"
      aria-haspopup="listbox"
      aria-expanded=${open ? "true" : "false"}
      aria-busy=${changing ? "true" : "false"}
      ?disabled=${!view.changeable}
      @click=${() => (open ? view.hide(true) : view.show(configId))}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          view.show(configId);
        } else if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          view.hide(true);
        }
      }}
    >
      <span class="pick-value">${pick.value}</span>${view.changeable ? icon("chevronDown", 11) : nothing}
    </button>
    ${open ? menuTemplate(view, pick) : nothing}
  </span>`;
}

function menuTemplate(view: PicksView, pick: SettingPick): TemplateResult {
  const { configId, current, choices } = pick.option;
  const groups = new Map<string | null, SettingChoice[]>();
  for (const choice of choices) {
    groups.set(choice.group, [...(groups.get(choice.group) ?? []), choice]);
  }
  const choose = (value: string) => {
    if (value !== current) view.choose(configId, value);
    view.hide(true);
  };
  const item = (c: SettingChoice) => {
    const chosen = c.value === current;
    return html`<div
      class="pick-choice"
      role="option"
      tabindex="-1"
      aria-selected=${chosen ? "true" : "false"}
      data-value=${c.value}
      title=${c.description ?? nothing}
      @click=${() => choose(c.value)}
    >
      <span class="pick-name">${c.name}</span>${chosen ? icon("check", 12) : nothing}
    </div>`;
  };
  return html`<div
    class="pick-menu"
    role="listbox"
    aria-label=${pick.label}
    @keydown=${(e: KeyboardEvent) => {
      const items = [
        ...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[role=option]"),
      ];
      const at = items.indexOf(e.target as HTMLElement);
      const moved = movedSelection(at, items.length, e);
      if (moved !== null) {
        e.preventDefault();
        items[moved]?.focus();
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const value = items[at]?.dataset.value;
        if (value !== undefined) choose(value);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        view.hide(true);
      } else if (e.key === "Tab") {
        view.hide(false);
      }
    }}
  >
    ${[...groups].map(([group, list]) =>
      group === null
        ? list.map(item)
        : html`<div class="pick-group" role="group" aria-label=${group}>
            <div class="pick-group-name" aria-hidden="true">${group}</div>
            ${list.map(item)}
          </div>`,
    )}
  </div>`;
}
