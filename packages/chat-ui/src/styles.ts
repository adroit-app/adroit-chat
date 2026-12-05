import { css } from "lit";

/**
 * The Chat's colours, drawn from Adroit Desktop's: Nightfox when dark,
 * Catppuccin Latte when light. The light theme's quiet text and lines sit
 * further from the ground than the desktop draws them, to stay readable.
 */
const dark = css`
  color-scheme: dark;
  --ground: #131a24;
  --panel: #192330;
  --raised: #242d3a;
  --select: #2f3843;
  --line: #29323e;
  --line-strong: #38404b;
  --focus-line: #3d4550;
  --focus-border: #4f5660;
  --text: #cdcecf;
  --text-2: #9b9ea2;
  --text-3: #858a8f;
  --text-4: #6a7078;
  /* Thinking: near the quietest text, 3.7:1 on the ground. */
  --thinking: #6e747c;
  --wait: #dbc074;
  --run: #719cd6;
  --done: #81b29a;
  --fail: #c94f6d;
  --coord: #9d79d6;
  --shell: #b364a2;
  --wait-tint: rgba(219, 192, 116, 0.16);
  --wait-tint-soft: rgba(219, 192, 116, 0.09);
  --run-tint: rgba(113, 156, 214, 0.16);
  --run-tint-soft: rgba(113, 156, 214, 0.08);
  --fail-tint: rgba(201, 79, 109, 0.14);
  --shadow: rgba(0, 0, 0, 0.45);
  --tint-run: #29394e;
  --tint-done: #2c3d43;
  --tint-fail: #392b3b;
  --tint-wait: #3c3f3c;
  --tint-coord: #31324e;
`;

const light = css`
  color-scheme: light;
  --ground: #f6f7fb;
  --panel: #eff1f5;
  --raised: #e5e7ed;
  --select: #dbdee4;
  --line: #dbdee4;
  --line-strong: #ced1d9;
  --focus-line: #c5c7d1;
  --focus-border: #b4b7c3;
  --text: #4c4f69;
  --text-2: #707388;
  --text-3: #838699;
  --text-4: #9ea0af;
  /* Thinking: near the quietest text, 2.9:1 on the ground. */
  --thinking: #8f92a4;
  --wait: #df8e1d;
  --run: #1e66f5;
  --done: #40a02b;
  --fail: #d20f39;
  --coord: #ea76cb;
  --shell: #de4382;
  --wait-tint: rgba(223, 142, 29, 0.16);
  --wait-tint-soft: rgba(223, 142, 29, 0.08);
  --run-tint: rgba(30, 102, 245, 0.14);
  --run-tint-soft: rgba(30, 102, 245, 0.06);
  --fail-tint: rgba(210, 15, 57, 0.1);
  --shadow: rgba(0, 0, 0, 0.08);
  --tint-run: #c9d8f5;
  --tint-done: #d0e2d1;
  --tint-fail: #eac8d3;
  --tint-wait: #ecdfce;
  --tint-coord: #eedbed;
`;

export const tokens = css`
  :host {
    ${dark}
  }
  :host([theme="light"]) {
    ${light}
  }
  @media (prefers-color-scheme: light) {
    :host(:not([theme])) {
      ${light}
    }
  }
  :host {
    --mono: "SF Mono", Menlo, ui-monospace, "Hiragino Kaku Gothic ProN", monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", "Segoe UI",
      sans-serif;
  }
`;

