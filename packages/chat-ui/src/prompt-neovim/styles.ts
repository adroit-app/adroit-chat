import { css } from "lit";

/**
 * Neovim's screen in the Chat's composer card: its lines in the Chat's own
 * look, the cursor by mode, the menu and the command line it tells, and a
 * text area over the cursor that takes the keys and what an input method
 * composes there.
 */
export const neovimStyles = css`
  .neovim {
    --neovim-line: 1.5em;
    --neovim-rows: 12;
    position: relative;
    margin-top: calc(4 * var(--px, 1px));
    padding: calc(8 * var(--px, 1px)) calc(8 * var(--px, 1px)) calc(4 * var(--px, 1px))
      calc(14 * var(--px, 1px));
    color: var(--text);
    font-family: var(--mono, monospace);
    font-size: calc(13 * var(--px, 1px));
    line-height: var(--neovim-line);
    cursor: text;
    outline: none;
  }
  .neovim-lines {
    max-height: calc(var(--neovim-rows) * var(--neovim-line));
    overflow: hidden;
  }
  .neovim-line {
    min-height: var(--neovim-line);
    white-space: pre;
    overflow: hidden;
  }
  .neovim-line > span,
  .neovim-composing > span {
    display: inline-block;
    width: calc(var(--cells, 1) * var(--neovim-cell, 1ch));
    overflow: hidden;
    vertical-align: top;
  }
  /* A wide character comes from a fallback font whose glyph is an em wide,
     narrower than two cells; drawn larger, it fills them, as terminals size
     their fallback fonts. */
  .neovim-line > .neovim-wide,
  .neovim-composing > .neovim-wide {
    font-size: min(calc(2 * var(--neovim-cell, 1ch)), 1lh);
    text-align: center;
  }
  .neovim-cursor {
    display: inline-block;
    background: var(--text);
    color: var(--raised);
  }
  .neovim[data-mode="insert"] .neovim-cursor,
  .neovim[data-mode="replace"] .neovim-cursor {
    background: none;
    color: inherit;
    box-shadow: inset 2px 0 0 var(--text);
  }
  .neovim:not([data-focused]) .neovim-cursor {
    background: none;
    color: inherit;
    box-shadow: none;
  }
  .neovim-placeholder {
    position: absolute;
    top: calc(8 * var(--px, 1px));
    left: calc(14 * var(--px, 1px) + 1ch);
    right: calc(8 * var(--px, 1px));
    color: var(--text-4);
    pointer-events: none;
    white-space: pre;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .neovim-placeholder[hidden],
  .neovim-composing[hidden],
  .neovim-below[hidden],
  .neovim-popup[hidden] {
    display: none;
  }
  .neovim-below {
    border-top: 1px solid var(--line);
    margin-top: calc(4 * var(--px, 1px));
    padding-top: calc(4 * var(--px, 1px));
    color: var(--text-2);
    white-space: pre-wrap;
  }
  .neovim-popup {
    position: absolute;
    z-index: 2;
    margin: 0;
    padding: calc(4 * var(--px, 1px)) 0;
    list-style: none;
    min-width: 12em;
    max-height: calc(8 * var(--neovim-line));
    overflow: auto;
    border: 1px solid var(--line-strong);
    border-radius: calc(6 * var(--px, 1px));
    background: var(--panel);
    box-shadow: 0 calc(4 * var(--px, 1px)) calc(12 * var(--px, 1px)) var(--shadow);
  }
  .neovim-choice {
    display: flex;
    gap: 1em;
    padding: 0 calc(10 * var(--px, 1px));
    white-space: pre;
  }
  .neovim-choice.selected {
    background: var(--select);
  }
  .neovim-choice .kind,
  .neovim-choice .menu {
    color: var(--text-2);
  }
  /* What an input method composes, drawn on the cells Neovim will give it
     over the cursor; the field it is composed in stays unseen, since a text
     area draws its text in the font's own widths. */
  .neovim-composing {
    position: absolute;
    z-index: 1;
    min-height: var(--neovim-line);
    white-space: pre;
    background: var(--raised);
    pointer-events: none;
  }
  .neovim-composing > span {
    text-decoration: underline;
  }
  .neovim-input {
    appearance: none;
    position: absolute;
    width: 1px;
    height: var(--neovim-line);
    padding: 0;
    border: 0;
    margin: 0;
    resize: none;
    overflow: hidden;
    background: transparent;
    color: var(--text);
    font: inherit;
    caret-color: transparent;
    outline: none;
    opacity: 0;
  }
  .neovim-input.composing {
    width: auto;
    min-width: 1px;
  }
  .neovim-probe {
    position: absolute;
    visibility: hidden;
    white-space: pre;
  }
  .neovim[data-editable="disabled"] {
    opacity: 0.6;
    cursor: default;
  }
`;
