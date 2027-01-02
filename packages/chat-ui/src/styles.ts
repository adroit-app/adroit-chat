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
  /* Told apart in this order on --raised, also with colour blindness; a new one is checked against its neighbours. */
  --hue-1: #338ced;
  --hue-2: #e76624;
  --hue-3: #00a888;
  --hue-4: #d28e05;
  --hue-5: #e24d8b;
  --hue-6: #0aac23;
  --hue-7: #9887ef;
  --hue-8: #eb6263;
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
  --hue-1: #257de0;
  --hue-2: #f47230;
  --hue-3: #00b894;
  --hue-4: #f2a600;
  --hue-5: #ee7fac;
  --hue-6: #008a17;
  --hue-7: #6a4ce2;
  --hue-8: #ec4647;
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
    /* Every length but a hairline is a multiple of this, so one number scales the Chat. */
    --px: calc(var(--adroit-chat-font-scale, 1) * 1px);
    --mono: "SF Mono", Menlo, ui-monospace, "Hiragino Kaku Gothic ProN", monospace;
    --sans: -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", "Segoe UI",
      sans-serif;
  }
`;

/** Arto's document colours, taken from the Chat's as the desktop takes them from its theme. */
export const documentTokens = css`
  .chat .markdown-viewer[data-theme] {
    --font-size-base: calc(14 * var(--px));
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
  }
  /*
   * On the diagram itself, not the viewer: Arto declares these on .pele, which an
   * inherited value loses to. A label's box is the code block's colour, not
   * --bgColor-default, which stays transparent for the rest of the document.
   */
  .chat .markdown-viewer .pele {
    --pele-bg: var(--panel);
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
    font-size: calc(13.5 * var(--px));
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
    font-size: calc(12 * var(--px));
    background: var(--panel);
    border: 1px solid var(--line);
  }
  .chat .markdown-body code,
  .chat .markdown-body pre {
    font-family: var(--mono);
  }
  /* Arto sets a quote's top and bottom margin only, which leaves the browser's indent at its sides. */
  .chat .markdown-body blockquote {
    margin-left: 0;
    margin-right: 0;
  }
  /*
   * What is too wide scrolls in its place: a formula, HTML with a width of its
   * own, and a list or quote nested deep.
   */
  .chat .markdown-body .katex-display,
  .chat .markdown-body > .wide-html,
  .chat .markdown-body :is(p, h1, h2, h3, h4, h5, h6):has(.preprocessed-math-inline, [style], [width]),
  .chat .markdown-body > :is(ul, ol, blockquote, div, section, details):has(
    :is(li, blockquote, div, section, details) > :is(.preprocessed-math-inline, [style], [width])
  ),
  .chat .markdown-body > :is(ul, ol, blockquote):has(
    :is(li, blockquote) :is(li, blockquote) :is(li, blockquote) :is(li, blockquote)
  ) {
    overflow-x: auto;
    overflow-y: hidden;
  }
  /* Nested past the message's width, text keeps room to be read instead of breaking at each letter. */
  .chat .markdown-body > :is(ul, ol, blockquote) :is(li, blockquote) :is(li, blockquote) :is(li, blockquote) :is(li, blockquote) {
    min-width: 8em;
  }
  /*
   * Glyphs reach past the box KaTeX gives a formula, and a box that scrolls
   * cuts them: its padding holds them, and takes no room from around it.
   */
  .chat .markdown-body .katex-display,
  .chat .markdown-body p:has(.preprocessed-math-inline) {
    position: relative;
    top: calc(-8 * var(--px));
    padding: calc(8 * var(--px)) 0;
  }
  .chat .markdown-body p:has(.preprocessed-math-inline) {
    margin-bottom: calc(var(--base-size-16) - 16 * var(--px));
  }
  /* A margin collapses into the one below it, so where that is as large, or this one was none, only a negative margin takes the padding back. */
  .chat .markdown-body .preprocessed-math-display,
  .chat :is(.markdown-body, blockquote, .markdown-alert) > p:has(.preprocessed-math-inline):last-child,
  .chat .markdown-body li > p:has(.preprocessed-math-inline):is(:last-child, :has(+ p)),
  .chat .markdown-body p:has(.preprocessed-math-inline):has(+ :is(h1, h2, h3, h4, h5, h6)) {
    margin-bottom: calc(-16 * var(--px)) !important;
  }
  .chat .markdown-body table {
    border-collapse: collapse;
    border-spacing: 0;
  }
  /* An image the policy left out: where it would be, why it is not, and what would show it. */
  .chat .markdown-body .image-left-out {
    display: inline-flex;
    flex-direction: column;
    gap: calc(2 * var(--px));
    max-width: 100%;
    padding: calc(6 * var(--px)) calc(10 * var(--px));
    border: 1px dashed var(--line-strong);
    border-radius: calc(6 * var(--px));
    vertical-align: middle;
  }
  .chat .markdown-body .image-left-out .alt {
    color: var(--text-2);
    font-style: italic;
  }
  .chat .markdown-body .image-left-out .alt::before {
    content: "[image: ";
  }
  .chat .markdown-body .image-left-out .alt::after {
    content: "]";
  }
  .chat .markdown-body .image-left-out .why {
    color: var(--text-4);
    font-size: calc(11 * var(--px));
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
  }
  .icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
  }
  .icon svg {
    width: var(--icon, calc(14 * var(--px)));
    height: var(--icon, calc(14 * var(--px)));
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
    position: relative;
    display: flex;
    flex-direction: column;
    background: var(--ground);
    color: var(--text);
    font-family: var(--sans);
    font-size: calc(13 * var(--px));
    line-height: 1.55;
  }
  /* The host's own card takes the composer's place, below the queue and the plan. */
  ::slotted([slot="composer"]) {
    flex: none;
  }
  /* Focused to take the keys, as focusTranscript() does; the view shows no ring. */
  .parts:focus {
    outline: none;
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
    overflow-x: hidden;
    overflow-y: auto;
    /* The Chat keeps the part read in place itself, the same in every engine. */
    overflow-anchor: none;
    padding: calc(12 * var(--px)) calc(20 * var(--px)) calc(20 * var(--px));
    user-select: text;
    cursor: auto;
  }
  .parts-inner {
    display: flex;
    flex-direction: column;
    gap: calc(4 * var(--px));
  }
  .empty {
    margin: auto;
    padding: calc(48 * var(--px)) calc(24 * var(--px));
    text-align: center;
    color: var(--text-3);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: calc(8 * var(--px));
    user-select: none;
  }
  .empty .icon {
    color: var(--text-4);
  }
  .empty strong {
    color: var(--text);
    font-size: calc(15 * var(--px));
    font-weight: 500;
  }
  .part {
    position: relative;
    padding: calc(2 * var(--px)) calc(10 * var(--px));
    border-radius: calc(4 * var(--px));
  }
  .who {
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    font-size: calc(11 * var(--px));
    font-weight: 600;
    color: var(--text-3);
    letter-spacing: 0.02em;
    user-select: none;
  }

  /* Where output came in while the transcript was read further up. */
  .part[data-new-from],
  .part[data-new-before] {
    margin-top: calc(26 * var(--px));
  }
  .part[data-new-from]::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: calc(-9 * var(--px));
    border-top: 1px solid var(--fail);
  }
  .part[data-new-from]::after {
    content: "New";
    position: absolute;
    right: 0;
    top: calc(-24 * var(--px));
    color: var(--fail);
    font-size: calc(10 * var(--px));
    font-weight: 600;
    line-height: calc(12 * var(--px));
    user-select: none;
  }
  .jump-latest {
    position: absolute;
    left: 50%;
    bottom: calc(12 * var(--px));
    transform: translate(-50%, calc(8 * var(--px)));
    opacity: 0;
    pointer-events: none;
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    padding: calc(3 * var(--px)) calc(12 * var(--px)) calc(3 * var(--px)) calc(10 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    background: var(--raised);
    color: var(--text);
    font-size: calc(12 * var(--px));
    box-shadow: 0 calc(2 * var(--px)) calc(8 * var(--px)) var(--shadow);
    cursor: pointer;
    transition:
      opacity 0.15s,
      transform 0.15s;
  }
  /* The transcript's cursor, shown only while the transcript has the keys. */
  .parts:focus-within .part[data-cursor] {
    box-shadow: inset calc(2 * var(--px)) 0 0 var(--focus-line);
    background: var(--panel);
  }
  .part[data-selected] {
    background: var(--select);
  }
  .transcript-search {
    position: absolute;
    top: calc(8 * var(--px));
    right: calc(16 * var(--px));
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    padding: calc(3 * var(--px)) calc(8 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(6 * var(--px));
    background: var(--raised);
    color: var(--text);
    font-size: calc(12 * var(--px));
    box-shadow: 0 calc(2 * var(--px)) calc(8 * var(--px)) var(--shadow);
  }
  .transcript-search .search-mark {
    display: flex;
    color: var(--text-3);
    font-family: var(--mono);
  }
  .transcript-search input {
    width: calc(200 * var(--px));
    border: none;
    outline: none;
    background: transparent;
    color: inherit;
    font: inherit;
    font-family: var(--mono);
  }
  .transcript-search .query {
    font-family: var(--mono);
    max-width: calc(200 * var(--px));
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .transcript-search .count {
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }
  .jump-latest.on {
    opacity: 1;
    pointer-events: auto;
    transform: translate(-50%, 0);
  }

  /* The user's words: where one exchange ends and the next begins, told by the
     card's shape and the room above it. No colour: blue says the agent works. */
  .message.user {
    margin-top: calc(28 * var(--px));
    padding: calc(10 * var(--px)) calc(14 * var(--px));
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: calc(10 * var(--px));
  }
  .message.user .who {
    margin-bottom: calc(2 * var(--px));
  }
  .message.user.prompt .who {
    position: absolute;
    top: calc(9 * var(--px));
    right: calc(12 * var(--px));
    margin: 0;
    color: var(--text-4);
    font-weight: 400;
    letter-spacing: 0;
    font-variant-numeric: tabular-nums;
  }
  .message.user.prompt > adroit-markdown,
  .message.user.prompt > .first-line {
    display: block;
    padding-right: calc(76 * var(--px));
  }
  .message.user.prompt .who {
    display: inline-flex;
    align-items: center;
    gap: calc(8 * var(--px));
  }
  .message.user .passed-on {
    margin-bottom: calc(4 * var(--px));
    padding-right: calc(76 * var(--px));
    font-size: calc(11 * var(--px));
    color: var(--text-4);
  }
  .message.user .passed-on code {
    font-family: var(--mono);
    color: var(--coord);
  }
  .message.user .when {
    font-size: calc(11 * var(--px));
  }
  .parts-inner > .message.user:first-child,
  .parts-inner > .turn:first-child + .message.user {
    margin-top: 0;
  }
  .message.user .sending-mark {
    margin-left: calc(8 * var(--px));
    color: var(--text-3);
    font-weight: normal;
  }
  /*
   * A prompt folds from its corner, where a tool row keeps its chevron; folded,
   * the corner says how much it holds, in the muted words of a row's time.
   */
  .fold-prompt {
    display: inline-flex;
    align-items: center;
    gap: calc(6 * var(--px));
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font-size: calc(11 * var(--px));
    letter-spacing: inherit;
    cursor: pointer;
  }
  .fold-prompt:hover,
  .message.user.folded:hover .fold-prompt {
    color: var(--text-2);
  }
  .fold-prompt .chevron {
    display: inline-flex;
    transform: rotate(90deg);
    transition: transform 0.12s;
  }
  .message.user.folded .fold-prompt .chevron {
    transform: none;
  }
  /* Folded, the card is one line to open: its text in the card's own colour, fading out at the right. */
  .message.user.folded {
    cursor: pointer;
  }
  .message.user.folded:hover {
    border-color: var(--line-strong);
  }
  .message.user.prompt.folded .who {
    top: 50%;
    transform: translateY(-50%);
  }
  .message.user.prompt.folded > .first-line {
    padding-right: calc(120 * var(--px));
  }
  .message.user .first-line {
    overflow: hidden;
    white-space: nowrap;
    -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 120 * var(--px) - 32 * var(--px)), transparent calc(100% - 120 * var(--px)));
    mask-image: linear-gradient(90deg, #000 calc(100% - 120 * var(--px) - 32 * var(--px)), transparent calc(100% - 120 * var(--px)));
  }

  /* A prompt sent while the agent works waits where it will land, last in the
     conversation: the user's card, hollow and faint, with no sender, only how
     it stands and its buttons at its top right. A press turns its buttons off
     until the agent side answers, so it cannot go twice.
     Laid out right to left so that the state and buttons come first: the text
     sits beside them while it keeps a readable width and wraps below them
     when it would not, and images or an error take rows of their own below,
     so nothing runs under the buttons at any width or text size. */
  .message.user.queued-msg {
    display: flex;
    flex-flow: row-reverse wrap;
    align-items: flex-start;
    column-gap: calc(12 * var(--px));
    margin-top: calc(28 * var(--px));
    padding: calc(10 * var(--px)) calc(14 * var(--px));
    background: transparent;
    border: 1px dashed var(--line-strong);
    border-radius: calc(10 * var(--px));
  }
  .message.user.queued-msg + .message.user.queued-msg {
    margin-top: calc(6 * var(--px));
  }
  .message.user.queued-msg .who {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: calc(2 * var(--px));
    /* Out into the padding, nearer the corner than the text, as the mock has it. */
    margin: calc(-4 * var(--px)) calc(-8 * var(--px)) 0 0;
    color: var(--text-4);
    font-weight: 400;
    letter-spacing: 0;
    font-variant-numeric: tabular-nums;
  }
  .message.user.queued-msg > :not(.who) {
    flex: 1 0 100%;
    min-width: 0;
    opacity: 0.55;
  }
  .message.user.queued-msg > adroit-markdown:not(.who) {
    display: block;
    flex: 1 1 calc(200 * var(--px));
  }
  .queued-state {
    display: inline-flex;
    align-items: center;
    gap: calc(4 * var(--px));
    margin-right: calc(6 * var(--px));
  }
  .queued-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: calc(24 * var(--px));
    height: calc(22 * var(--px));
    padding: 0;
    border: 0;
    border-radius: calc(5 * var(--px));
    background: none;
    color: var(--text-3);
    cursor: pointer;
  }
  .queued-btn:hover:not(:disabled) {
    background: var(--select);
    color: var(--text);
  }
  .queued-btn:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: 1px;
  }
  .queued-btn:disabled {
    opacity: 0.3;
    cursor: default;
  }
  .message.user.queued-msg.sending {
    border-color: var(--run);
  }
  .queued-msg.sending .queued-state {
    color: var(--run);
  }
  .queued-msg.sending .queued-state .icon {
    animation: spin 1s linear infinite;
  }
  .message.user.queued-msg.failed {
    border-color: var(--fail);
  }
  .queued-msg.failed .queued-state {
    color: var(--fail);
  }

  .fold-prompt:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
  }
  /* The task a subagent was given: a prompt, said so in a muted line over it, with when it was given. */
  .message.from-parent {
    margin-top: 0;
  }
  .message.from-parent .who {
    margin: 0 0 calc(4 * var(--px));
    font-weight: 400;
    letter-spacing: 0;
    color: var(--text-4);
    font-variant-numeric: tabular-nums;
  }

  /* The agent's words: what the transcript is read for. */
  .message.agent {
    padding-top: calc(8 * var(--px));
    padding-bottom: calc(8 * var(--px));
  }
  .message.agent .markdown-viewer .markdown-body {
    font-size: calc(14 * var(--px));
    line-height: 1.65;
  }
  .attachments {
    display: flex;
    flex-wrap: wrap;
    gap: calc(6 * var(--px));
    margin-top: calc(6 * var(--px));
  }
  /* An image in the transcript: a thumbnail that opens on its own. */
  .image-thumb {
    display: inline-flex;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: calc(6 * var(--px));
    background: var(--panel);
    overflow: hidden;
    cursor: zoom-in;
  }
  .image-thumb:hover {
    border-color: var(--focus-border);
  }
  /* An svg block: its image, or its code, with a switch where the copy button sits. */
  .svg-block {
    position: relative;
    margin-bottom: calc(16 * var(--px));
  }
  .svg-block > pre {
    margin-bottom: 0;
  }
  .svg-block[data-svg-view="image"] > pre,
  .svg-block[data-svg-view="code"] > .svg-image,
  .svg-block[data-svg-view="image"] .to-image,
  .svg-block[data-svg-view="code"] .to-code {
    display: none;
  }
  .svg-block > .svg-image {
    display: block;
    max-width: 100%;
    height: auto;
  }
  .svg-toggle {
    position: absolute;
    z-index: 1;
    top: calc(8 * var(--px));
    right: calc(8 * var(--px));
    padding: calc(4 * var(--px)) calc(8 * var(--px));
    border: 0;
    border-radius: calc(6 * var(--px));
    background-color: var(--copy-button-bg);
    color: var(--copy-button-fg);
    font-size: calc(11 * var(--px));
    line-height: 1;
    cursor: pointer;
    opacity: 0;
    transition: opacity 0.12s;
  }
  /* Beside the code's copy button, not over it. */
  .svg-block[data-svg-view="code"] > .svg-toggle {
    right: calc(48 * var(--px));
  }
  .svg-block:hover > .svg-toggle,
  .svg-toggle:focus-visible {
    opacity: 1;
  }
  .svg-toggle:hover {
    background-color: var(--copy-button-hover-bg);
  }
  /* A diagram whose source is still arriving: room held for it, so the reply below does not jump. */
  .markdown-body .diagram-drawing {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: calc(8 * var(--px));
    min-height: calc(120 * var(--px));
    margin-bottom: calc(16 * var(--px));
    border: 1px dashed var(--line-strong);
    border-radius: calc(6 * var(--px));
    background: var(--panel);
    color: var(--text-3);
    font-size: calc(12 * var(--px));
  }
  .markdown-body .diagram-drawing .icon svg {
    animation: spin 1s linear infinite;
  }
  /* An image or a diagram in Markdown opens on its own, as a thumbnail does. */
  .markdown-body img,
  .markdown-body pre.preprocessed-mermaid > svg {
    cursor: zoom-in;
  }
  .image-thumb img {
    display: block;
    max-width: calc(240 * var(--px));
    max-height: calc(160 * var(--px));
    object-fit: contain;
  }
  /* A prompt's images: tiles of one size under its text, in one row that never grows past five. */
  .prompt-images {
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    min-width: 0;
    margin: calc(14 * var(--px)) calc(48 * var(--px)) calc(2 * var(--px)) 0;
  }
  .prompt-images .image-thumb {
    position: relative;
    flex: none;
    width: calc(72 * var(--px));
    height: calc(72 * var(--px));
    border-color: var(--line);
    border-radius: calc(8 * var(--px));
    background: var(--raised);
  }
  .prompt-images .image-thumb:hover {
    border-color: var(--line-strong);
  }
  .prompt-images .image-thumb img {
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    object-fit: cover;
  }
  .prompt-images .fold-tile {
    position: relative;
    display: flex;
    flex: none;
  }
  /* The last tile of a row that does not fit: how many more, over the image it starts with. */
  .prompt-images .more,
  .strip .more {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: inherit;
    background: color-mix(in srgb, var(--ground) 64%, transparent);
    color: var(--text);
    font: inherit;
    font-size: calc(13 * var(--px));
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }
  .prompt-images .more:hover,
  .strip .more-thumb .thumb-image:hover .more {
    background: color-mix(in srgb, var(--ground) 48%, transparent);
  }
  .prompt-images .more:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: 1px;
  }
  .tool-images {
    margin: calc(6 * var(--px)) 0;
  }
  .attachments .link {
    min-width: 0;
    overflow-wrap: anywhere;
    padding: 0 calc(6 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(4 * var(--px));
    font-family: var(--mono);
    font-size: calc(11 * var(--px));
    color: var(--text-2);
  }

  /* Thinking: shown, quieter than what the agent says. */
  .thinking {
    margin: calc(2 * var(--px)) 0;
  }
  .thinking-head {
    display: flex;
    align-items: center;
    gap: calc(4 * var(--px));
    padding: 0;
    border: 0;
    background: transparent;
    font-size: calc(10.5 * var(--px));
    color: var(--text-4);
    cursor: pointer;
    user-select: none;
  }
  /* Shaped like a tool's row: its mark, its icon, "Thinking", the chevron at the far end. */
  .thinking-head {
    width: calc(100% + 8 * var(--px));
    border-radius: calc(4 * var(--px));
    text-align: left;
  }
  .thinking-head:hover {
    background: var(--raised);
    color: var(--text-3);
  }
  .thinking-head .status {
    color: var(--done);
  }
  .thinking.running .thinking-head .status {
    color: var(--run);
  }
  .thinking.running .thinking-head .status svg {
    animation: spin 1s linear infinite;
  }
  .thinking-head .title {
    color: var(--text-2);
  }
  .thinking-head .title.shimmer {
    color: var(--text);
  }
  .thinking-head .chevron {
    display: inline-flex;
    margin-left: auto;
    color: var(--text-4);
    transition: transform 0.12s;
  }
  .thinking-body {
    margin: calc(2 * var(--px)) 0 calc(4 * var(--px)) calc(42 * var(--px));
    color: var(--text-3);
  }
  .thinking.open .thinking-head .chevron {
    transform: rotate(90deg);
  }
  /*
   * Led by .chat to outrank documentTokens' size for every document, which
   * loads after this sheet. Codex sets each thought's heading in bold, so bold
   * here weighs no more than the text: it would outshout the reply.
   */
  .chat .thinking .markdown-viewer .markdown-body {
    font-size: calc(12 * var(--px));
    font-style: italic;
  }
  .chat .thinking .markdown-viewer .markdown-body :is(strong, b) {
    font-weight: inherit;
  }

  /* A tool call: one line saying what it does, opened into a box holding the rest. */
  .tool {
    padding-top: 1px;
    padding-bottom: 1px;
    font-size: calc(12 * var(--px));
  }
  /*
   * Every row of the transcript shares one grid: a status column, an icon
   * column, then its text in the UI's font (code only where it is code).
   */
  .row,
  .thinking-head {
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    min-width: 0;
    font-family: var(--sans);
    font-size: calc(12 * var(--px));
    color: var(--text-3);
  }
  /* A row is a part of its own, its text where a tool row's summary puts it. */
  .part.row {
    padding: 1px calc(10 * var(--px));
  }
  .thinking-head {
    padding: 1px calc(4 * var(--px));
    margin: 0 calc(-4 * var(--px));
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
    width: calc(16 * var(--px));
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
    font-size: calc(12 * var(--px));
    gap: calc(6 * var(--px));
    color: var(--text-4);
  }
  .row.quiet .status {
    color: var(--done);
  }
  .row.quiet.running .status {
    color: var(--run);
  }
  .row.quiet.running .status svg {
    animation: spin 1s linear infinite;
  }
  .row.quiet.failed .status {
    color: var(--fail);
  }
  .row.quiet:is(.cancelled, .ended) .status {
    color: var(--text-4);
  }
  .tool .duration,
  .activity .duration {
    flex: none;
    margin-left: auto;
    min-width: 4.5ch;
    text-align: right;
    font-size: calc(11 * var(--px));
    font-variant-numeric: tabular-nums;
    color: var(--text-4);
  }
  .tool > summary {
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    min-width: 0;
    padding: 1px calc(4 * var(--px));
    margin: 0 calc(-4 * var(--px));
    color: var(--text-3);
    cursor: pointer;
    list-style: none;
    border-radius: calc(4 * var(--px));
    user-select: none;
  }
  /*
   * Work that tells how far it is: a tool's row, then a bar from where its
   * title starts to the row's end, then what is being handled.
   */
  .progress-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 calc(6 * var(--px));
    width: calc(100% + 8 * var(--px));
    min-width: 0;
    padding: 1px calc(4 * var(--px));
    margin: 0 calc(-4 * var(--px));
    border: 0;
    border-radius: calc(4 * var(--px));
    background: transparent;
    color: var(--text-3);
    font: inherit;
    text-align: left;
    cursor: pointer;
    user-select: none;
  }
  .progress-head:hover {
    background: var(--raised);
  }
  .progress-head:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: calc(-2 * var(--px));
  }
  .tool > .progress-head > .title {
    flex: 1 1 calc(120 * var(--px));
    max-width: none;
  }
  /* Beside the title while that leaves it readable, else on a line of its own. */
  .progress-head > .tail {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: calc(6 * var(--px));
    margin-left: auto;
  }
  .progress-row.failed > .progress-head > .title {
    color: var(--text-2);
  }
  .tool.progress-row.running > .progress-head > .title {
    --glow-from: 0.65;
    color: var(--text);
    animation: glow 0.8s ease-in-out infinite alternate;
  }
  .progress-row:is(.silent, .stopped, .cut-off) > .progress-head > .status,
  .bg-item.silent .status {
    color: var(--text-4);
  }
  .progress-head > .tail > .chevron {
    margin-left: 0;
  }
  .progress-head[aria-expanded="true"] > .tail > .chevron {
    transform: rotate(90deg);
  }
  .handled,
  .failed-count {
    flex: none;
    font-size: calc(11 * var(--px));
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .handled {
    color: var(--text-2);
  }
  .failed-count {
    color: var(--fail);
  }
  .progress-bar {
    position: relative;
    display: block;
    height: calc(4 * var(--px));
    border-radius: calc(2 * var(--px));
    overflow: hidden;
    background: var(--line-strong);
  }
  .progress-bar > span {
    position: absolute;
    inset: 0;
    transform-origin: 0 50%;
    transition: transform 0.3s linear;
    background: var(--run);
  }
  .progress-bar > .failed {
    background: var(--fail);
  }
  .progress-bar:not(.running) > :not(.failed) {
    background: var(--text-4);
  }
  /* In the middle where it does not move, so that it is not read as a share. */
  .progress-bar > .unknown {
    inset: 0 36%;
    border-radius: calc(2 * var(--px));
  }
  .progress-bar.running > .unknown {
    animation: sweep 1.6s ease-in-out infinite alternate;
  }
  .progress-row > .progress-bar {
    margin: calc(3 * var(--px)) 0 calc(2 * var(--px)) calc(44 * var(--px));
  }
  .progress-row > .now {
    margin-left: calc(44 * var(--px));
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--mono);
    font-size: calc(11 * var(--px));
    line-height: calc(17 * var(--px));
    color: var(--text-4);
  }
  .progress-row > .tool-box {
    margin-left: calc(44 * var(--px));
  }
  .failures > .path {
    overflow-wrap: anywhere;
  }
  .failures > .unnamed {
    font-size: calc(11 * var(--px));
    color: var(--text-4);
  }
  .bg-item.progress > .bg-name {
    flex: 1 1 calc(160 * var(--px));
    max-width: none;
  }
  .bg-item > .progress-bar {
    flex: 0 4 calc(130 * var(--px));
    min-width: calc(32 * var(--px));
  }
  /* An icon in a plain span stands on the text's baseline, below the row's centre line. */
  :is(.tool > summary, .progress-head, .progress-head > .tail, .row, .thinking-head, .subagent-head) > :is(.status, .kind, .chevron) {
    display: inline-flex;
    align-items: center;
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
    color: var(--text-4);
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
    flex: 0 1 auto;
    min-width: 0;
    max-width: 60%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-2);
  }
  /*
   * A step under way has its title glow and dim, softer than a title that is
   * all there is to see; a step that waits on the user stays still. A light
   * run through the letters would be painted again at every frame.
   */
  .tool.running > summary:not(:has(.waiting)) > .title,
  .row.quiet.running .title,
  .activity .title {
    --glow-from: 0.65;
    color: var(--text);
    animation: glow 0.8s ease-in-out infinite alternate;
  }
  .row.quiet.running .title {
    --glow-from: 0.45;
  }
  .tool .title code,
  .ask .title code {
    font-family: var(--mono);
    font-size: calc(11.5 * var(--px));
    color: var(--coord);
  }
  .tool .told,
  .activity .told {
    flex: 1;
    min-width: 0;
    font-family: var(--mono);
    font-size: calc(11 * var(--px));
    color: var(--text-4);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tool .note,
  .row .note {
    flex: 1;
    min-width: 0;
    font-size: calc(12 * var(--px));
    color: var(--text-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* With nothing to say it takes no gap either, which a narrow row needs for its title. */
  .tool .note:empty {
    margin-left: calc(-6 * var(--px));
  }
  /*
   * A message to or from another session: a tool's row, coloured only at its
   * mark and its label, and only where the peer waits, went quiet or failed.
   */
  .tool.peer.begins {
    margin-top: calc(14 * var(--px));
  }
  .parts-inner > .tool.peer:first-child {
    margin-top: 0;
  }
  .tool.peer .title {
    max-width: 45%;
    color: var(--text-2);
  }
  /* Where the row is narrow the text gives way first, then the name: what kind it is stays to read. */
  .peer .peer-label {
    flex: none;
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-2);
  }
  .peer .peer-label + .note {
    margin-left: calc(-2 * var(--px));
  }
  .peer .note code {
    font-family: var(--mono);
    font-size: calc(11 * var(--px));
  }
  .tool.peer.waits :is(.status, .peer-label) {
    color: var(--wait);
  }
  .tool.peer.failed .peer-label {
    color: var(--fail);
  }
  .tool.peer.queued .status {
    color: var(--text-4);
  }
  .peer .tool-box .section > .label {
    flex-wrap: wrap;
    padding-right: 0;
  }
  .tool-box .box-button {
    white-space: nowrap;
  }
  .peer .tool-box .section > .body .markdown-body {
    font-size: calc(13 * var(--px));
  }
  .tool-box .box-button[aria-pressed="true"] {
    color: var(--text);
    background: var(--select);
  }
  .tool-box .box-button:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
  }
  .tool-box {
    margin: calc(4 * var(--px)) 0 calc(8 * var(--px)) calc(19 * var(--px));
    padding: calc(8 * var(--px)) calc(10 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(6 * var(--px));
    background: var(--panel);
    display: flex;
    flex-direction: column;
    gap: calc(4 * var(--px));
    min-width: 0;
  }
  .tool-box .label {
    font-size: calc(10 * var(--px));
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-4);
    user-select: none;
  }
  .tool-box .label:not(:first-child) {
    margin-top: calc(4 * var(--px));
  }
  .tool-box .markdown-viewer .markdown-body pre {
    margin: 0;
    padding: 0;
    max-height: 24em;
    overflow: auto;
    background: transparent;
    border: 0;
    border-radius: 0;
    font-size: calc(11.5 * var(--px));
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
    right: calc(12 * var(--px));
    /* Small enough for a single line of code, so it never reaches the next section. */
    top: 0;
    padding: calc(2 * var(--px)) calc(4 * var(--px));
    border-radius: calc(4 * var(--px));
  }
  .tool-box .markdown-body .copy-button svg {
    width: calc(12 * var(--px));
    height: calc(12 * var(--px));
  }
  .tool-box .section > .label {
    padding-right: calc(10 * var(--px));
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
    gap: calc(8 * var(--px));
  }
  .tool-box .section > .label > span {
    flex: 1;
    min-width: 0;
  }
  .tool-box :is(.wrap-toggle, .box-button) {
    display: inline-flex;
    align-items: center;
    gap: calc(3 * var(--px));
    padding: 1px calc(5 * var(--px));
    border: 1px solid var(--line);
    border-radius: calc(4 * var(--px));
    background: transparent;
    font-size: calc(10 * var(--px));
    letter-spacing: 0;
    text-transform: none;
    color: var(--text-3);
    cursor: pointer;
  }
  .tool-box :is(.wrap-toggle, .box-button):hover {
    color: var(--text);
    background: var(--raised);
  }
  /* A tool's output shown one of several ways: the ways, as tabs, above it. */
  .tool-box .view-switch {
    display: inline-flex;
    margin-bottom: calc(6 * var(--px));
    border: 1px solid var(--line);
    border-radius: calc(5 * var(--px));
    overflow: hidden;
  }
  .tool-box .view-switch button {
    padding: calc(2 * var(--px)) calc(9 * var(--px));
    border: 0;
    background: transparent;
    color: var(--text-3);
    font: inherit;
    font-size: calc(11 * var(--px));
    cursor: pointer;
  }
  .tool-box .view-switch button + button {
    border-left: 1px solid var(--line);
  }
  .tool-box .view-switch button:hover {
    color: var(--text);
    background: var(--raised);
  }
  .tool-box .view-switch button.on {
    color: var(--text);
    background: var(--raised);
    font-weight: 600;
  }
  /* A file the agent read that is an image: large enough to see what it shows. */
  .tool-box .file-images .image-thumb img {
    max-width: calc(480 * var(--px));
    max-height: calc(320 * var(--px));
  }
  .tool-box .section + .section {
    margin-top: calc(4 * var(--px));
  }
  .tool.failed .tool-box .output pre {
    color: var(--fail);
  }
  .tool-box .path {
    overflow-wrap: anywhere;
    font-family: var(--mono);
    font-size: calc(11 * var(--px));
    color: var(--text-2);
  }
  /* Labelled rows: a call's path, pattern or URL, one short value each. */
  .tool-box .fields {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 1px calc(12 * var(--px));
    margin: 0;
    font-size: calc(12 * var(--px));
  }
  .tool-box .fields dt {
    font-family: var(--mono);
    font-size: calc(11 * var(--px));
    line-height: calc(18 * var(--px));
    color: var(--text-3);
  }
  .tool-box .fields dd {
    margin: 0;
    line-height: calc(18 * var(--px));
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    color: var(--text);
  }
  .tool-box .fields dd.path,
  .tool-box .fields dd.code,
  .tool-box .fields dd.url {
    font-family: var(--mono);
    font-size: calc(11.5 * var(--px));
  }
  .tool-box .fields dd.code {
    color: var(--shell);
  }
  .tool-box .terminal {
    margin: 0;
    max-height: 24em;
    overflow: auto;
    font-family: var(--mono);
    font-size: calc(11.5 * var(--px));
    white-space: pre-wrap;
    color: var(--text);
  }

  /* The agent's own machinery: one quiet line each; a run of calls folded into one. */
  .quiet {
    padding-top: 0;
    padding-bottom: 0;
    display: flex;
    align-items: center;
    gap: calc(5 * var(--px));
    font-family: var(--mono);
    font-size: calc(11 * var(--px));
    color: var(--text-4);
    user-select: none;
  }

  /* Where a turn begins, and how it went. */
  .turn {
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    padding-top: 0;
    padding-bottom: 0;
    margin: calc(4 * var(--px)) 0 calc(2 * var(--px));
    font-size: calc(10.5 * var(--px));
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
    color: var(--text-3);
  }
  .turn-end {
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    margin: calc(6 * var(--px)) 0 0;
    padding-top: calc(2 * var(--px));
    padding-bottom: calc(2 * var(--px));
    font-size: calc(11 * var(--px));
    color: var(--text-4);
    font-variant-numeric: tabular-nums;
    user-select: none;
  }
  .turn-end .sep {
    opacity: 0.6;
  }
  .turn-end .took {
    color: var(--text-3);
  }
  /* A failed turn's line opens its error's details, as a tool's row opens its box. */
  details.turn {
    display: block;
  }
  details.turn > summary {
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    cursor: pointer;
    list-style: none;
    border-radius: calc(4 * var(--px));
  }
  details.turn > summary::-webkit-details-marker {
    display: none;
  }
  details.turn > summary:hover .why {
    text-decoration: underline;
  }
  details.turn .why {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .turn .chevron,
  .error-switch .chevron {
    transition: transform 0.12s;
  }
  details.turn[open] > summary .chevron,
  .error-switch[aria-expanded="true"] .chevron {
    transform: rotate(90deg);
  }
  /* What an error said, whole: read and copied like a tool's output. */
  .error-box {
    font-size: calc(12 * var(--px));
    color: var(--text-2);
    user-select: text;
  }
  details.turn > .error-box {
    margin-left: calc(18 * var(--px));
  }
  .error-switch {
    display: inline-flex;
    align-items: center;
    gap: calc(2 * var(--px));
    padding: 0 calc(6 * var(--px)) 0 calc(2 * var(--px));
    border: 0;
    background: transparent;
    font-size: calc(11 * var(--px));
    color: var(--text-3);
    cursor: pointer;
  }
  .error-switch:hover {
    color: var(--text-2);
  }
  .dots {
    display: inline-flex;
    gap: calc(2 * var(--px));
    color: var(--run);
  }
  .dots span {
    width: calc(3 * var(--px));
    height: calc(3 * var(--px));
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
    color: var(--text);
    animation: glow 0.8s ease-in-out infinite alternate;
  }
  /* Takes the very place of a tool's row, its chevron's width left free, so the row that comes next moves nothing. */
  .activity {
    border-block: 1px solid transparent;
    padding: 1px calc(28 * var(--px)) 1px calc(10 * var(--px));
    user-select: none;
  }
  .activity .status {
    color: var(--run);
  }
  .activity .status svg {
    animation: spin 1s linear infinite;
  }
  /* Where the conversation's earlier history stands, above its first row. */
  .earlier {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: calc(6 * var(--px));
    padding: calc(6 * var(--px)) calc(10 * var(--px));
    color: var(--text-3);
    font-size: calc(11.5 * var(--px));
    user-select: none;
  }
  .earlier svg {
    flex: none;
    color: var(--run);
    animation: spin 1s linear infinite;
  }
  .unsent.earlier-error {
    margin-bottom: calc(12 * var(--px));
  }

  /* A notice and a compaction: lines of the session, not of the conversation. */
  /* A notice is a row: a warning asks nothing of the user, so only an error, which ended something, is coloured. */
  .part.row.notice {
    align-items: flex-start;
  }
  .notice > :is(.status, .kind) {
    height: 1lh;
  }
  .notice .title {
    flex: none;
    max-width: 60%;
    color: var(--text-2);
  }
  /* Read whole: a description is how to recover, so it wraps rather than being cut off. */
  .row.notice .note {
    overflow: visible;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .notice.error :is(.kind, .title) {
    color: var(--fail);
  }
  .compaction {
    font-size: calc(11.5 * var(--px));
    color: var(--text-4);
  }
  .compaction > summary {
    display: flex;
    align-items: center;
    gap: calc(8 * var(--px));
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
    margin: calc(4 * var(--px)) 0 calc(6 * var(--px));
    padding: calc(6 * var(--px)) calc(10 * var(--px));
    border-left: calc(2 * var(--px)) solid var(--line-strong);
  }
  /* A finished compaction holds what it folded in its own line, which opens on it. */
  .compaction.folded {
    margin: calc(6 * var(--px)) 0 calc(10 * var(--px));
  }
  .compaction.folded > summary {
    gap: calc(6 * var(--px));
    padding: calc(4 * var(--px)) 0;
    border-radius: calc(4 * var(--px));
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .compaction.folded > summary::before,
  .compaction.folded > summary::after {
    margin: 0 calc(4 * var(--px));
  }
  .compaction.folded > summary:hover {
    color: var(--text-2);
  }
  .compaction.folded > summary:hover::before,
  .compaction.folded > summary:hover::after {
    border-top-color: var(--line-strong);
  }
  .compaction.folded > summary:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: calc(2 * var(--px));
  }
  .compaction.folded .sep {
    opacity: 0.6;
  }
  .compaction.folded .chevron {
    display: inline-flex;
    transition: transform 0.15s ease-out;
  }
  .compaction.folded[open] .chevron {
    transform: rotate(90deg);
  }
  /*
   * Opened, what the line holds hangs under it behind one rule that ends where
   * it ends: the past as it was, dimmed, then the summary the agent carried
   * forward, after a divider drawn as the compaction's own line, in a panel of
   * its own. Below the rule, the live conversation resumes.
   */
  .compaction.folded .folded-body {
    margin: calc(2 * var(--px)) 0 calc(4 * var(--px)) calc(6 * var(--px));
    padding: calc(2 * var(--px)) 0 calc(2 * var(--px)) calc(12 * var(--px));
    border-left: 1px solid var(--line-strong);
    font-size: calc(13 * var(--px));
    color: var(--text);
  }
  .compaction.folded .history {
    margin: calc(4 * var(--px)) 0;
    opacity: 0.62;
  }
  .compaction.folded .summary-rule {
    display: flex;
    align-items: center;
    gap: calc(8 * var(--px));
    margin: calc(10 * var(--px)) 0 calc(6 * var(--px));
    font-size: calc(11.5 * var(--px));
    color: var(--text-3);
    white-space: nowrap;
  }
  .compaction.folded .summary-rule::before,
  .compaction.folded .summary-rule::after {
    content: "";
    flex: 1;
    border-top: 1px solid var(--line);
  }
  .compaction.folded .summary {
    margin: 0;
    padding: calc(8 * var(--px)) calc(12 * var(--px));
    border: 1px solid var(--line);
    border-radius: calc(8 * var(--px));
    background: var(--panel);
    font-size: calc(12.5 * var(--px));
    line-height: 1.6;
    color: var(--text-2);
  }
  /* A compaction under way: the line it will leave, glowing and dimming. */
  .compacting {
    display: flex;
    align-items: center;
    gap: calc(10 * var(--px));
    margin: calc(10 * var(--px));
    font-size: calc(12 * var(--px));
    color: var(--text-3);
    user-select: none;
  }
  .compacting::before,
  .compacting::after {
    content: "";
    flex: 1;
    height: 1px;
    background: linear-gradient(90deg, var(--line) 0%, var(--run) 50%, var(--line) 100%);
    animation: glow 0.8s ease-in-out infinite alternate;
  }
  .compacting .label {
    display: inline-flex;
    align-items: center;
    gap: calc(6 * var(--px));
  }
  .compacting .icon {
    color: var(--run);
  }

  /* An ask: headed by what it asks, answered by its buttons. */
  .ask {
    margin: calc(8 * var(--px)) 0;
    padding: calc(8 * var(--px)) calc(10 * var(--px));
    border: 1px solid var(--line);
    border-radius: calc(6 * var(--px));
    display: flex;
    flex-direction: column;
    gap: calc(6 * var(--px));
  }
  .ask.open {
    background: var(--wait-tint-soft);
    border-color: var(--wait);
  }
  .ask-head {
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    min-width: 0;
    font-size: calc(12.5 * var(--px));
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
    font-size: calc(12.5 * var(--px));
    color: var(--text-2);
  }
  .ask-line {
    margin: 0;
    padding: calc(4 * var(--px)) calc(8 * var(--px));
    max-height: 12em;
    overflow: auto;
    border-radius: calc(4 * var(--px));
    background: var(--raised);
    font-family: var(--mono);
    font-size: calc(11.5 * var(--px));
    white-space: pre-wrap;
    word-break: break-word;
  }
  .ask-line .cwd {
    color: var(--text-4);
  }
  .ask-answers {
    display: flex;
    flex-wrap: wrap;
    gap: calc(6 * var(--px));
  }
  .ask-answer {
    display: inline-flex;
    align-items: center;
    gap: calc(6 * var(--px));
    height: calc(24 * var(--px));
    padding: 0 calc(10 * var(--px)) 0 calc(4 * var(--px));
    border: 1px solid var(--wait);
    border-radius: calc(4 * var(--px));
    background: var(--panel);
    font-size: calc(12 * var(--px));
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
    padding: 0 calc(10 * var(--px));
    background: var(--wait);
    color: var(--ground);
    font-weight: 500;
  }
  .ask-answer kbd {
    min-width: calc(16 * var(--px));
    padding: 0 calc(4 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(3 * var(--px));
    font-family: var(--mono);
    font-size: calc(10.5 * var(--px));
    line-height: calc(16 * var(--px));
    text-align: center;
    color: var(--text-3);
    background: var(--ground);
  }
  .ask-answered {
    font-size: calc(12 * var(--px));
    color: var(--text-3);
  }

  /* A class that lays an element out would otherwise show it again: the browser's own
     rule for hidden is weaker than any class. The composer waits hidden this way, its
     draft kept, while an open ask takes its place. */
  [hidden] {
    display: none !important;
  }
  /* The same card as the composer whose place it takes. */
  .asking {
    flex: none;
    margin: 0 calc(14 * var(--px)) calc(14 * var(--px));
    padding: calc(12 * var(--px)) calc(14 * var(--px));
    border-radius: calc(12 * var(--px));
    outline: none;
  }
  .asking:focus-visible {
    box-shadow: 0 0 0 calc(2 * var(--px)) var(--wait-tint);
  }
  .asking .ask-head .pager {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: calc(4 * var(--px));
    font-size: calc(11.5 * var(--px));
    color: var(--text-3);
    white-space: nowrap;
  }
  .asking .pager button {
    display: inline-flex;
    padding: calc(2 * var(--px));
    border: 0;
    border-radius: calc(3 * var(--px));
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
    height: calc(26 * var(--px));
    padding: 0 calc(8 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(4 * var(--px));
    background: var(--ground);
    color: var(--text);
    font: inherit;
    font-size: calc(12.5 * var(--px));
  }
  .ask-reason:focus {
    outline: none;
    border-color: var(--wait);
  }
  /* The open ask's frame is yellow already: only the answer Enter takes is filled,
     the rest tinted or bare, and their key hints and the reason drop their frames. */
  .asking .ask-answer {
    border-color: transparent;
    background: var(--wait-tint);
  }
  .asking .ask-answer:hover {
    background: color-mix(in srgb, var(--wait) 28%, transparent);
  }
  .asking .ask-answer.default {
    border-color: transparent;
    background: var(--wait);
    color: var(--ground);
    font-weight: 500;
  }
  .asking .ask-answer.default:hover {
    background: color-mix(in srgb, var(--wait) 85%, var(--text));
  }
  .asking .ask-answer.reject {
    background: transparent;
    color: var(--text-2);
  }
  .asking .ask-answer.reject:hover {
    background: var(--select);
    color: var(--text);
  }
  .asking .ask-answer kbd {
    border: 0;
    background: color-mix(in srgb, currentColor 12%, transparent);
    color: inherit;
    opacity: 0.75;
  }
  .asking .ask-reason {
    border-color: transparent;
    background: color-mix(in srgb, var(--text) 5%, transparent);
  }
  .asking .ask-reason:focus {
    border-color: var(--wait);
  }
  /* An open ask's fields drop their frames as its reason does, and take the yellow of waiting on the user. */
  .asking :is(.form input[type="text"], .form input[type="number"], .form select, .signin-key input) {
    border-color: transparent;
    background: color-mix(in srgb, var(--text) 5%, transparent);
  }
  .asking :is(.form input, .form select, .signin-key input):focus {
    border-color: var(--wait);
  }
  .asking :is(input[type="checkbox"], input[type="radio"]) {
    accent-color: var(--wait);
  }
  .asking .ask-answer:focus-visible {
    outline: calc(2 * var(--px)) solid var(--wait);
    outline-offset: 1px;
  }
  .ask-foot,
  .ask-waiting {
    display: flex;
    align-items: center;
    gap: calc(8 * var(--px));
    font-size: calc(11.5 * var(--px));
    color: var(--text-3);
  }
  .ask-foot {
    flex-wrap: wrap;
  }
  .ask-foot .hint {
    flex: 1 1 auto;
  }
  .ask-foot kbd {
    font-family: var(--mono);
    font-size: calc(10.5 * var(--px));
  }
  .ask-waiting {
    flex: none;
    margin: 0 calc(16 * var(--px)) calc(6 * var(--px));
    color: var(--wait);
  }
  .link {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--run);
    font-size: calc(11.5 * var(--px));
    cursor: pointer;
  }
  .link:hover {
    text-decoration: underline;
  }

  /* A reply's metadata, such as its turn's thinking tokens: small, faint, out of the way. */
  .reply-meta {
    margin-top: calc(2 * var(--px));
    text-align: right;
    font-size: calc(10.5 * var(--px));
    line-height: 1.4;
    color: var(--text-4);
    user-select: none;
  }

  /* Sign-in: the key a method asks for, why it failed, and the prompt to send again once signed in. */
  .signin-key {
    display: flex;
    flex-direction: column;
    gap: calc(6 * var(--px));
  }
  .signin-key input {
    width: 100%;
    max-width: calc(360 * var(--px));
    height: calc(24 * var(--px));
    padding: 0 calc(6 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(4 * var(--px));
    background: var(--panel);
    color: var(--text);
    font: inherit;
  }
  .signin-key input:focus {
    outline: none;
    border-color: var(--run);
  }
  .signin-error {
    display: flex;
    align-items: center;
    gap: calc(4 * var(--px));
    font-size: calc(12 * var(--px));
    color: var(--fail);
  }
  /* Paths the host can open: links only when it can, and only under the pointer. */
  a.loc,
  a.ref {
    color: inherit;
    text-decoration: none;
    border-radius: calc(2 * var(--px));
  }
  /* In a sentence nothing but its look tells a path that opens from one that does not. */
  .markdown-body :is(a.loc, a.ref) {
    color: inherit;
    text-decoration: underline dotted;
  }
  a.loc:is(:hover, :focus-visible),
  .markdown-body :is(a.loc, a.ref):is(:hover, :focus-visible) {
    color: var(--run);
    text-decoration: underline;
    outline: none;
  }
  /* The files a clicked path may name, and the note that it names none: drawn at the path. */
  .file-menu,
  .unfound {
    position: absolute;
    z-index: 5;
    max-width: min(calc(360 * var(--px)), calc(100% - calc(16 * var(--px))));
    border: 1px solid var(--line-strong);
    border-radius: calc(8 * var(--px));
    background: var(--panel);
    box-shadow: 0 calc(8 * var(--px)) calc(24 * var(--px)) var(--shadow);
    font-size: calc(12 * var(--px));
  }
  .file-menu {
    display: flex;
    flex-direction: column;
    padding: calc(4 * var(--px));
    max-height: 40vh;
    overflow: auto;
  }
  .file-menu-head {
    padding: calc(4 * var(--px)) calc(8 * var(--px));
    color: var(--text-3);
  }
  .file-menu-head code {
    font-family: var(--mono);
  }
  .file-menu-item {
    display: flex;
    gap: calc(8 * var(--px));
    align-items: center;
    padding: calc(4 * var(--px)) calc(8 * var(--px));
    border: 0;
    border-radius: calc(6 * var(--px));
    background: transparent;
    color: var(--text);
    font-family: var(--mono);
    font-size: calc(12 * var(--px));
    text-align: left;
    cursor: pointer;
  }
  .file-menu-item span:last-child {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .file-menu-item .icon {
    color: var(--text-4);
  }
  .file-menu-item:hover {
    background: var(--select);
  }
  .file-menu-item:focus-visible,
  .file-menu-item:focus {
    outline: none;
    background: var(--run-tint);
    color: var(--run);
  }
  .unfound {
    padding: calc(6 * var(--px)) calc(10 * var(--px));
    color: var(--text-2);
    pointer-events: none;
  }
  :host([data-can-open]) .message.agent .markdown-body code.loc-code {
    cursor: pointer;
    text-decoration: underline dotted;
  }

  /* An ask's trace in the transcript: where it waits, then how it was answered. */
  /* How an ask stands, at the right of its row where a tool's row says how long it took. */
  :is(.row, .tool > summary) > :is(.waiting, .ask-state) {
    flex: 0 1 auto;
    text-align: right;
    line-height: 1.2;
    font-size: calc(11.5 * var(--px));
    color: var(--text-4);
  }
  :is(.row, .tool > summary) > .waiting {
    color: var(--wait);
  }
  .ask-record .title {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 60%;
    color: var(--text-2);
  }
  .ask-record.running .status {
    color: var(--run);
  }
  .ask-record.running .status svg {
    animation: spin 1s linear infinite;
  }
  .form {
    display: grid;
    grid-template-columns: fit-content(40%) minmax(0, 1fr);
    gap: calc(6 * var(--px)) calc(12 * var(--px));
    align-items: start;
    font-size: calc(12.5 * var(--px));
  }
  .form label {
    padding-top: calc(3 * var(--px));
    color: var(--text-2);
  }
  .form > label {
    min-width: calc(110 * var(--px));
    overflow-wrap: anywhere;
  }
  .form label .required {
    color: var(--wait);
  }
  .form .field {
    display: flex;
    flex-direction: column;
    gap: calc(2 * var(--px));
    min-width: 0;
  }
  .form .hint {
    font-size: calc(11 * var(--px));
    color: var(--text-4);
  }
  .form input[type="text"],
  .form input[type="number"],
  .form select {
    width: 100%;
    max-width: calc(360 * var(--px));
    height: calc(24 * var(--px));
    padding: 0 calc(6 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(4 * var(--px));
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
    gap: calc(4 * var(--px)) calc(12 * var(--px));
    padding-top: calc(3 * var(--px));
  }
  .form .choices label,
  .form .check {
    display: inline-flex;
    align-items: center;
    gap: calc(4 * var(--px));
    padding: 0;
    color: var(--text);
  }
  /* An answered form, laid out as it was asked but drawn, not editable: muted marks and values, no accent. */
  .form.answers {
    padding: calc(8 * var(--px)) calc(10 * var(--px));
  }
  .form.answers .answer-label {
    padding-top: calc(1 * var(--px));
    min-width: calc(110 * var(--px));
    color: var(--text-3);
    overflow-wrap: anywhere;
  }
  .form.answers .question {
    color: var(--text);
    white-space: pre-wrap;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .form.answers .choices {
    flex-direction: column;
    gap: calc(2 * var(--px));
    padding-top: calc(2 * var(--px));
  }
  .form.answers .ro-choice {
    display: inline-flex;
    align-items: center;
    gap: calc(6 * var(--px));
    color: var(--text-4);
  }
  .form.answers .ro-choice.chosen {
    color: var(--text-2);
  }
  .form.answers .ro-mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: calc(12 * var(--px));
    height: calc(12 * var(--px));
    border: 1px solid var(--line-strong);
    color: var(--ground);
  }
  .form.answers .ro-mark.check {
    border-radius: calc(3 * var(--px));
  }
  .form.answers .ro-mark.radio {
    border-radius: 999px;
  }
  .form.answers .chosen .ro-mark.check {
    border-color: var(--text-3);
    background: var(--text-3);
  }
  .form.answers .chosen .ro-mark.radio {
    border-color: var(--text-3);
  }
  .form.answers .ro-mark .dot {
    width: calc(6 * var(--px));
    height: calc(6 * var(--px));
    border-radius: 999px;
    background: var(--text-3);
  }
  .form.answers .choices .hint {
    margin-left: calc(2 * var(--px));
    color: var(--text-4);
  }
  .form.answers .ro-value {
    display: inline-flex;
    align-items: center;
    gap: calc(6 * var(--px));
    align-self: flex-start;
    max-width: 100%;
    padding: calc(2 * var(--px)) calc(8 * var(--px));
    border: 1px dashed var(--line-strong);
    border-radius: calc(4 * var(--px));
    color: var(--text-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .form.answers .ro-value.empty {
    color: var(--text-4);
    font-style: italic;
  }
  .form.answers .ro-value.select svg {
    transform: rotate(90deg);
    color: var(--text-4);
  }
  .form.answers .written {
    display: inline-flex;
    align-items: center;
    gap: calc(4 * var(--px));
    color: var(--text-2);
  }
  .form.answers .outcome {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    justify-self: start;
    gap: calc(4 * var(--px));
    margin-top: calc(4 * var(--px));
    padding: calc(1 * var(--px)) calc(8 * var(--px));
    border: 1px solid var(--line);
    border-radius: 999px;
    color: var(--text-3);
    font-size: calc(11.5 * var(--px));
  }

  /*
   * A subagent, a row on the tool rows' grid: its mark, a robot, its name and
   * task, its steps counted at the right. Under it, behind a thin rule, its
   * latest steps while it runs; once done, the row alone.
   */
  .subagent-head {
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    width: calc(100% + 8 * var(--px));
    min-width: 0;
    margin: 0 calc(-4 * var(--px));
    padding: 1px calc(4 * var(--px));
    border: 0;
    border-radius: calc(4 * var(--px));
    background: none;
    color: var(--text-3);
    font: inherit;
    font-size: calc(12 * var(--px));
    text-align: left;
    cursor: pointer;
    user-select: none;
  }
  .subagent-head:hover {
    background: var(--raised);
  }
  .subagent-head:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: calc(-2 * var(--px));
  }
  .subagent-head :is(.status, .kind) {
    flex: none;
    justify-content: center;
    width: calc(16 * var(--px));
  }
  .subagent-head .status {
    color: var(--done);
  }
  .subagent.running .subagent-head .status {
    color: var(--run);
  }
  .subagent.running .subagent-head .status svg {
    animation: spin 1s linear infinite;
  }
  .subagent.failed .subagent-head .status {
    color: var(--fail);
  }
  .subagent.ended .subagent-head .status {
    color: var(--text-4);
  }
  .subagent-head :is(.kind, .chevron) {
    color: var(--text-4);
  }
  .subagent-head .name {
    flex: none;
    max-width: 30%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--text-2);
  }
  .subagent-head .description {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-3);
  }
  /* At work, both are as bright as any running title, and dim as it does. */
  .subagent-head .shimmer {
    color: var(--text);
  }
  .subagent-head .count {
    flex: none;
    margin-left: auto;
    font-size: calc(11 * var(--px));
    font-variant-numeric: tabular-nums;
    color: var(--text-4);
  }
  .subagent-head .duration {
    flex: none;
    min-width: 4.5ch;
    text-align: right;
    font-size: calc(11 * var(--px));
    font-variant-numeric: tabular-nums;
    color: var(--text-4);
  }
  .subagent-steps {
    margin: calc(1 * var(--px)) 0 calc(4 * var(--px)) calc(7.5 * var(--px));
    padding-left: calc(14.5 * var(--px));
    border-left: 1px solid var(--line);
    display: flex;
    flex-direction: column;
  }
  .subagent-steps > .part {
    padding-left: 0;
    padding-right: 0;
  }
  .subagent-more {
    align-self: flex-start;
    padding: 1px calc(4 * var(--px)) 1px calc(22 * var(--px));
    border: 0;
    border-radius: calc(4 * var(--px));
    background: none;
    color: var(--text-4);
    font: inherit;
    font-size: calc(11 * var(--px));
    cursor: pointer;
  }
  .subagent-more:hover {
    background: var(--raised);
    color: var(--text-3);
  }
  /*
   * A subagent's sheet: its own transcript laid over the conversation, which
   * stays in sight above and around it, dimmed, and takes no pointer.
   */
  .parts-wrap:has(> .agent-view) > .parts {
    opacity: 0.32;
    filter: saturate(0.6);
    pointer-events: none;
  }
  .parts-wrap:has(> .agent-view) > .jump-latest {
    display: none;
  }
  .agent-view {
    position: absolute;
    inset: calc(34 * var(--px)) calc(10 * var(--px)) 0;
    z-index: 3;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    border: 1px solid var(--line-strong);
    border-bottom: 0;
    border-radius: calc(10 * var(--px)) calc(10 * var(--px)) 0 0;
    overflow: hidden;
    background: var(--ground);
    box-shadow: 0 calc(-10 * var(--px)) calc(28 * var(--px)) rgb(0 0 0 / 0.28);
  }
  .view-head {
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    min-width: 0;
    padding: calc(6 * var(--px)) calc(20 * var(--px)) calc(6 * var(--px)) calc(8 * var(--px));
    border-bottom: 1px solid var(--line);
    background: var(--panel);
    font-size: calc(12.5 * var(--px));
  }
  .view-back {
    display: inline-flex;
    align-items: center;
    gap: calc(2 * var(--px));
    flex: none;
    height: calc(24 * var(--px));
    margin-right: calc(4 * var(--px));
    padding: 0 calc(8 * var(--px)) 0 calc(4 * var(--px));
    border: 0;
    border-right: 1px solid var(--line);
    border-radius: calc(5 * var(--px)) 0 0 calc(5 * var(--px));
    background: none;
    color: var(--text-2);
    font: inherit;
    font-size: calc(12 * var(--px));
    cursor: pointer;
  }
  .view-back:hover {
    background: var(--select);
    color: var(--text);
  }
  .view-back:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: calc(-2 * var(--px));
  }
  .view-head > :is(.status, .kind) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: calc(16 * var(--px));
  }
  .view-head > .status {
    color: var(--done);
  }
  .agent-view.running .view-head > .status {
    color: var(--run);
  }
  .agent-view.running .view-head > .status svg {
    animation: spin 1s linear infinite;
  }
  .agent-view.failed .view-head > .status {
    color: var(--fail);
  }
  .agent-view.ended .view-head > .status {
    color: var(--text-4);
  }
  .view-head > .kind {
    color: var(--text-4);
  }
  .view-name {
    flex: none;
    font-weight: 600;
    color: var(--text);
  }
  .view-desc {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-3);
  }
  .view-count {
    flex: none;
    font-size: calc(11 * var(--px));
    font-variant-numeric: tabular-nums;
    color: var(--text-4);
  }
  .view-state {
    flex: none;
    font-size: calc(11.5 * var(--px));
    color: var(--text-3);
  }
  .view-state.running {
    color: var(--run);
  }
  .view-state.failed {
    color: var(--fail);
  }
  .view-body {
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    padding: calc(12 * var(--px)) calc(20 * var(--px)) calc(16 * var(--px));
  }

  /* Under the transcript: the work running in the background, and the plan. */
  .foot {
    flex: none;
    padding: 0 calc(20 * var(--px)) calc(6 * var(--px));
    display: flex;
    flex-direction: column;
    gap: calc(2 * var(--px));
  }
  .foot:empty {
    display: none;
  }
  .plan {
    border-top: 1px solid var(--line);
    padding-top: calc(6 * var(--px));
    font-size: calc(12 * var(--px));
    color: var(--text-2);
  }
  .plan-head {
    display: flex;
    align-items: center;
    gap: calc(5 * var(--px));
    font-size: calc(10.5 * var(--px));
    color: var(--text-4);
    user-select: none;
  }
  .plan .item {
    display: flex;
    gap: calc(6 * var(--px));
    padding-left: calc(2 * var(--px));
  }
  .plan .item .mark {
    flex: none;
    display: inline-flex;
    align-items: center;
    width: calc(12 * var(--px));
    height: 1.5em;
    color: var(--text-4);
  }
  .plan .item.doing .mark {
    color: var(--run);
  }
  .plan .item.doing .mark svg {
    animation: spin 1s linear infinite;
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
  /*
   * The work running in the background, over the composer where the plan
   * sits: a quiet title, then a line each, flush with the composer's edge.
   * Five lines at most; past that the list scrolls inside, its lower edge
   * fading while more lies below, as a long draft's does.
   */
  .bg-head {
    display: block;
    margin: 0 calc(-4 * var(--px));
    padding: calc(6 * var(--px)) calc(4 * var(--px)) calc(2 * var(--px));
    border-top: 1px solid var(--line);
    font-size: calc(10.5 * var(--px));
    font-weight: 600;
    line-height: 1.4;
    letter-spacing: 0.01em;
    color: var(--text-4);
    user-select: none;
  }
  .bg-list {
    display: flex;
    flex-direction: column;
    margin: 0 calc(-4 * var(--px));
    max-height: calc(5 * 22 * var(--px) + 4 * var(--px));
    overflow-x: hidden;
    overflow-y: auto;
  }
  .bg-list.many.below {
    -webkit-mask: linear-gradient(#000 calc(100% - 22 * var(--px)), transparent);
    mask: linear-gradient(#000 calc(100% - 22 * var(--px)), transparent);
  }
  .bg-line {
    flex: none;
    min-width: 0;
  }
  .bg-item {
    display: flex;
    flex: none;
    align-items: center;
    gap: calc(6 * var(--px));
    min-width: 0;
    width: 100%;
    height: calc(22 * var(--px));
    padding: 1px calc(4 * var(--px));
    border: 0;
    border-radius: calc(4 * var(--px));
    background: none;
    color: var(--text-3);
    font: inherit;
    font-size: calc(12 * var(--px));
    text-align: left;
    cursor: pointer;
  }
  .bg-item:hover {
    background: var(--raised);
  }
  /* Work the Chat has no view of: listed, but nothing to open. */
  .bg-item.other {
    cursor: default;
  }
  .bg-item.other:hover {
    background: none;
  }
  .bg-item:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: calc(-2 * var(--px));
  }
  /* The line whose work is open over the conversation. */
  .bg-item.current {
    background: var(--select);
  }
  .bg-item :is(.status, .kind) {
    flex: none;
    display: inline-flex;
    justify-content: center;
    width: calc(16 * var(--px));
  }
  .bg-item .status {
    color: var(--done);
  }
  .bg-item.running .status {
    color: var(--run);
  }
  .bg-item.running .status svg {
    animation: spin 1s linear infinite;
  }
  .bg-item.failed .status {
    color: var(--fail);
  }
  .bg-item.ended .status {
    color: var(--text-4);
  }
  .bg-item :is(.kind, .chevron) {
    display: inline-flex;
    color: var(--text-4);
  }
  .bg-name {
    flex: none;
    max-width: 45%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--text-2);
  }
  .bg-item.current .bg-name {
    color: var(--text);
  }
  .bg-item:not(.running) .bg-name {
    color: var(--text-3);
  }
  :is(.bg-name, .bg-now, .bg-done-name) code {
    font-family: var(--mono);
    font-size: calc(11.5 * var(--px));
    font-weight: 400;
    color: var(--coord);
  }
  .bg-now {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Glows as a running step's title does in the conversation, so work going on looks one way. */
  .bg-item.running .bg-now {
    color: var(--text);
    animation: glow 0.8s ease-in-out infinite alternate;
  }
  .bg-item.running .bg-now code {
    color: inherit;
  }
  .bg-item .duration {
    flex: none;
    min-width: 4.5ch;
    text-align: right;
    font-size: calc(11 * var(--px));
    font-variant-numeric: tabular-nums;
    color: var(--text-4);
  }
  /* A finished line dims before it leaves the list. */
  .bg-item.leaving {
    animation: leave 0.4s ease 4s forwards;
  }
  @keyframes leave {
    to {
      opacity: 0.35;
    }
  }
  /* Where background work finished: a quiet line that opens what it did. */
  .part.row.bg-done {
    display: flex;
    align-items: center;
    gap: calc(6 * var(--px));
    width: calc(100% - 12 * var(--px));
    margin: calc(6 * var(--px)) calc(6 * var(--px)) 0;
    padding: 1px calc(4 * var(--px));
    border: 0;
    border-radius: calc(4 * var(--px));
    background: none;
    font: inherit;
    font-size: calc(11 * var(--px));
    color: var(--text-4);
    text-align: left;
    cursor: pointer;
  }
  .part.row.bg-done:hover {
    background: var(--raised);
  }
  .part.row.bg-done:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: calc(-2 * var(--px));
  }
  .bg-done .sep {
    opacity: 0.6;
  }
  /* One line whatever its width: the name gives way, cut short, and how it ended stays whole. */
  .bg-done > span {
    flex: none;
    white-space: nowrap;
  }
  .bg-done > .bg-done-name {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bg-done-name {
    font-weight: 600;
    color: var(--text-3);
  }
  .bg-done:hover .bg-done-name {
    text-decoration: underline;
  }
  .bg-done .chevron {
    display: inline-flex;
    margin-left: auto;
    color: var(--text-4);
  }
  /* A subagent the agent lists as running in the background, outside the turn. */
  .subagent-head .where {
    flex: none;
    padding: 0 calc(5 * var(--px));
    border: 1px solid color-mix(in srgb, var(--run) 40%, transparent);
    border-radius: calc(4 * var(--px));
    color: var(--run);
    font-size: calc(10 * var(--px));
    line-height: 1.5;
  }
  /* A shell's sheet: its output in the monospace face. */
  .view-name code {
    font-family: var(--mono);
    font-size: calc(12 * var(--px));
    color: var(--coord);
  }
  .view-output {
    margin: 0;
    padding: calc(10 * var(--px)) calc(12 * var(--px));
    border: 1px solid var(--line);
    border-radius: calc(6 * var(--px));
    background: var(--panel);
    font: calc(11.5 * var(--px)) / 1.55 var(--mono);
    color: var(--text-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .view-output .out-cmd {
    font-weight: 600;
    color: var(--text);
  }
  /* Where a prompt is written. */
  .composer {
    flex: none;
    margin: 0 calc(14 * var(--px)) calc(14 * var(--px));
    background: var(--raised);
    border: 1px solid var(--line-strong);
    border-radius: calc(12 * var(--px));
    box-shadow: 0 calc(-6 * var(--px)) calc(24 * var(--px)) var(--shadow);
  }
  /* While the agent works, a faint light runs round the border: thin and translucent,
     since nothing is asked of the user. The ring lies over the 1px border and is masked
     down to it, and a square holding the light turns under the mask. Turning the
     gradient's own angle instead would paint the composer again at every frame. */
  .composer.busy {
    position: relative;
  }
  .orbit {
    position: absolute;
    inset: calc(-1 * 1px);
    z-index: 1;
    padding: 1px;
    border-radius: inherit;
    overflow: hidden;
    container-type: size;
    -webkit-mask:
      linear-gradient(#000 0 0) content-box,
      linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask:
      linear-gradient(#000 0 0) content-box exclude,
      linear-gradient(#000 0 0);
    pointer-events: none;
  }
  .orbit > span {
    position: absolute;
    top: 50%;
    left: 50%;
    /* No shorter than the composer's diagonal, so it covers the border however it is turned. */
    width: calc(100cqw + 100cqh);
    height: calc(100cqw + 100cqh);
    translate: -50% -50%;
    background: conic-gradient(
      transparent 0deg,
      transparent 280deg,
      color-mix(in srgb, var(--run) 55%, transparent) 345deg,
      transparent 360deg
    );
    animation: orbit 3.2s linear infinite;
  }
  /* Where the user is to answer now breathes, a halo coming and going, so the eye goes there.
     The brighter border and the halo are drawn once, over the card, and only their opacity moves. */
  .composer.awaiting {
    --breathe: var(--text-2);
  }
  .ask.asking {
    --breathe: var(--wait);
  }
  @media (prefers-reduced-motion: no-preference) {
    .composer.awaiting,
    .composer.awaiting:focus-within,
    .ask.asking {
      position: relative;
      border-color: color-mix(in srgb, var(--breathe) 45%, transparent);
      box-shadow: none;
    }
    .composer.awaiting::after,
    .ask.asking::after {
      content: "";
      position: absolute;
      inset: calc(-1 * 1px);
      border: 1px solid color-mix(in srgb, var(--breathe) 73%, transparent);
      border-radius: inherit;
      box-shadow: 0 0 calc(8 * var(--px)) calc(1 * var(--px))
        color-mix(in srgb, var(--breathe) 40%, transparent);
      pointer-events: none;
      animation: breathe 1.6s ease-in-out infinite alternate;
    }
  }
  .composer-top:empty {
    display: none;
  }
  /* What is attached to the next prompt, under its text, its tiles in line with the text. */
  .strip {
    display: flex;
    flex-wrap: wrap;
    gap: calc(6 * var(--px));
    padding: calc(6 * var(--px)) calc(12 * var(--px)) calc(2 * var(--px)) calc(14 * var(--px));
  }
  .thumb {
    position: relative;
    display: grid;
    grid-template-columns: calc(64 * var(--px));
    flex: none;
    font-size: calc(10.5 * var(--px));
    color: var(--text-3);
  }
  .thumb-image {
    width: calc(64 * var(--px));
    height: calc(64 * var(--px));
    padding: 0;
    position: relative;
    border: 1px solid var(--line);
    border-radius: calc(8 * var(--px));
    background: var(--panel);
    overflow: hidden;
    cursor: zoom-in;
  }
  .thumb-image img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .thumb-image:hover {
    border-color: var(--line-strong);
  }
  .thumb-name,
  .thumb-size {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .thumb-name {
    color: var(--text-2);
  }
  .thumb-name {
    margin-top: calc(4 * var(--px));
    line-height: 1.35;
  }
  .thumb-size {
    color: var(--text-4);
    font-size: calc(10 * var(--px));
    line-height: 1.35;
    font-variant-numeric: tabular-nums;
  }
  .more-thumb .thumb-image {
    cursor: pointer;
  }
  .more-thumb .thumb-name {
    color: var(--text);
  }
  /* Inside the tile's corner, so a row of tiles keeps its edge. */
  .thumb-remove {
    position: absolute;
    top: calc(3 * var(--px));
    right: calc(3 * var(--px));
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: calc(18 * var(--px));
    height: calc(18 * var(--px));
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ground) 72%, transparent);
    -webkit-backdrop-filter: blur(calc(4 * var(--px)));
    backdrop-filter: blur(calc(4 * var(--px)));
    color: var(--text);
    cursor: pointer;
    opacity: 0;
  }
  .thumb-remove:hover {
    background: var(--ground);
  }
  .thumb:hover .thumb-remove,
  .thumb:focus-within .thumb-remove {
    opacity: 1;
  }
  .thumb-image:focus-visible,
  .thumb-remove:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: 1px;
  }
  /* A file not taken sits in the row of tiles as one: as tall, as wide as its words need up to four. */
  .refused {
    position: relative;
    box-sizing: border-box;
    flex: 0 1 auto;
    display: flex;
    align-items: flex-start;
    gap: calc(6 * var(--px));
    height: calc(64 * var(--px));
    max-width: calc(4 * 64 * var(--px) + 3 * 6 * var(--px));
    padding: calc(6 * var(--px)) calc(24 * var(--px)) calc(6 * var(--px)) calc(8 * var(--px));
    border: 1px solid var(--fail);
    border-radius: calc(8 * var(--px));
    background: var(--fail-tint);
    color: var(--fail);
    font-size: calc(11.5 * var(--px));
    line-height: 1.4;
  }
  .refused > .icon {
    flex: none;
    margin-top: calc(2 * var(--px));
  }
  .refused .why {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
  }
  .refused button {
    position: absolute;
    top: calc(3 * var(--px));
    right: calc(3 * var(--px));
    display: inline-flex;
    padding: calc(2 * var(--px));
    border: 0;
    border-radius: calc(4 * var(--px));
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  /* The draft's mentions being read before it is sent, or why it was not. */
  .unsent {
    display: flex;
    align-items: flex-start;
    gap: calc(6 * var(--px));
    margin: calc(12 * var(--px)) calc(12 * var(--px)) 0;
    padding: calc(4 * var(--px)) calc(4 * var(--px)) calc(4 * var(--px)) calc(8 * var(--px));
    border: 1px solid var(--fail);
    border-radius: calc(8 * var(--px));
    background: var(--fail-tint);
    color: var(--fail);
    font-size: calc(11.5 * var(--px));
  }
  .unsent .icon {
    margin-top: calc(2 * var(--px));
  }
  .unsent .why {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .unsent.resolving {
    border-color: var(--line);
    background: transparent;
    color: var(--text-3);
  }
  .unsent.resolving svg {
    animation: spin 1s linear infinite;
  }
  .unsent button {
    display: inline-flex;
    padding: calc(2 * var(--px));
    border: 0;
    border-radius: calc(4 * var(--px));
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  /* Files dragged over the Chat: where they go when dropped. */
  .drop-target {
    position: absolute;
    inset: calc(8 * var(--px));
    z-index: 5;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: calc(8 * var(--px));
    border: calc(2 * var(--px)) dashed var(--run);
    border-radius: calc(12 * var(--px));
    /* Tinted over a veil of the ground, and what lies behind blurred, so the words read. */
    background: linear-gradient(var(--run-tint), var(--run-tint)),
      color-mix(in srgb, var(--ground) 72%, transparent);
    -webkit-backdrop-filter: blur(calc(6 * var(--px)));
    backdrop-filter: blur(calc(6 * var(--px)));
    color: var(--run);
    font-size: calc(14 * var(--px));
    font-weight: 600;
    pointer-events: none;
  }
  .lightbox {
    position: absolute;
    inset: 0;
    z-index: 6;
    display: flex;
    /* A percentage is of the Chat's width: 24 from 600 up, down to 8 at 440. */
    padding: clamp(calc(8 * var(--px)), calc(10% - 36 * var(--px)), calc(24 * var(--px)));
    background: rgba(0, 0, 0, 0.72);
    cursor: zoom-out;
  }
  .lightbox adroit-image-viewer {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--line-strong);
    border-radius: calc(8 * var(--px));
    overflow: hidden;
    cursor: default;
    box-shadow: 0 calc(16 * var(--px)) calc(48 * var(--px)) rgba(0, 0, 0, 0.4);
  }
  /*
   * Every image of a prompt, as the tiles the prompt shows, laid in rows in a
   * panel drawn as the viewer is: its frame, its header, its buttons. Looking
   * closely is the viewer's work, opened over the list.
   */
  .image-list {
    flex: 0 1 calc(640 * var(--px));
    align-self: center;
    min-width: 0;
    max-height: 100%;
    margin: auto;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    border: 1px solid var(--line-strong);
    border-radius: calc(8 * var(--px));
    overflow: hidden;
    background: var(--ground);
    color: var(--text);
    font-size: calc(12.5 * var(--px));
    line-height: 1.4;
    box-shadow: 0 calc(16 * var(--px)) calc(48 * var(--px)) rgba(0, 0, 0, 0.4);
    cursor: default;
    outline: none;
  }
  .image-list header {
    display: flex;
    align-items: center;
    gap: calc(12 * var(--px));
    padding: calc(8 * var(--px)) calc(12 * var(--px));
    border-bottom: 1px solid var(--line);
    background: var(--panel);
  }
  .image-list .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  .image-list .controls button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: calc(28 * var(--px));
    height: calc(28 * var(--px));
    padding: 0 calc(8 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(7 * var(--px));
    background: var(--raised);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .image-list .controls button:focus-visible,
  .list-image:focus-visible,
  .list-remove:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: 1px;
  }
  .list-body {
    display: grid;
    grid-template-columns: repeat(auto-fill, calc(72 * var(--px)));
    align-content: start;
    gap: calc(6 * var(--px));
    padding: calc(14 * var(--px));
    overflow-y: auto;
  }
  .list-body.draft {
    grid-template-columns: repeat(auto-fill, calc(64 * var(--px)));
    row-gap: calc(10 * var(--px));
  }
  .list-image {
    display: block;
    width: calc(72 * var(--px));
    height: calc(72 * var(--px));
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: calc(8 * var(--px));
    background: var(--raised);
    cursor: zoom-in;
  }
  .list-image:hover {
    border-color: var(--line-strong);
  }
  .list-image img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .list-item {
    position: relative;
    display: grid;
    grid-template-columns: calc(64 * var(--px));
    min-width: 0;
  }
  .list-item .list-image {
    width: calc(64 * var(--px));
    height: calc(64 * var(--px));
    background: var(--panel);
  }
  .list-name {
    margin-top: calc(4 * var(--px));
    overflow: hidden;
    color: var(--text-2);
    font-size: calc(10.5 * var(--px));
    line-height: 1.35;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .list-size {
    color: var(--text-4);
    font-size: calc(10 * var(--px));
    line-height: 1.35;
    font-variant-numeric: tabular-nums;
  }
  .list-remove {
    position: absolute;
    top: calc(3 * var(--px));
    right: calc(3 * var(--px));
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: calc(18 * var(--px));
    height: calc(18 * var(--px));
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: color-mix(in srgb, var(--ground) 72%, transparent);
    color: var(--text);
    -webkit-backdrop-filter: blur(calc(4 * var(--px)));
    backdrop-filter: blur(calc(4 * var(--px)));
    cursor: pointer;
  }
  .list-remove:hover {
    background: var(--ground);
  }
  /* The viewer opened from the list lies over it, the list still behind. */
  .lightbox + .lightbox {
    background: transparent;
  }
  .composer:focus-within {
    border-color: var(--focus-border);
  }
  .draft textarea {
    display: block;
    position: relative;
    /*
     * Inset from the card's top right, so a scrollbar keeps clear of its
     * rounded corner instead of being cut by it.
     */
    width: calc(100% - 6 * var(--px));
    margin-top: calc(4 * var(--px));
    min-height: calc(24 * var(--px));
    max-height: 40vh;
    overflow-y: hidden;
    padding: calc(8 * var(--px)) calc(8 * var(--px)) calc(4 * var(--px)) calc(14 * var(--px));
    border: 0;
    outline: none;
    resize: none;
    background: transparent;
    color: var(--text);
    font-family: var(--sans);
    font-size: calc(13.5 * var(--px));
    line-height: 1.5;
  }
  .draft textarea::placeholder {
    color: var(--text-4);
  }
  /*
   * What an accepted command takes, drawn faint after it while nothing is
   * written there: laid over the text area in its own metrics, so the hint
   * sits where the argument will start and is never part of the draft.
   */
  .draft {
    position: relative;
  }
  /*
   * A draft past its cap: the text itself fades out at an edge where more lies,
   * so the fade never parts from it, while the strip the scrollbar runs in is
   * kept clear.
   */
  .draft.long textarea {
    --fade-top: 0;
    --fade-bottom: 0;
    --fade: linear-gradient(
      transparent,
      #000 var(--fade-top),
      #000 calc(100% - var(--fade-bottom)),
      transparent
    );
    --keep: linear-gradient(#000, #000);
    -webkit-mask:
      var(--fade) 0 0 / 100% 100% no-repeat,
      var(--keep) right 0 / calc(12 * var(--px)) 100% no-repeat;
    mask:
      var(--fade) 0 0 / 100% 100% no-repeat,
      var(--keep) right 0 / calc(12 * var(--px)) 100% no-repeat;
    transition:
      --fade-top 0.2s,
      --fade-bottom 0.2s;
  }
  .draft.long.above textarea {
    --fade-top: calc(28 * var(--px));
  }
  .draft.long.below textarea {
    --fade-bottom: calc(28 * var(--px));
  }
  .ghost {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: calc(100% - 6 * var(--px));
    padding: calc(8 * var(--px)) calc(8 * var(--px)) calc(4 * var(--px)) calc(14 * var(--px));
    overflow: hidden;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    pointer-events: none;
    font-family: var(--sans);
    font-size: calc(13.5 * var(--px));
    line-height: 1.5;
  }
  /*
   * Accepted mentions as tokens: the draft laid out again under the text
   * area in its metrics, transparent but for each token's mark. The text
   * area, positioned to stay over it, is the one typed in and drawn.
   */
  .tokens {
    position: absolute;
    top: calc(4 * var(--px));
    left: 0;
    bottom: 0;
    width: calc(100% - 6 * var(--px));
    padding: calc(8 * var(--px)) calc(8 * var(--px)) calc(4 * var(--px)) calc(14 * var(--px));
    overflow: hidden;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    pointer-events: none;
    color: transparent;
    font-family: var(--sans);
    font-size: calc(13.5 * var(--px));
    line-height: 1.5;
  }
  .tokens .token {
    border-radius: calc(4 * var(--px));
    background: var(--run-tint);
    box-shadow: 0 0 0 calc(1 * var(--px)) var(--run-tint);
  }
  /* The text over it is the text area's, so only the line under it tells a token that opens. */
  .tokens .token.opens {
    text-decoration: underline dotted var(--text-2);
  }
  .ghost .typed {
    color: transparent;
  }
  .ghost .hint {
    color: var(--text-4);
  }
  /*
   * The toolbar: its tools, and the picks on the left; the context use, stop and send on the
   * right. With no room for both in a row, as on a phone in large text, the right goes under
   * the left, and either wraps within itself, so that nothing is ever pushed out.
   */
  .composer-foot {
    position: relative;
    container-type: inline-size;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: calc(8 * var(--px));
    padding: calc(4 * var(--px)) calc(8 * var(--px)) calc(8 * var(--px));
    font-size: calc(11.5 * var(--px));
    color: var(--text-3);
    user-select: none;
  }
  .composer-foot .tools {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: calc(2 * var(--px));
    min-width: 0;
  }
  .composer-foot .tools:empty {
    display: none;
  }
  /* Nothing failed and nothing waits on the user: said muted, beside the button it is about. */
  .composer-foot .no-images {
    align-self: center;
    margin-left: calc(6 * var(--px));
    font-size: calc(11 * var(--px));
    color: var(--text-4);
  }
  .composer-foot .end {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: inherit;
    margin-left: auto;
  }
  .composer-tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: calc(28 * var(--px));
    height: calc(28 * var(--px));
    padding: 0;
    border: 0;
    border-radius: calc(7 * var(--px));
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  .composer-tool:hover:not(:disabled) {
    background: var(--select);
    color: var(--text);
  }
  .composer-tool:disabled {
    color: var(--text-4);
    cursor: default;
  }
  .composer-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: calc(30 * var(--px));
    height: calc(30 * var(--px));
    padding: 0;
    border: 0;
    border-radius: calc(8 * var(--px));
    background: var(--text);
    color: var(--ground);
    cursor: pointer;
  }
  /* Send stands out only once there is something to send; blue is the working orbit's. */
  .composer-button:disabled {
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--line-strong);
    color: var(--text-4);
    cursor: default;
  }
  .composer-button.stop {
    background: var(--select);
    color: var(--text);
  }
  .composer-button:focus-visible,
  .composer-tool:focus-visible,
  .composer-pick > button:focus-visible,
  button.composer-context:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: 1px;
  }
  /* The settings the agent offers, each its value and a chevron, beside the attach button. */
  .composer-picks {
    display: contents;
  }
  /* A row takes as many as keep a readable part of their value, and shares its room among them. */
  .composer-pick {
    position: relative;
    display: inline-flex;
    flex: 1 1 min(calc(88 * var(--px)), 45cqi);
    min-width: 0;
    max-width: max-content;
  }
  .composer-pick > button {
    display: inline-flex;
    align-items: center;
    gap: calc(3 * var(--px));
    min-width: 0;
    max-width: calc(14 * var(--font-size-base));
    height: calc(28 * var(--px));
    padding: 0 calc(6 * var(--px)) 0 calc(8 * var(--px));
    border: 0;
    border-radius: calc(7 * var(--px));
    background: transparent;
    color: var(--text-2);
    font: inherit;
    cursor: pointer;
  }
  .composer-pick > button:hover:not(:disabled),
  .composer-pick.open > button {
    background: var(--select);
    color: var(--text);
  }
  .composer-pick > button:disabled {
    padding-right: calc(8 * var(--px));
    cursor: default;
  }
  /* What the host started the agent with, which the agent offers no choice of: read, never opened. */
  .composer-pick.fixed {
    flex: 0 1 auto;
    align-items: center;
    max-width: calc(14 * var(--font-size-base));
    height: calc(28 * var(--px));
    padding: 0 calc(8 * var(--px));
    color: var(--text-2);
    cursor: default;
  }
  .composer-pick.changing > button {
    color: var(--text-3);
  }
  .pick-value {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .composer-pick > button .icon {
    color: var(--text-3);
  }
  /* A pick's choices, opened over the composer, since the composer sits at the Chat's foot. */
  .pick-menu {
    position: absolute;
    bottom: calc(100% + 6 * var(--px));
    left: 0;
    z-index: 4;
    display: flex;
    flex-direction: column;
    min-width: calc(10 * var(--font-size-base));
    max-height: 40vh;
    overflow: auto;
    padding: calc(4 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(9 * var(--px));
    background: var(--raised);
    box-shadow: 0 calc(8 * var(--px)) calc(24 * var(--px)) var(--shadow);
    font-size: calc(12.5 * var(--px));
  }
  .pick-group-name {
    padding: calc(4 * var(--px)) calc(8 * var(--px)) calc(2 * var(--px));
    color: var(--text-4);
    font-size: calc(10.5 * var(--px));
  }
  .pick-choice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: calc(12 * var(--px));
    padding: calc(4 * var(--px)) calc(8 * var(--px));
    border-radius: calc(6 * var(--px));
    color: var(--text-2);
    white-space: nowrap;
    cursor: pointer;
    outline: none;
  }
  .pick-choice[aria-selected="true"] {
    color: var(--text);
  }
  .pick-choice:hover,
  .pick-choice:focus {
    background: var(--select);
    color: var(--text);
  }
  .pick-choice .icon {
    color: var(--text-2);
  }
  /* How full the context window is, beside the send button. */
  .composer-context {
    display: inline-flex;
    align-items: center;
    gap: calc(4 * var(--px));
    color: var(--text-3);
    font-size: calc(11 * var(--px));
    font-variant-numeric: tabular-nums;
  }
  button.composer-context {
    height: calc(28 * var(--px));
    padding: 0 calc(6 * var(--px));
    border: 0;
    border-radius: calc(7 * var(--px));
    background: transparent;
    font-family: inherit;
    cursor: pointer;
  }
  button.composer-context:hover,
  button.composer-context[aria-expanded="true"] {
    background: var(--select);
    color: var(--text);
  }
  .composer-context .ring {
    width: calc(16 * var(--px));
    height: calc(16 * var(--px));
  }
  .ring circle {
    fill: none;
    stroke-width: 2.5;
  }
  .ring .ring-track {
    stroke: var(--select);
  }
  .ring .ring-fill {
    stroke: var(--text-3);
  }
  button.composer-context:is(:hover, [aria-expanded="true"]) .ring-track {
    stroke: var(--line-strong);
  }
  /* In em, which a container query reads at the font scale, as the image viewer's does. */
  @container (max-width: 36em) {
    /* Opened from the toolbar's edge rather than its pick's, a list has the whole width. */
    .composer-pick {
      position: static;
    }
    .pick-menu {
      left: calc(8 * var(--px));
      max-width: calc(100% - 16 * var(--px));
      box-sizing: border-box;
    }
    .pick-choice {
      white-space: normal;
      overflow-wrap: anywhere;
    }
  }
  /* The ring still shows how full it is, and its label says the number. */
  @container (max-width: 12em) {
    .composer-context .share {
      display: none;
    }
  }
  /* What fills the context window, opened over the composer as a pick's choices are. The
     composer holds its place only while it is open: placed, its shadow would be drawn over
     the end of the transcript. */
  .composer:has(> .context-panel) {
    position: relative;
  }
  .context-panel {
    position: absolute;
    right: 0;
    bottom: calc(100% + 6 * var(--px));
    z-index: 4;
    box-sizing: border-box;
    width: min(100%, calc(400 * var(--px)));
    max-height: 60vh;
    overflow: auto;
    padding: calc(12 * var(--px)) calc(14 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(9 * var(--px));
    background: var(--raised);
    box-shadow: 0 calc(8 * var(--px)) calc(24 * var(--px)) var(--shadow);
    color: var(--text-2);
    font-size: calc(12 * var(--px));
    font-variant-numeric: tabular-nums;
    outline: none;
  }
  .context-error {
    margin: 0 0 calc(10 * var(--px));
  }
  .context-error:last-child {
    margin-bottom: 0;
  }
  .context-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: calc(2 * var(--px)) calc(8 * var(--px));
  }
  .context-title {
    color: var(--text);
    font-weight: 600;
  }
  .context-model {
    overflow-wrap: anywhere;
  }
  .context-total {
    margin-left: auto;
  }
  .context-cells {
    display: grid;
    grid-template-columns: repeat(20, 1fr);
    gap: calc(2 * var(--px));
    margin: calc(10 * var(--px)) 0;
  }
  .context-cells .cell {
    height: calc(12 * var(--px));
    border-radius: calc(2 * var(--px));
  }
  .swatch {
    flex: none;
    width: calc(10 * var(--px));
    height: calc(10 * var(--px));
    border-radius: calc(2 * var(--px));
  }
  .context-panel .hue-1 {
    background: var(--hue-1);
  }
  .context-panel .hue-2 {
    background: var(--hue-2);
  }
  .context-panel .hue-3 {
    background: var(--hue-3);
  }
  .context-panel .hue-4 {
    background: var(--hue-4);
  }
  .context-panel .hue-5 {
    background: var(--hue-5);
  }
  .context-panel .hue-6 {
    background: var(--hue-6);
  }
  .context-panel .hue-7 {
    background: var(--hue-7);
  }
  .context-panel .hue-8 {
    background: var(--hue-8);
  }
  .context-panel .other {
    background: var(--text-3);
  }
  .context-panel :is(.cell, .swatch).free {
    box-shadow: inset 0 0 0 1px var(--focus-border);
  }
  .context-panel :is(.cell, .swatch).reserved {
    background: repeating-linear-gradient(
      135deg,
      var(--text-4) 0 calc(1.5 * var(--px)),
      transparent calc(1.5 * var(--px)) calc(4 * var(--px))
    );
    box-shadow: inset 0 0 0 1px var(--text-4);
  }
  .context-part {
    display: flex;
    align-items: center;
    gap: calc(8 * var(--px));
    padding: calc(3 * var(--px)) 0;
  }
  summary.context-part {
    border-radius: calc(4 * var(--px));
    cursor: pointer;
    list-style: none;
  }
  summary.context-part::-webkit-details-marker {
    display: none;
  }
  summary.context-part:hover .part-name {
    color: var(--run);
  }
  summary.context-part:focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: calc(2 * var(--px));
  }
  .context-part .part-name {
    flex: 1;
    min-width: 0;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .context-part .chevron {
    display: inline-flex;
    margin-left: calc(4 * var(--px));
    color: var(--text-3);
    vertical-align: middle;
  }
  .context-panel details[open] .chevron {
    transform: rotate(90deg);
  }
  .part-tokens {
    flex: none;
    color: var(--text-2);
    text-align: right;
  }
  .part-share {
    flex: none;
    min-width: calc(34 * var(--px));
    color: var(--text-2);
    text-align: right;
  }
  .context-parts.deferred {
    margin-top: calc(8 * var(--px));
    padding-top: calc(8 * var(--px));
    border-top: 1px solid var(--line-strong);
  }
  .context-group {
    padding-bottom: calc(2 * var(--px));
    font-size: calc(11 * var(--px));
  }
  .context-item {
    display: flex;
    align-items: baseline;
    gap: calc(8 * var(--px));
    padding: calc(2 * var(--px)) calc(42 * var(--px)) calc(2 * var(--px)) calc(18 * var(--px));
    font-size: calc(11.5 * var(--px));
  }
  .context-item .item-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .context-item .item-source {
    flex: none;
    color: var(--text-3);
  }
  .context-item .part-tokens {
    margin-left: auto;
  }
  /* The agent's MCP servers, where the context panel opens and in its look. */
  .mcp-panel {
    width: min(100%, calc(480 * var(--px)));
  }
  .mcp-panel :is(button, summary) {
    cursor: pointer;
  }
  .mcp-panel :is(button, input, summary):focus-visible {
    outline: calc(2 * var(--px)) solid var(--run);
    outline-offset: calc(1 * var(--px));
  }
  .mcp-close {
    display: inline-flex;
    margin-left: auto;
    padding: calc(2 * var(--px));
    border: 0;
    border-radius: calc(4 * var(--px));
    background: transparent;
    color: var(--text-3);
  }
  .mcp-none {
    padding-top: calc(8 * var(--px));
  }
  .mcp-servers {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .mcp-server {
    padding: calc(9 * var(--px)) 0;
  }
  .mcp-server + .mcp-server {
    border-top: 1px solid var(--line);
  }
  .mcp-server:last-child {
    padding-bottom: 0;
  }
  .mcp-line {
    display: flex;
    align-items: baseline;
    gap: calc(8 * var(--px));
  }
  .mcp-dot {
    flex: none;
    width: calc(7 * var(--px));
    height: calc(7 * var(--px));
    border-radius: 50%;
    background: var(--text-4);
  }
  .mcp-dot.connected {
    background: var(--done);
  }
  .mcp-dot.connecting {
    background: var(--run);
  }
  .mcp-dot.needs_sign_in {
    background: var(--wait);
  }
  .mcp-dot.failed {
    background: var(--fail);
  }
  .mcp-name {
    min-width: 0;
    overflow: hidden;
    color: var(--text);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mcp-line .item-source {
    flex: none;
    color: var(--text-3);
  }
  .mcp-status {
    flex: none;
    margin-left: auto;
  }
  .mcp-error,
  .mcp-tools,
  .mcp-actions,
  .mcp-sign-in {
    margin: calc(4 * var(--px)) 0 0 calc(15 * var(--px));
    overflow-wrap: anywhere;
  }
  .mcp-error {
    color: var(--fail);
  }
  .mcp-panel summary {
    width: fit-content;
    border-radius: calc(4 * var(--px));
    list-style: none;
  }
  .mcp-panel summary::-webkit-details-marker {
    display: none;
  }
  .mcp-tools .chevron {
    display: inline-flex;
    margin-left: calc(4 * var(--px));
    vertical-align: middle;
  }
  .mcp-actions,
  .mcp-finish {
    display: flex;
    flex-wrap: wrap;
    gap: calc(6 * var(--px));
  }
  .mcp-actions button,
  .mcp-sign-in button {
    padding: calc(3 * var(--px)) calc(8 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(6 * var(--px));
    background: transparent;
    color: var(--text);
    font: inherit;
  }
  .mcp-actions button:hover,
  .mcp-sign-in button:hover {
    border-color: var(--focus-border);
  }
  .mcp-panel button:disabled {
    color: var(--text-3);
    cursor: default;
  }
  .mcp-sign-in button.mcp-page {
    display: inline-flex;
    align-items: center;
    gap: calc(5 * var(--px));
    margin-bottom: calc(6 * var(--px));
    border-color: var(--run);
  }
  .mcp-finish {
    margin-top: calc(4 * var(--px));
  }
  .mcp-finish input {
    flex: 1;
    min-width: calc(120 * var(--px));
    padding: calc(3 * var(--px)) calc(6 * var(--px));
    border: 1px solid var(--line-strong);
    border-radius: calc(6 * var(--px));
    background: transparent;
    color: var(--text);
    font: inherit;
  }
  /* Where the system draws its own colours, the cells keep theirs: they are the picture. */
  @media (forced-colors: active) {
    .context-panel :is(.cell, .swatch),
    .progress-bar {
      forced-color-adjust: none;
    }
  }
  /* A refused setting's whole error, under the line that says why. */
  .composer-top > .error-box {
    margin: calc(8 * var(--px)) calc(12 * var(--px)) 0;
  }

  .commands {
    display: flex;
    flex-direction: column;
    padding: calc(4 * var(--px));
    border-bottom: 1px solid var(--line);
    max-height: 30vh;
    overflow: auto;
  }
  .command {
    display: flex;
    gap: calc(10 * var(--px));
    align-items: baseline;
    padding: calc(4 * var(--px)) calc(10 * var(--px));
    border: 0;
    border-radius: calc(6 * var(--px));
    background: transparent;
    text-align: left;
    cursor: pointer;
  }
  /* The chosen item, which Tab or Enter takes, filled; the one under the pointer, fainter. */
  .command:hover {
    background: color-mix(in srgb, var(--select) 50%, transparent);
  }
  .command.selected {
    background: var(--select);
  }
  .command .name {
    font-family: var(--mono);
    font-size: calc(12.5 * var(--px));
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
    color: var(--text-3);
  }
  .command .hint {
    font-family: var(--mono);
    font-size: calc(11.5 * var(--px));
    color: var(--text-4);
  }
  .command .description {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .command .description {
    font-size: calc(11.5 * var(--px));
    color: var(--text-3);
  }
  .command .kind-label {
    margin-left: auto;
    flex: none;
    font-size: calc(10.5 * var(--px));
    color: var(--text-4);
  }
  .completion-empty {
    padding: calc(4 * var(--px)) calc(10 * var(--px));
    font-size: calc(11.5 * var(--px));
    color: var(--text-4);
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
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
      transform: translateY(calc(-3 * var(--px)));
    }
  }
  @keyframes glow {
    from {
      opacity: var(--glow-from, 0.45);
    }
  }
  /* From one end of the bar to the other, in widths of the part that moves, itself in the middle. */
  @keyframes sweep {
    from {
      transform: translateX(-128.5%);
    }
    to {
      transform: translateX(128.5%);
    }
  }
  @keyframes orbit {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes breathe {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
      animation: none !important;
      transition: none !important;
    }
    /* Held still, the running light would be a stray mark on the border. */
    .orbit {
      display: none;
    }
  }
`;