/** Arto's document colours, taken from the Chat's as the desktop takes them from its theme. */
export const documentTokens = css`
  .chat .markdown-viewer[data-theme] {
    --bgColor-default: transparent;
    --bgColor-muted: var(--raised);
    --bgColor-neutral-muted: var(--select);
    --bgColor-inset: var(--ground);
    --fgColor-default: var(--text);
    --fgColor-muted: var(--text-2);
    --fgColor-accent: var(--run);
    --fgColor-success: var(--done);
    --fgColor-attention: var(--wait);
    --fgColor-danger: var(--fail);
    --fgColor-done: var(--coord);
    --borderColor-default: var(--line-strong);
    --borderColor-muted: var(--line);
    --borderColor-accent-emphasis: var(--run);
    --borderColor-success-emphasis: var(--done);
    --borderColor-attention-emphasis: var(--wait);
    --borderColor-danger-emphasis: var(--fail);
    --borderColor-done-emphasis: var(--coord);
    --bgColor-accent-muted: var(--tint-run);
    --bgColor-success-muted: var(--tint-done);
    --bgColor-attention-muted: var(--tint-wait);
    --bgColor-danger-muted: var(--tint-fail);
    --bgColor-done-muted: var(--tint-coord);
    --prettylights-syntax-comment: var(--text-3);
    --prettylights-syntax-keyword: var(--coord);
    --prettylights-syntax-entity: var(--run);
    --prettylights-syntax-entityTag: var(--done);
    --prettylights-syntax-constant: var(--shell);
    --prettylights-syntax-string: var(--done);
    --prettylights-syntax-stringRegexp: var(--shell);
    --prettylights-syntax-variable: var(--wait);
    --prettylights-syntax-storageModifierImport: var(--text);
    --prettylights-syntax-markup-heading: var(--run);
    --prettylights-syntax-markup-list: var(--wait);
    --prettylights-syntax-markup-bold: var(--text);
    --prettylights-syntax-markup-italic: var(--text);
    --prettylights-syntax-markup-inserted-text: var(--done);
    --prettylights-syntax-markup-inserted-bg: var(--tint-done);
    --prettylights-syntax-markup-deleted-text: var(--fail);
    --prettylights-syntax-markup-deleted-bg: var(--tint-fail);
    --prettylights-syntax-markup-changed-text: var(--wait);
    --prettylights-syntax-markup-changed-bg: var(--tint-wait);
    --pele-surface: var(--panel);
    --pele-border: var(--text-3);
    --pele-accent: var(--run);
  }
  /* Thinking: every colour its document draws text in is the thinking colour. */
  .chat .thinking .markdown-viewer[data-theme] {
    --fgColor-default: var(--thinking);
    --fgColor-muted: var(--thinking);
    --fgColor-accent: var(--thinking);
  }
  .chat .thinking .markdown-viewer .markdown-body,
  .chat .thinking .markdown-viewer .markdown-body * {
    color: var(--thinking);
  }
  .chat .markdown-viewer {
    padding: 0;
    margin: 0;
    min-height: 0;
    background: transparent;
  }
  .chat .markdown-viewer .markdown-body {
    font-family: var(--sans);
    font-size: 13.5px;
    line-height: 1.6;
    max-width: none;
    padding: 0;
    margin: 0;
    background: transparent;
    color: var(--text);
  }
  .chat .markdown-body > :first-child {
    margin-top: 0 !important;
  }
  .chat .markdown-body > :last-child {
    margin-bottom: 0 !important;
  }
  /* A reply's code wraps its long lines rather than scrolling them, indentation kept. */
  .chat .message .markdown-body pre,
  .chat .message .markdown-body pre code {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .chat .markdown-body pre {
    font-size: 12px;
    background: var(--panel);
    border: 1px solid var(--line);
  }
  .chat .markdown-body code,
  .chat .markdown-body pre {
    font-family: var(--mono);
  }
  .chat .markdown-body table {
    border-collapse: collapse;
    border-spacing: 0;
  }
  .chat .markdown-body .image-left-out {
    color: var(--text-3);
    font-style: italic;
  }
  .chat .markdown-body .image-left-out::before {
    content: "[image: ";
  }
  .chat .markdown-body .image-left-out::after {
    content: "]";
  }
`;

export const chatStyles = css`
  :host {
    display: block;
    position: relative;
    height: 100%;
    min-height: 0;
    contain: content;
  }
  * {
    box-sizing: border-box;
    scrollbar-width: thin;
    scrollbar-color: var(--line-strong) transparent;
  }
  /* Thin, quiet scrollbars, brighter under the pointer (WebKit, as WKWebView draws them). */
  ::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }
  ::-webkit-scrollbar-track,
  ::-webkit-scrollbar-corner {
    background: transparent;
  }
  ::-webkit-scrollbar-thumb {
    background: var(--line-strong);
    border-radius: 3px;
  }
  ::-webkit-scrollbar-thumb:hover {
    background: var(--text-4);
  }
  .icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
  }
  .icon svg {
    width: var(--icon, 14px);
    height: var(--icon, 14px);
    stroke-width: 1.75;
  }
  /*
   * A row's chevron is centred on the row as a box of its own: left inline,
   * its icon would sit on the text's baseline, above the middle of a line.
   */
  .chevron {
    display: inline-flex;
    flex: none;
    align-items: center;
    align-self: center;
  }
  button {
    font: inherit;
    color: inherit;
  }
  .chat {
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--ground);
    color: var(--text);
    font-family: var(--sans);
    font-size: 13px;
    line-height: 1.55;
  }
  /* A host's own input takes the composer's place, below the queue and the plan. */
  ::slotted([slot="composer"]) {
    flex: none;
  }
  /* Focused to take the keys, as focusTranscript() does; the view shows no ring. */
  .parts:focus {
    outline: none;
  }

  /* The session's name and how its last turn went. */
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 34px;
    padding: 0 16px;
    border-bottom: 1px solid var(--line);
    font-size: 12px;
    color: var(--text-2);
    user-select: none;
  }
  .head .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text);
    font-weight: 500;
  }
  .head .meta {
    flex: none;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text-3);
    white-space: nowrap;
  }
  .head .ended {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 50%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11.5px;
  }
  .head .ended.failed {
    color: var(--fail);
  }
  .head .ended.cancelled {
    color: var(--wait);
  }
  .head .ended.running {
    color: var(--run);
  }
  .head .ended.blocked {
    color: var(--wait);
  }
  .head .sep {
    width: 1px;
    height: 14px;
    background: var(--line-strong);
  }

  .parts-wrap {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .parts {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 12px 20px 20px;
    user-select: text;
    cursor: auto;
  }
  .parts-inner {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .empty {
    margin: auto;
    padding: 48px 24px;
    text-align: center;
    color: var(--text-3);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    user-select: none;
  }
  .empty .icon {
    color: var(--text-4);
  }
  .empty strong {
    color: var(--text);
    font-size: 15px;
    font-weight: 500;
  }
  .part {
    position: relative;
    padding: 2px 10px;
    border-radius: 4px;
  }
  .who {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-3);
    letter-spacing: 0.02em;
    user-select: none;
  }

  /* Where output came in while the transcript was read further up. */
  .part[data-new-from] {
    margin-top: 26px;
  }
  .part[data-new-from]::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: -9px;
    border-top: 1px solid var(--fail);
  }
  .part[data-new-from]::after {
    content: "New";
    position: absolute;
    right: 0;
    top: -24px;
    color: var(--fail);
    font-size: 10px;
    font-weight: 600;
    line-height: 12px;
    user-select: none;
  }
  .jump-latest {
    position: absolute;
    left: 50%;
    bottom: 12px;
    transform: translate(-50%, 8px);
    opacity: 0;
    pointer-events: none;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 12px 3px 10px;
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    background: var(--raised);
    color: var(--text);
    font-size: 12px;
    box-shadow: 0 2px 8px var(--shadow);
    cursor: pointer;
    transition:
      opacity 0.15s,
      transform 0.15s;
  }
  .jump-latest.on {
    opacity: 1;
    pointer-events: auto;
    transform: translate(-50%, 0);
  }

  /* The user's words: where one exchange ends and the next begins. */
  .message.user {
    margin-top: 18px;
    padding: 8px 12px;
    background: var(--run-tint-soft);
    border: 1px solid var(--line);
    border-left: 3px solid var(--run);
  }
  .message.user .who {
    color: var(--run);
    margin-bottom: 2px;
  }
  .parts-inner > .message.user:first-child,
  .parts-inner > .turn:first-child + .message.user {
    margin-top: 0;
  }
  /*
   * What the user wrote keeps its line breaks: Markdown joins a single
   * newline into the line before, which is not what a prompt means.
   */
  .message.user .markdown-body :is(p, li, td, th) {
    white-space: pre-line;
  }
  .message.from-parent {
    border-left-color: var(--coord);
    background: transparent;
    margin-top: 0;
  }
  .message.from-parent .who {
    color: var(--coord);
  }

  /* The agent's words: what the transcript is read for. */
  .message.agent {
    padding-top: 8px;
    padding-bottom: 8px;
  }
  .message.agent .markdown-viewer .markdown-body {
    font-size: 14px;
    line-height: 1.65;
  }
  .attachments {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 6px;
  }
  .attachments img {
    max-width: 100%;
    max-height: 320px;
    border-radius: 4px;
    border: 1px solid var(--line);
  }
  .attachments .link {
    padding: 0 6px;
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text-2);
  }
  .streaming {
    display: inline-block;
    width: 7px;
    height: 14px;
    margin-left: 2px;
    vertical-align: text-bottom;
    background: var(--run);
    animation: blink 1s steps(2, start) infinite;
  }

  /* Thinking: shown, quieter than what the agent says. */
  .thinking {
    margin: 2px 0;
  }
  .thinking-head {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    border: 0;
    background: transparent;
    font-size: 10.5px;
    color: var(--text-4);
    cursor: pointer;
    user-select: none;
  }
  .thinking-head:hover {
    color: var(--text-3);
  }
  .thinking-head .chevron {
    transition: transform 0.12s;
  }
  .thinking.open .thinking-head .chevron {
    transform: rotate(90deg);
  }
  .thinking .markdown-viewer .markdown-body {
    font-size: 12px;
    font-style: italic;
  }

  /* What runs long, cut to its first lines and faded out. */
  .clamped.cut {
    max-height: 9em;
    overflow: hidden;
    mask-image: linear-gradient(to bottom, #000 60%, transparent);
  }
  .read-more {
    display: inline-block;
    margin-top: 2px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--run);
    font-size: 11.5px;
    cursor: pointer;
    user-select: none;
  }
  .read-more:hover {
    text-decoration: underline;
  }

  /* A tool call: one line saying what it does, opened into a box holding the rest. */
  .tool {
    padding-top: 1px;
    padding-bottom: 1px;
    font-size: 12px;
  }
  /*
   * Every row of the transcript shares one grid: a status column, an icon
   * column, then its text in the UI's font (code only where it is code).
   */
  .row,
  .thinking-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-family: var(--sans);
    font-size: 12px;
    color: var(--text-3);
  }
  /* A row is a part of its own, its text where a tool row's summary puts it. */
  .part.row {
    padding: 1px 10px;
  }
  .thinking-head {
    padding: 1px 4px;
    margin: 0 -4px;
  }
  .tool .status,
  .tool .kind,
  .row .status,
  .row .kind,
  .thinking-head .status,
  .thinking-head .kind {
    flex: none;
    display: inline-flex;
    justify-content: center;
    width: 16px;
  }
  .row .kind,
  .thinking-head .kind {
    color: var(--text-4);
  }
  .row .title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .row.quiet {
    font-family: var(--sans);
    font-size: 12px;
    gap: 6px;
    color: var(--text-4);
  }
  .tool .duration {
    flex: none;
    margin-left: auto;
    min-width: 4.5ch;
    text-align: right;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: var(--text-4);
  }
  .tool > summary {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 1px 4px;
    margin: 0 -4px;
    color: var(--text-3);
    cursor: pointer;
    list-style: none;
    border-radius: 4px;
    user-select: none;
  }
  .tool > summary::-webkit-details-marker {
    display: none;
  }
  .tool > summary:hover {
    background: var(--raised);
  }
  .tool .status {
    color: var(--done);
  }
  .tool.running .status {
    color: var(--run);
  }
  .tool.running .status svg {
    animation: spin 1s linear infinite;
  }
  .tool.failed .status,
  .tool.failed .title {
    color: var(--fail);
  }
  .tool.cancelled .status {
    color: var(--wait);
  }
  .tool .kind,
  .tool .chevron {
    color: var(--text-4);
  }
  .tool .chevron {
    transition: transform 0.12s;
  }
  .tool[open] > summary .chevron {
    transform: rotate(90deg);
  }
  .tool .title {
    flex: none;
    max-width: 60%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-2);
  }
  .tool .title code,
  .ask .title code {
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--coord);
  }
  .tool .told {
    flex: 1;
    min-width: 0;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text-4);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tool .note {
    flex: 1;
    min-width: 0;
    font-size: 12px;
    color: var(--text-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tool-box {
    margin: 4px 0 8px 19px;
    padding: 8px 10px;
    border: 1px solid var(--line-strong);
    border-radius: 6px;
    background: var(--panel);
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .tool-box .label {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-4);
    user-select: none;
  }
  .tool-box .label:not(:first-child) {
    margin-top: 4px;
  }
  .tool-box .markdown-viewer .markdown-body pre {
    margin: 0;
    padding: 0;
    max-height: 24em;
    overflow: auto;
    background: transparent;
    border: 0;
    border-radius: 0;
    font-size: 11.5px;
    line-height: 1.5;
  }
  /*
   * A section's code scrolls, when taller than it may be, inside its code
   * element; the block around it never does. The copy button sits in that
   * block, so a block that scrolled counted the button as content and showed
   * a vertical scrollbar under two lines of text.
   */
  .tool-box .markdown-viewer .markdown-body pre:has(> code) {
    overflow: visible;
    max-height: none;
  }
  .tool-box .section pre > code {
    max-height: 24em;
    overflow-y: auto;
  }
  /* The copy button keeps clear of the scrollbar, as the section's own button does. */
  .tool-box .markdown-body .copy-button {
    right: 12px;
  }
  .tool-box .section > .label {
    padding-right: 10px;
  }
  /* Long lines wrap, indentation kept, long tokens broken; a section can scroll them instead. */
  .tool-box .section.wrap pre,
  .tool-box .section.wrap pre code {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    overflow-x: hidden;
  }
  .tool-box .section.scroll pre,
  .tool-box .section.scroll pre code {
    white-space: pre;
    overflow-wrap: normal;
  }
  .tool-box .section.scroll pre > code {
    overflow-x: auto;
  }
  .tool-box .section > .label {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .tool-box .section > .label > span {
    flex: 1;
    min-width: 0;
  }
  .tool-box .wrap-toggle {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 5px;
    border: 1px solid var(--line);
    border-radius: 4px;
    background: transparent;
    font-size: 10px;
    letter-spacing: 0;
    text-transform: none;
    color: var(--text-3);
    cursor: pointer;
  }
  .tool-box .wrap-toggle:hover {
    color: var(--text);
    background: var(--raised);
  }
  .tool-box .section + .section {
    margin-top: 4px;
  }
  .tool.failed .tool-box .output pre {
    color: var(--fail);
  }
  .tool-box .path {
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text-2);
  }
  /* Labelled rows: a call's path, pattern or URL, one short value each. */
  .tool-box .fields {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 1px 12px;
    margin: 0;
    font-size: 12px;
  }
  .tool-box .fields dt {
    font-family: var(--mono);
    font-size: 11px;
    line-height: 18px;
    color: var(--text-3);
  }
  .tool-box .fields dd {
    margin: 0;
    line-height: 18px;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    color: var(--text);
  }
  .tool-box .fields dd.path,
  .tool-box .fields dd.code,
  .tool-box .fields dd.url {
    font-family: var(--mono);
    font-size: 11.5px;
  }
  .tool-box .fields dd.code {
    color: var(--shell);
  }
  .tool-box .terminal {
    margin: 0;
    max-height: 24em;
    overflow: auto;
    font-family: var(--mono);
    font-size: 11.5px;
    white-space: pre-wrap;
    color: var(--text);
  }

  /* The agent's own machinery: one quiet line each; a run of calls folded into one. */
  .quiet {
    padding-top: 0;
    padding-bottom: 0;
    display: flex;
    align-items: center;
    gap: 5px;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text-4);
    user-select: none;
  }

  /* Where a turn begins, and how it went. */
  .turn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-top: 0;
    padding-bottom: 0;
    margin: 4px 0 2px;
    font-size: 10.5px;
    color: var(--text-4);
    user-select: none;
  }
  .turn .rule {
    flex: 1;
    border-top: 1px solid currentColor;
    opacity: 0.35;
  }
  .turn.failed {
    color: var(--fail);
  }
  .turn.cancelled {
    color: var(--wait);
  }
  .working {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 2px 10px;
    color: var(--text-4);
    font-size: 11px;
    user-select: none;
  }
  .working.blocked {
    color: var(--wait);
  }
  .dots {
    display: inline-flex;
    gap: 2px;
    color: var(--run);
  }
  .dots span {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: currentColor;
    animation: bounce 1.2s ease-in-out infinite;
  }
  .dots span:nth-child(2) {
    animation-delay: 0.15s;
  }
  .dots span:nth-child(3) {
    animation-delay: 0.3s;
  }
  .shimmer {
    background: linear-gradient(90deg, var(--text-4) 0%, var(--text) 50%, var(--text-4) 100%);
    background-size: 200% 100%;
    background-clip: text;
    -webkit-background-clip: text;
    color: transparent;
    animation: shimmer 1.6s linear infinite;
  }

  /* A notice and a compaction: lines of the session, not of the conversation. */
  .notice {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 12px;
    color: var(--text-3);
  }
  .notice .icon {
    align-self: center;
  }
  .notice.warning .icon,
  .notice.warning .what {
    color: var(--wait);
  }
  .notice.error .icon,
  .notice.error .what {
    color: var(--fail);
  }
  .notice .description {
    color: var(--text-4);
  }
  .compaction {
    font-size: 11.5px;
    color: var(--text-4);
  }
  .compaction > summary {
    display: flex;
    align-items: center;
    gap: 8px;
    list-style: none;
    cursor: pointer;
    user-select: none;
  }
  .compaction > summary::-webkit-details-marker {
    display: none;
  }
  .compaction > summary::before,
  .compaction > summary::after {
    content: "";
    flex: 1;
    border-top: 1px solid var(--line);
  }
  .compaction .summary {
    margin: 4px 0 6px;
    padding: 6px 10px;
    border-left: 2px solid var(--line-strong);
  }

  /* An ask: headed by what it asks, answered by its buttons. */
  .ask {
    margin: 8px 0;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 6px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .ask.open {
    background: var(--wait-tint-soft);
    border-color: var(--wait);
  }
  .ask-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: 12.5px;
  }
  .ask-head .icon {
    color: var(--wait);
  }
  .ask:not(.open) .ask-head .icon {
    color: var(--text-4);
  }
  .ask-head .what {
    font-weight: 600;
  }
  .ask-head .title {
    min-width: 0;
    color: var(--text-2);
  }
  .ask .description {
    font-size: 12.5px;
    color: var(--text-2);
  }
  .ask-line {
    margin: 0;
    padding: 4px 8px;
    max-height: 12em;
    overflow: auto;
    border-radius: 4px;
    background: var(--raised);
    font-family: var(--mono);
    font-size: 11.5px;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .ask-line .cwd {
    color: var(--text-4);
  }
  .ask-answers {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ask-answer {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 10px 0 4px;
    border: 1px solid var(--wait);
    border-radius: 4px;
    background: var(--panel);
    font-size: 12px;
    cursor: pointer;
  }
  .ask-answer:hover {
    background: var(--wait-tint);
  }
  .ask-answer.reject {
    border-color: var(--line-strong);
    color: var(--text-2);
  }
  .ask-answer.primary {
    padding: 0 10px;
    background: var(--wait);
    color: var(--ground);
    font-weight: 500;
  }
  .ask-answer kbd {
    min-width: 16px;
    padding: 0 4px;
    border: 1px solid var(--line-strong);
    border-radius: 3px;
    font-family: var(--mono);
    font-size: 10.5px;
    line-height: 16px;
    text-align: center;
    color: var(--text-3);
    background: var(--ground);
  }
  .ask-answered {
    font-size: 12px;
    color: var(--text-3);
  }

  /* An open ask, in the composer's place; the composer waits hidden, its draft kept. */
  slot[hidden] {
    display: none;
  }
  .asking {
    flex: none;
    margin: 0 14px 14px;
    outline: none;
  }
  .asking:focus-visible {
    box-shadow: 0 0 0 2px var(--wait-tint);
  }
  .asking .ask-head .pager {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11.5px;
    color: var(--text-3);
    white-space: nowrap;
  }
  .asking .pager button {
    display: inline-flex;
    padding: 2px;
    border: 0;
    border-radius: 3px;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  .asking .pager button:disabled {
    color: var(--text-4);
    cursor: default;
  }
  .ask-body {
    max-height: 40vh;
    overflow: auto;
  }
  .ask-answer.default {
    border-color: var(--wait);
  }
  .ask-reason {
    width: 100%;
    height: 26px;
    padding: 0 8px;
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    background: var(--ground);
    color: var(--text);
    font: inherit;
    font-size: 12.5px;
  }
  .ask-reason:focus {
    outline: none;
    border-color: var(--run);
  }
  .ask-foot,
  .ask-waiting {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11.5px;
    color: var(--text-3);
  }
  .ask-foot .hint {
    flex: 1;
  }
  .ask-foot kbd {
    font-family: var(--mono);
    font-size: 10.5px;
  }
  .ask-waiting {
    flex: none;
    margin: 0 16px 6px;
    color: var(--wait);
  }
  .link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--run);
    font-size: 11.5px;
    cursor: pointer;
  }
  .link:hover {
    text-decoration: underline;
  }

  /* A reply's metadata, such as its turn's thinking tokens: small, faint, out of the way. */
  .reply-meta {
    margin-top: 2px;
    text-align: right;
    font-size: 10.5px;
    line-height: 1.4;
    color: var(--text-4);
    user-select: none;
  }

  /* Sign-in: why it failed, and the prompt to send again once signed in. */
  .signin-error {
    font-size: 12px;
    color: var(--fail);
  }
  .retry {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 14px 6px;
    font-size: 12px;
    color: var(--text-2);
  }
  .retry .first {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .head .account {
    max-width: 30%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Paths the host can open: links only when it can, and only under the pointer. */
  a.loc {
    color: inherit;
    text-decoration: none;
    border-radius: 2px;
  }
  a.loc:hover,
  a.loc:focus-visible {
    color: var(--run);
    text-decoration: underline;
    outline: none;
  }
  :host([data-can-open]) .message.agent .markdown-body code.loc-code {
    cursor: pointer;
    text-decoration: underline dotted;
  }

  /* An ask's trace in the transcript: where it waits, then how it was answered. */
  .ask-record.waiting,
  .tool .waiting {
    color: var(--wait);
  }
  .tool .waiting {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    font-size: 11.5px;
  }
  .form {
    display: grid;
    grid-template-columns: minmax(110px, max-content) 1fr;
    gap: 6px 12px;
    align-items: start;
    font-size: 12.5px;
  }
  .form label {
    padding-top: 3px;
    color: var(--text-2);
  }
  .form label .required {
    color: var(--wait);
  }
  .form .field {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .form .hint {
    font-size: 11px;
    color: var(--text-4);
  }
  .form input[type="text"],
  .form input[type="number"],
  .form select {
    width: 100%;
    max-width: 360px;
    height: 24px;
    padding: 0 6px;
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    background: var(--panel);
    color: var(--text);
    font: inherit;
  }
  .form input:focus,
  .form select:focus {
    outline: none;
    border-color: var(--run);
  }
  .form .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    padding-top: 3px;
  }
  .form .choices label,
  .form .check {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0;
    color: var(--text);
  }

  /* A subagent, as one card. */
  .subagent {
    margin: 6px 0;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 6px;
    overflow: hidden;
  }
  .subagent.running {
    border-color: var(--run);
  }
  .subagent.failed {
    border-color: var(--fail);
  }
  .subagent-head {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-width: 0;
    padding: 4px 10px;
    border: 0;
    background: var(--raised);
    font-size: 12.5px;
    text-align: left;
    cursor: pointer;
    user-select: none;
  }
  .subagent-head .status {
    color: var(--done);
  }
  .subagent-head .name {
    flex: none;
    font-weight: 600;
  }
  .subagent-head .description {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-2);
  }
  .subagent-head .count {
    flex: none;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text-4);
  }
  .subagent-head .chevron {
    color: var(--text-4);
    transition: transform 0.12s;
  }
  .subagent.opened .subagent-head .chevron {
    transform: rotate(90deg);
  }
  .subagent-steps {
    padding: 4px 8px 4px 14px;
    border-top: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .subagent-steps:empty {
    display: none;
  }
  .subagent-more {
    padding: 0 10px;
    font-size: 11px;
    color: var(--text-4);
  }
  .subagent-result {
    padding: 6px 10px;
    border-top: 1px solid var(--line);
    max-height: 16em;
    overflow: auto;
  }

  /* Under the transcript: the plan and the prompts waiting. */
  .foot {
    flex: none;
    padding: 0 20px 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .foot:empty {
    display: none;
  }
  .plan {
    border-top: 1px solid var(--line);
    padding-top: 6px;
    font-size: 12px;
    color: var(--text-2);
  }
  .plan-head,
  .queued-head {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 10.5px;
    color: var(--text-4);
    user-select: none;
  }
  .plan .item {
    display: flex;
    gap: 6px;
    padding-left: 2px;
  }
  .plan .item .mark {
    flex: none;
    width: 1em;
    color: var(--text-4);
  }
  .plan .item.doing .mark {
    color: var(--run);
  }
  .plan .item.doing {
    color: var(--text);
  }
  .plan .item.done {
    color: var(--text-4);
  }
  .plan .item.done .text {
    text-decoration: line-through;
  }
  .plan .item.done .mark {
    color: var(--done);
  }
  .queued-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding-top: 6px;
    border-top: 1px solid var(--line);
  }
  .queued {
    font-size: 12px;
    color: var(--text-3);
  }
  .queued > summary {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    padding: 1px 4px;
    border-radius: 3px;
    cursor: pointer;
    list-style: none;
  }
  .queued > summary::-webkit-details-marker {
    display: none;
  }
  .queued > summary:hover {
    background: var(--raised);
  }
  .queued > summary .chevron {
    color: var(--text-4);
    transition: transform 0.12s;
  }
  .queued[open] > summary .chevron {
    transform: rotate(90deg);
  }
  .queued .first {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .queued.failed .first {
    color: var(--fail);
  }
  .queued .actions {
    display: inline-flex;
    gap: 4px;
  }
  .queued .actions button {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 0 6px;
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    background: transparent;
    font-size: 11px;
    color: var(--text-2);
    cursor: pointer;
  }
  .queued-whole {
    margin: 2px 0 4px 15px;
    padding: 6px 8px;
    max-height: 30vh;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 4px;
    background: var(--panel);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--text-2);
  }

  /* Where a prompt is written. */
  .composer {
    flex: none;
    margin: 0 14px 14px;
    background: var(--raised);
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    box-shadow: 0 -6px 24px var(--shadow);
  }
  .composer:focus-within {
    border-color: var(--focus-border);
  }
  .composer textarea {
    display: block;
    width: 100%;
    min-height: 24px;
    max-height: 40vh;
    padding: 10px 14px 4px;
    border: 0;
    outline: none;
    resize: none;
    background: transparent;
    color: var(--text);
    font-family: var(--sans);
    font-size: 13.5px;
    line-height: 1.5;
  }
  .composer textarea::placeholder {
    color: var(--text-4);
  }
  .composer-foot {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 2px 8px 6px 14px;
    font-size: 11.5px;
    color: var(--text-4);
    user-select: none;
  }
  .composer-foot .hint {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .composer-foot kbd {
    font-family: var(--mono);
    font-size: 10.5px;
    color: var(--text-3);
  }
  .composer-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: 7px;
    background: var(--run);
    color: #fff;
    cursor: pointer;
  }
  .composer-button:disabled {
    background: var(--select);
    color: var(--text-4);
    cursor: default;
  }
  .composer-button.stop {
    background: var(--select);
    color: var(--text);
  }
  .commands {
    display: flex;
    flex-direction: column;
    padding: 4px;
    border-bottom: 1px solid var(--line);
    max-height: 30vh;
    overflow: auto;
  }
  .command {
    display: flex;
    gap: 10px;
    align-items: baseline;
    padding: 4px 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }
  .command:hover,
  .command.selected {
    background: var(--select);
  }
  .command .name {
    font-family: var(--mono);
    font-size: 12.5px;
    color: var(--text);
  }
  .command {
    align-items: center;
  }
  .command .icon {
    color: var(--text-4);
  }
  .command.directory .icon,
  .command.skill .icon {
    color: var(--run);
  }
  .command .hint {
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--text-4);
  }
  .command .description {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .command .description {
    font-size: 11.5px;
    color: var(--text-3);
  }
  .completion-empty {
    padding: 4px 10px;
    font-size: 11.5px;
    color: var(--text-4);
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes blink {
    to {
      visibility: hidden;
    }
  }
  @keyframes bounce {
    0%,
    80%,
    100% {
      opacity: 0.25;
      transform: translateY(0);
    }
    40% {
      opacity: 1;
      transform: translateY(-3px);
    }
  }
  @keyframes shimmer {
    from {
      background-position: 200% 0;
    }
    to {
      background-position: 0 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
      animation: none !important;
      transition: none !important;
    }
  }
`;
