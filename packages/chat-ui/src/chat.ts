import {
  type AnsweredField,
  type AnsweredForm,
  type AskEntry,
  type AskedQuestions,
  type AskIndex,
  type AttachedImage,
  BACKGROUND_LINGER,
  type AvailableCommand,
  answeredForm,
  askedQuestions,
  askIndex,
  askSubject,
  askTool,
  attachmentsOf,
  type BackgroundEndEntry,
  type BackgroundLine,
  backgroundEnd,
  backgroundLine,
  backgroundLines,
  type ChatConnection,
  ChatController,
  type ChatError,
  type ChatState,
  type Earlier,
  type Compacted,
  type CompactionEntry,
  currentActivity,
  heldActivity,
  formatElapsed,
  startedSubagent,
  type CompletionItem,
  type CompletionProvider,
  type ContentBlock,
  commandProvider,
  compacted,
  completeAll,
  completionAsks,
  CONTEXT_COMMAND,
  contextFill,
  contextShare,
  displayTitle,
  draftOf,
  type ElicitationPropertySchema,
  type Entry,
  errorDetails,
  type FileFinder,
  firstLine,
  formatBytes,
  formatClock,
  formatDuration,
  hostCommandOf,
  IMAGE_MAX_DIMENSION,
  type InputState,
  type Instant,
  imageRefusal,
  imagesOf,
  inputStateOf,
  handledCount,
  isPeerRow,
  isProgress,
  canStop,
  isReadable,
  isWorking,
  lastMessage,
  PROGRESS_SILENCE,
  type ProgressEntry,
  type ProgressState,
  progressState,
  progressUnderWay,
  type Location,
  lastTurn,
  layOut,
  linkTarget,
  namedLocation,
  isContextCommand,
  isMcpCommand,
  MCP_COMMAND,
  mcpSettles,
  linkMentions,
  looksLikePath,
  PathLookup,
  type MessageEntry,
  type NoticeEntry,
  type OpenImage,
  openAsks,
  type Peer,
  type PeerEntry,
  type PermissionOption,
  type PlanUpdateContent,
  type PromptContext,
  type PromptDelivery,
  parseLocation,
  promptBlocks,
  promptOf,
  queued,
  type RequestPermissionRequest,
  type Row,
  relativeTo,
  resolveLocation,
  restoredDraft,
  type SendOptions,
  type SessionMessageEntry,
  type SignInMethod,
  type StartedWith,
  type Subagent,
  type Submission,
  sameInputState,
  sessionFiles,
  suggestionText,
  type TextReferences,
  type ToolEntry,
  type Transcript,
  type TurnEntry,
  takesApiKey,
  textOf,
  copiedText,
  tokens,
  toolDetail,
  toolDiffs,
  toolDuration,
  toolTimes,
  toolTerminals,
  turnSummary,
  type UnreportedReason,
  withHostCommands,
  workOf,
} from "@adroit-app/chat-core";
import { html, LitElement, noChange, nothing, type PropertyValues, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { activityLine, WORKING_AFTER } from "./activity-line.ts";
import { askLine, questionBody, questionsAskLine } from "./ask-line.ts";
import { dragsFiles, filesOf, readImage } from "./attach.ts";
import { composerCue } from "./attention.ts";
import { emptyCompletionText, placeholderOf } from "./composer.ts";
import { contextPanel } from "./context-panel.ts";
import { mcpPanel } from "./mcp-panel.ts";
import { DrawnRows } from "./drawn-rows.ts";
import { Follower, type ScrollAmount } from "./follow.ts";
import { numberInput } from "./form.ts";
import { tileRow } from "./gallery.ts";
import { type Ghost, type GhostAction, ghostOf, reattached } from "./ghost.ts";
import { type IconName, icon, kindIcon } from "./icons.ts";
import { actionOf, chordLabel, type Keymap, keymapOf } from "./keymap.ts";
import { peerLine, peerMark } from "./peer-row.ts";
import { picksTemplate } from "./picks.ts";
import { type Completion, Composer } from "./prompt-composer.ts";
import { foldedAmount } from "./prompt-fold.ts";
import { type PromptInput, selectionOf } from "./prompt-input.ts";
import { promptTexts } from "./prompt-recall.ts";
import { registerAnimatedProperties } from "./properties.ts";
import { TextareaPromptInput } from "./textarea-input.ts";
import { thinkingOpen } from "./thinking.ts";
import { TouchScroll } from "./touch-scroll.ts";
import { TranscriptKeys } from "./transcript-keys.ts";
import { TranscriptNavigator } from "./transcript-nav.ts";

/** The unfinished text after a change in the composer or by its host. */
export interface DraftChange {
  text: string;
}

/** The host's prompt input that closed, after which the Chat took the text in its built-in one. */
export interface PromptInputClosed {
  input: PromptInput;
}

/** What a sheet over the conversation holds: a subagent, from the row at `at`, or a shell's output. */
type Sheet = { sessionId: string; at: string } | { terminalId: string };

/** One thing drawn in the transcript, by the key it keeps while it is redrawn. */
interface Item {
  key: string;
  draw: () => unknown;
}

import { markdownSheet } from "./markdown/frontend.ts";
import { svgElementImage } from "./markdown/picture.ts";
import {
  fenced,
  type HostFiles,
  type MarkdownHost,
  type MarkdownPolicy,
  SAFE_MARKDOWN,
  servedPath,
} from "./markdown/render.ts";
import { linkedPath } from "./markdown/path-links.ts";
import { linkedReference } from "./markdown/reference-links.ts";
import type { MarkdownView } from "./markdown/view.ts";
import "./markdown/view.ts";
import type { ImageActions } from "./image-actions.ts";
import "./elapsed.ts";
import "./viewer.ts";
import { composerSettings } from "./composer-settings.ts";
import { FONT_SCALE_PROPERTY, fontScaleProperty } from "./scale.ts";
import { RevealedScrollbars, scrollbarStyles } from "./scrollbars.ts";
import { keptName, renameTo, titleToTell } from "./session-title.ts";
import { chatStyles, documentTokens, tokens as themeTokens } from "./styles.ts";
import { earlierSteps, standing, standingIcon, stepsShown, subagentState } from "./subagent-row.ts";
import {
  barShares,
  failuresUnnamed,
  handledText,
  progressIcon,
  silentFor,
} from "./progress-row.ts";
import { backgroundEndLine, promptClock, subagentTimes, turnLine } from "./times.ts";
import { type Drawn, drawnParts, type ToolRenderer } from "./tools.ts";

/** How long the composer says the agent takes no images, in ms. */
const NO_IMAGES_FOR = 4000;

/** How many lines the background list shows before it scrolls inside. */
const BACKGROUND_LINES = 5;

interface OtherWork {
  icon: IconName;
  /** Its name when the agent gives none. */
  name: string;
  /** What it is doing when the agent does not say. */
  doing: string | null;
  title: string;
}

/** How background work the Chat has no view of is drawn, by the type the agent lists it as; `""` for any other. */
const OTHER_WORK: Record<string, OtherWork> & { "": OtherWork } = {
  "": {
    icon: "progress",
    name: "Background work",
    doing: null,
    title: "Work the agent runs in the background",
  },
  tool_call: {
    icon: "code",
    name: "Tool call",
    doing: null,
    title: "A tool call the agent left running in the background",
  },
  "_acp-adapter/task": {
    icon: "listCheck",
    name: "Background task",
    doing: null,
    title: "A task the agent runs in the background",
  },
  "_acp-adapter/unreported-work": {
    icon: "dots",
    name: "Unreported work",
    doing: "The agent says something runs, but not what",
    title: "The agent reports work running in the background without saying what it is",
  },
};

/** How long the note that a clicked path names no file stays. */
const UNFOUND_NOTE_MS = 3000;

/** The widest the menu of the files a clicked path may name is drawn, in pixels. */
const PICK_WIDTH = 360;

/** How many screens above the view earlier rows are drawn ahead of a reader going back. */
const SCREENS_AHEAD = 3;

/** `SCREENS_AHEAD` where the reader scrolls by touch: nothing is drawn until the view rests, so more is ready for it to go through. */
const SCREENS_AHEAD_BY_TOUCH = 8;

/** With fewer rows than this left to draw, the history before them is asked for. */
const ROWS_AHEAD = 40;

/** Chats made so far, to name each one's search highlights. */
let searchers = 0;

/** A transcript drawn, with the session it is: the Chat's own or a subagent's. */
type Session = Transcript & { sessionId: string };

/** How long after a reading the MCP servers are read again while one moves. */
const MCP_AGAIN_MS = 2000;

/**
 * The Chat: one ACP session's transcript, the asks it waits on, and a
 * composer to prompt it. Its only input is `connection`.
 */
export class AdroitChat extends LitElement {
  static {
    AdroitChat.addInitializer((element) => new RevealedScrollbars(element));
  }

  static override properties = {
    connection: { attribute: false },
    theme: { reflect: true },
    markdown: { attribute: false },
    toolRenderer: { attribute: false },
    cwd: {},
    startedWith: { attribute: false },
    files: { attribute: false },
    imageBaseUrl: { attribute: "image-base-url" },
    openTools: { type: Boolean, attribute: "open-tools" },
    keymap: { attribute: false },
    foldThinking: { type: Boolean, attribute: "fold-thinking" },
    toolWrap: { attribute: "tool-wrap" },
    openLocation: { attribute: false },
    openLink: { attribute: false },
    openPeer: { attribute: false },
    openLocationEnabled: { type: Boolean, attribute: "open-location-enabled" },
    fileFinder: { attribute: false },
    references: { attribute: false },
    _pick: { state: true },
    _unfound: { state: true },
    linkifyPaths: { attribute: false },
    _localTitle: { state: true },
    fontScale: { type: Number, attribute: "font-scale" },
    _state: { state: true },
    promptInput: { attribute: false },
    _askIndex: { state: true },
    _composeInstead: { state: true },
    _signInStep: { state: true },
    _resolving: { state: true },
    _unsent: { state: true },
    _openPick: { state: true },
    _contextFrom: { state: true },
    _mcpOpen: { state: true },
    _sheet: { state: true },
    _progressAway: { state: true },
    completionProviders: { attribute: false },
    hostCommands: { attribute: false },
    terminalSignIn: { attribute: false },
    imageMaxDimension: { type: Number, attribute: "image-max-dimension" },
    openImage: { attribute: false },
    imageActions: { attribute: false },
    pickImages: { attribute: false },
    promptContext: { attribute: false },
    _attachments: { state: true },
    _rejected: { state: true },
    _dropping: { state: true },
    _noImages: { state: true },
    _lightbox: { state: true },
    _imageList: { state: true },
    transcriptKeys: { attribute: false },
    _searching: { state: true },
  };

  static override styles = [themeTokens, chatStyles, scrollbarStyles, documentTokens];

  /** The session the Chat shows and prompts. */
  declare connection: ChatConnection | null;
  /** `light` or `dark`; the system's when unset. */
  declare theme: "light" | "dark" | undefined;
  /** How Markdown is rendered, over the safe defaults (`SAFE_MARKDOWN`). */
  declare markdown: Partial<MarkdownPolicy>;
  /** How each tool call's input and output are drawn, over the defaults. */
  declare toolRenderer: ToolRenderer | null;
  /** The directory the agent works in, which relative paths in its Markdown start from. */
  declare cwd: string | null;
  /** The model and mode the host started the agent with, shown read only where the agent offers no choice of them. */
  declare startedWith: StartedWith | null;
  /** The host's files, for a policy that lets local images be read, and why one was not read. */
  declare files: HostFiles | null;
  /** Where the host serves local images, for a policy that defers them. */
  declare imageBaseUrl: string | null;
  /** Tool calls start opened, each closing on a click, as for a review of what was run. */
  declare openTools: boolean;
  /** The composer's keys, over the default (`defaultKeymap`): each action named takes its keys from here. */
  declare keymap: Partial<Keymap> | null;
  /** Thinking starts folded to its header, each opening on a click. */
  declare foldThinking: boolean;
  /** How long lines in a tool call's box start: `wrap` (the default) or `scroll`; each section can switch. */
  declare toolWrap: "wrap" | "scroll";
  /**
   * Opens a file the user clicked: true, or `preventDefault` on the
   * `open-location` event, says it was. The Chat never opens files itself.
   */
  declare openLocation: ((location: OpenLocation) => boolean | undefined) | null;
  /** Opens a web or mail link the user clicked, as `openLocation` does files. */
  declare openLink: ((url: string) => boolean | undefined) | null;
  /** Goes to another session, from a message to or from it; without one, such a message offers no way there. */
  declare openPeer: ((peer: Peer) => void) | null;
  /** A listener of `open-location` opens files: paths are drawn as links. */
  declare openLocationEnabled: boolean;
  /**
   * Looks at the session's files, so that a relative path the user clicks
   * that names no file as written, or not the one the agent worked on, is
   * resolved before it is opened: one file is opened, several are offered,
   * none is said. Without one, a click is passed on as written. It also says
   * which absolute paths written in a reply are there, to be drawn as links.
   */
  declare fileFinder: FileFinder | null;
  /** What the host opens by its name in a message or the draft, such as a session by its code: a link there. */
  declare references: TextReferences | null;
  /** The files a clicked path may name, offered at it for the user to choose. */
  declare _pick: { location: Location; open: (file: string) => void; files: string[] } | null;
  /** Says beside a clicked path that it names no file, for a moment. */
  declare _unfound: string | null;
  /** Paths written in replies open: inline code naming a file under the session's folder, and any absolute path `fileFinder` finds. */
  declare linkifyPaths: boolean;
  /**
   * How large the Chat draws its text, and the spacing that goes with it: 1
   * as designed. Unset, the page's `--adroit-chat-font-scale` says, if it does.
   */
  declare fontScale: number | null;
  /** The name the user gave the session here, until the agent reports a title after it. */
  declare _localTitle: string | null;
  declare _state: ChatState | null;
  /**
   * Where the prompt's text is written: the built-in input when null. The
   * Chat writes its draft into an input it is given, and stops listening to
   * the one before; the host owns the input's lifetime.
   */
  declare promptInput: PromptInput | null;
  #resolveEpoch = 0;
  /** Which of the open asks is shown, when there are several. */
  declare _askIndex: number;
  /** The composer is shown though the agent waits on an answer. */
  declare _composeInstead: boolean;
  /** The setting whose choices the composer's pick shows open. */
  declare _openPick: string | null;
  /** What opened the panel of what fills the context window, for focus to go back to; none while it is closed. */
  declare _contextFrom: "ring" | "input" | null;
  /** The panel of the MCP servers is open. */
  declare _mcpOpen: boolean;
  /** Reads the MCP servers again while one is about to stand otherwise. */
  #mcpAgain: ReturnType<typeof setTimeout> | null = null;
  /** The subagent whose transcript lies over the conversation, and the entry that started it. */
  declare _sheet: Sheet | null;
  /** The progress rows under way that are out of view, by id: a line over the composer stands for each. */
  declare _progressAway: ReadonlySet<string>;
  /**
   * The host's completions, after the Chat's own for the agent's `/`
   * commands: what follows each provider's trigger is completed from what it
   * answers. The Chat reads no files itself; paths come from a provider.
   */
  declare completionProviders: CompletionProvider[];
  /**
   * Slash commands the host runs itself: `/` offers them before the agent's,
   * and a prompt that is one of them is never sent; the Chat dispatches
   * `host-command` with `{ name, input }` instead.
   */
  declare hostCommands: AvailableCommand[];
  /** The mentions in the draft are being read before it is sent. */
  declare _resolving: boolean;
  /** Why the draft was not sent, until the user sends again or dismisses it. */
  declare _unsent: string[];
  /**
   * A sign-in the user started: a terminal one waiting for them to finish
   * it, or one asking for an API key, which is only ever in its field.
   */
  declare _signInStep:
    | { method: SignInMethod; command: string | null }
    | { method: SignInMethod; key: true }
    | null;
  /**
   * Runs a terminal sign-in method for the user, as in a terminal it opens;
   * resolves with the command for the user to run themselves when it could
   * not, or null when it did. Without one, the Chat shows the method's
   * arguments to run.
   */
  declare terminalSignIn: ((method: SignInMethod) => Promise<string | null>) | null;
  /** The longest side, in pixels, an attached image is scaled down to before it is sent. */
  declare imageMaxDimension: number;
  /**
   * Shows an image the user clicked on its own: true, or `preventDefault` on
   * the `open-image` event, says it was. Unhandled, the Chat shows it over
   * itself.
   */
  declare openImage: ((image: OpenImage) => boolean | undefined) | null;
  /** What the host does with an image the Chat shows over itself: open, reveal, copy, share. */
  declare imageActions: ImageActions | null;
  /** Lets the user choose images, as the host's own file dialog; a file input without one. */
  declare pickImages: (() => Promise<Array<Blob | { refused: string }>>) | null;
  /**
   * The context each prompt the user sends goes with: text the agent reads
   * with it that is never the user's message, asked once for each prompt and
   * sent only to an agent that is given context.
   */
  declare promptContext: PromptContext | null;
  declare _attachments: AttachedImage[];
  /** Files that could not be attached, and why, until the user dismisses them. */
  declare _rejected: Array<{ id: string; text: string }>;
  /** Files are dragged over the Chat. */
  declare _dropping: boolean;
  /** Images were offered to an agent that takes none, and the composer says so for a moment. */
  declare _noImages: boolean;
  #noImagesTimer: ReturnType<typeof setTimeout> | null = null;
  /** The image shown over the Chat, when the host does not open it, and those it came with. */
  declare _lightbox: { image: OpenImage; images: readonly OpenImage[] } | null;
  /** Every image of a prompt laid out over the Chat: a sent one's, or those attached to the next. */
  declare _imageList:
    | { from: "message"; images: readonly OpenImage[] }
    | { from: "attachment" }
    | null;
  /**
   * The focused transcript takes Vim's keys: a cursor over its items, a
   * search, folding and copying. Off, it takes none of them, and a host
   * drives the same through `transcript`.
   */
  declare transcriptKeys: boolean;
  /** The search field is open, to search down for 1 and up for -1. */
  declare _searching: 1 | -1 | null;

  #controller: ChatController | null = null;
  #unsubscribe: (() => void) | null = null;
  #follower: Follower | null = null;
  #touchScroll: TouchScroll | null = null;
  /** Which rows of the conversation are drawn: its end, and what was scrolled back to. */
  #rows = new DrawnRows();
  /** How many rows the conversation had when last drawn, drawn or not. */
  #rowCount = 0;
  #tools = new Set<string>();
  /** Errors the user opened the details of, by where they are shown. */
  #errors = new Set<string>();
  /** Tool box sections the user switched against `toolWrap`, by call and section. */
  #rewrapped = new Set<string>();
  /** The view the user switched a tool's output to, by the box and its views; the first when none. */
  #views = new Map<string, string>();
  /** Thinking the user opened (true) or folded (false), whatever it would be otherwise. */
  #thoughts = new Map<string, boolean>();
  /** Messages between sessions the user switched to what the agent saw of them. */
  #originals = new Set<string>();
  #cards = new Set<string>();
  /** Prompts the user folded to their first line. */
  #prompts = new Set<string>();
  /** The compactions whose folded conversation the user opened. */
  #unfolded = new Set<string>();
  #inputState: InputState = inputStateOf(null);
  #asking = false;
  /** Counts the sign-ins asked for, so that a terminal told of late is not taken for the next one's. */
  #signInAsked = 0;
  #askFocused = false;
  /** The thinking tokens of each turn, by the turn's last reply. */
  #replyTokens = new Map<string, number>();
  #dark = matchMedia("(prefers-color-scheme: dark)");
  /** Matches a device worked by touch alone, where no key is named: there is none to press. */
  #touch = matchMedia("(hover: none) and (pointer: coarse)");
  readonly #keys = new TranscriptKeys();
  // Highlights are named in the document, not the shadow root, so each Chat takes names of its own.
  readonly #highlights = {
    all: `adroit-chat-match-${++searchers}`,
    current: `adroit-chat-match-current-${searchers}`,
  };
  readonly #nav = new TranscriptNavigator(
    {
      scroller: () => this.renderRoot.querySelector<HTMLElement>(".parts"),
      settle: () => this.#follower?.settle(),
      copiedText: (item) => {
        const state = this._state;
        const id = item.dataset.entry;
        const entry = state && id ? state.entries.find((e) => e.id === id) : undefined;
        return state && entry ? copiedText(entry, state) : null;
      },
      copy: (text) =>
        this.imageActions?.copyText
          ? this.imageActions.copyText(text)
          : navigator.clipboard.writeText(text),
      focusInput: () => this.focusInput(),
      toEnd: () => this.scrollToEnd(),
      drawAll: async () => {
        this.#rows.all();
        this.requestUpdate();
        await this.updateComplete;
      },
      toStart: async () => {
        this.scrollToStart();
        await this.updateComplete;
      },
      openSearch: (direction) => {
        this._searching = direction;
      },
      changed: () => this.requestUpdate(),
    },
    this.#highlights,
  );

  constructor() {
    super();
    this.connection = null;
    this.markdown = {};
    this.toolRenderer = null;
    this.cwd = null;
    this.startedWith = null;
    this.files = null;
    this.imageBaseUrl = null;
    this.openTools = false;
    this.keymap = null;
    this.foldThinking = false;
    this.toolWrap = "wrap";
    this.openLocation = null;
    this.openLink = null;
    this.openPeer = null;
    this.openLocationEnabled = false;
    this.fileFinder = null;
    this._pick = null;
    this._unfound = null;
    this.references = null;
    this.linkifyPaths = true;
    this.fontScale = null;
    this._localTitle = null;
    this._state = null;
    this.promptInput = null;
    this._askIndex = 0;
    this._composeInstead = false;
    this._resolving = false;
    this._unsent = [];
    this._openPick = null;
    this._mcpOpen = false;
    this._contextFrom = null;
    this._sheet = null;
    this._progressAway = new Set();
    this.completionProviders = [];
    this.hostCommands = [];
    this._signInStep = null;
    this.terminalSignIn = null;
    this.imageMaxDimension = IMAGE_MAX_DIMENSION;
    this.openImage = null;
    this.imageActions = null;
    this.pickImages = null;
    this.promptContext = null;
    this.transcriptKeys = true;
    this._searching = null;
    this._attachments = [];
    this._rejected = [];
    this._dropping = false;
    this._noImages = false;
    this._lightbox = null;
    this._imageList = null;
    this.#composer.bind(this.#builtIn);
  }

  /** Unfinished composer text, for the host to keep with its conversation. */
  get draft(): string {
    return this.#composer.draft;
  }

  set draft(text: string) {
    if (text === this.#composer.draft) return;
    this.#cancelDraftResolution();
    this.#composer.setDraft(text);
  }

  readonly #builtIn = new TextareaPromptInput();

  /** The input the composer takes its text from: the host's, or the built-in one. */
  get #input(): PromptInput {
    return this.promptInput ?? this.#builtIn;
  }

  readonly #composer = new Composer({
    providers: () => this.#providers,
    commandProvider: () => this.#commandProvider,
    commands: () => this.#commands,
    keymap: () => this.effectiveKeymap,
    references: () => this.references,
    history: () => promptTexts(this._state?.entries ?? []),
    attach: (files) => void this.attach(files),
    submit: () => void this.#submit(),
    stopKey: (e) => this.#stopKey(e),
    cancelResolution: () => this.#cancelDraftResolution(),
    draftChanged: (text) => {
      this.#redrawComposer();
      this.dispatchEvent(
        new CustomEvent<DraftChange>("draft-change", {
          detail: { text },
          bubbles: true,
          composed: true,
        }),
      );
    },
    changed: () => this.#redrawComposer(),
    inputClosed: () => this.#inputClosed(),
  });

  /** What is to be drawn changed in the composer alone; the transcript stays as it was drawn. */
  #composerOnly = false;

  /**
   * Draws the composer again without the transcript over it, which can be
   * long and would otherwise be laid out anew at each character written.
   */
  #redrawComposer(): void {
    const only = this.#composerOnly || !this.isUpdatePending;
    this.requestUpdate();
    this.#composerOnly = only;
  }

  override requestUpdate(...change: Parameters<LitElement["requestUpdate"]>): void {
    // Lit asks for the first update from its constructor, before this class's fields are there.
    if (#composerOnly in this) this.#composerOnly = false;
    super.requestUpdate(...change);
  }

  /** Goes back to the built-in input, with the draft the closed one held, and tells the host. */
  #inputClosed(): void {
    const input = this.promptInput;
    if (!input) return;
    const focused =
      this.renderRoot instanceof ShadowRoot && this.renderRoot.activeElement === input.field;
    this.promptInput = null;
    if (focused) void this.updateComplete.then(() => this.#builtIn.focus());
    this.dispatchEvent(
      new CustomEvent<PromptInputClosed>("prompt-input-closed", {
        detail: { input },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #cancelDraftResolution(): void {
    this.#resolveEpoch++;
    this.#composer.mentions.abort();
    this._resolving = false;
  }

  /** The Chat's own provider, the agent's `/` commands, then the host's. */
  get #providers(): CompletionProvider[] {
    return [this.#commandProvider, ...this.completionProviders];
  }

  #commandProvider = commandProvider(() => this.#commands);

  /** The agent's commands, with the Chat's own and the host's, the host's standing over both. */
  get #commands(): AvailableCommand[] {
    const own = [
      ...(this.#controller?.canReadContext ? [CONTEXT_COMMAND] : []),
      ...(this.#controller?.canManageMcp ? [MCP_COMMAND] : []),
    ];
    return withHostCommands(withHostCommands(this._state?.commands ?? [], own), this.hostCommands);
  }

  /**
   * What the providers of `trigger` complete `query` with, merged: the same
   * providers the composer asks, for a host that shows them its own way.
   */
  async complete(trigger: string, query: string, signal?: AbortSignal): Promise<CompletionItem[]> {
    const asks = completionAsks(this.#providers, trigger, query);
    return completeAll(asks, signal ?? new AbortController().signal);
  }

  /**
   * The controller of the session shown; none before a connection is set.
   * `controller-change` is dispatched when a new connection replaces it.
   */
  get controller(): ChatController | null {
    return this.#controller;
  }

  /**
   * Sends `text`, with any images, as a prompt, as the composer does. Sent
   * while the agent works, it goes to be taken into the work under way.
   */
  send(text: string, options: SendOptions = {}): void {
    // Without images of its own, a prompt takes the ones attached in the composer.
    if (options.images === undefined && this._attachments.length > 0) {
      const images = this._attachments.map(({ data, mimeType }) => ({ data, mimeType }));
      this.clearAttachments();
      this.send(text, { ...options, images });
      return;
    }
    const prompt = promptOf(text, options);
    if (prompt) this.#controller?.send(prompt);
  }

  /** Stops the work running, as the stop key does in the Chat. */
  /** The agent takes images with a prompt (ACP's prompt capabilities): images can be attached. */
  get imagesAllowed(): boolean {
    return this.connection?.promptCapabilities?.image === true;
  }

  /** The images attached to the next prompt, in the order attached. */
  get attachments(): readonly AttachedImage[] {
    return this._attachments;
  }

  /**
   * Attaches `files` to the next prompt: each image scaled down to
   * `imageMaxDimension`; a file that is no image the agent takes is listed as
   * refused instead. While the agent takes no images, none is attached and the
   * composer says so for a moment. A host that read a file and could not take
   * it passes `{ refused }` with why.
   */
  async attach(files: Iterable<Blob | { refused: string }>): Promise<void> {
    const offered = [...files];
    if (!this.imagesAllowed && offered.some((f) => f instanceof Blob)) {
      this.#sayNoImages();
      return;
    }
    for (const file of offered) {
      if (!(file instanceof Blob)) {
        this._rejected = [...this._rejected, { id: crypto.randomUUID(), text: file.refused }];
        continue;
      }
      const name = file instanceof File ? file.name : "image";
      const refusal = imageRefusal({ name, type: file.type, size: file.size });
      if (refusal) {
        this._rejected = [...this._rejected, { id: crypto.randomUUID(), text: refusal }];
        continue;
      }
      try {
        const read = await readImage(file, this.imageMaxDimension);
        this._attachments = [...this._attachments, { id: crypto.randomUUID(), name, ...read }];
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        this._rejected = [...this._rejected, { id: crypto.randomUUID(), text: `${name}: ${why}` }];
      }
    }
    this.#attachmentsChanged();
  }

  /** Says in the composer, for a few seconds, that the agent takes no images. */
  #sayNoImages(): void {
    this._noImages = true;
    if (this.#noImagesTimer) clearTimeout(this.#noImagesTimer);
    this.#noImagesTimer = setTimeout(() => {
      this._noImages = false;
      this.#noImagesTimer = null;
    }, NO_IMAGES_FOR);
  }

  /** Takes the attached image `id` off the next prompt. */
  removeAttachment(id: string): void {
    this._attachments = this._attachments.filter((a) => a.id !== id);
    this.#attachmentsChanged();
  }

  /** Takes every attached image off the next prompt, and the refusals with them. */
  clearAttachments(): void {
    this._attachments = [];
    this._rejected = [];
    this.#attachmentsChanged();
  }

  #attachmentsChanged(): void {
    this.dispatchEvent(
      new CustomEvent<{ attachments: readonly AttachedImage[] }>("attachments-change", {
        detail: { attachments: this._attachments },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * Shows `image` on its own: the host's way, or over the Chat when the host
   * has none, where it steps through the `images` it came with.
   */
  #showImage(image: OpenImage, images: readonly OpenImage[] = []): void {
    if (this.openImage?.(image) === true) return;
    const open = this.dispatchEvent(
      new CustomEvent<OpenImage>("open-image", {
        detail: image,
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    if (!open) return;
    this._lightbox = { image, images };
    // Its keys (zoom, copy, Escape) go to the viewer at once.
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>(".lightbox adroit-image-viewer")?.focus(),
    );
  }

  /** Opens the list of every image of a prompt, its keys going to it at once. */
  #showList(list: NonNullable<AdroitChat["_imageList"]>): void {
    this._imageList = list;
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>(".image-list")?.focus(),
    );
  }

  /** Lets the user choose images to attach: the host's dialog, or the page's file input. */
  async #pick(): Promise<void> {
    if (this.pickImages) {
      await this.attach(await this.pickImages());
      return;
    }
    this.renderRoot.querySelector<HTMLInputElement>("input.pick")?.click();
  }

  stop(): void {
    if (this.#composer.mentions.resolving) this.#composer.mentions.abort();
    else if (this._state && canStop(this._state)) this.#controller?.cancel();
  }

  /** The keys in effect: `keymap` over the default, for a host to read too. */
  get effectiveKeymap(): Keymap {
    return keymapOf(this.keymap);
  }

  /** The agent is working in the foreground, or waiting on the user. */
  get working(): boolean {
    return this.#inputState.working;
  }

  /** How many asks the agent waits on the user's answer to. */
  get openAsks(): number {
    return this.#inputState.openAsks;
  }

  /** An ask is shown in the composer's place, waiting for the user's answer. */
  get asking(): boolean {
    return this.#asking;
  }

  /**
   * The session's title: the name given here, the agent's, the first
   * prompt's first line, or "New session".
   */
  get sessionTitle(): string {
    return displayTitle(this._state ?? { title: null, entries: [] }, this._localTitle);
  }

  /**
   * Renames the session to `title`: through the agent (`session/set_title`)
   * when it can; otherwise a cancelable `rename-session` event tells the
   * host, which may keep the name itself. `sessionTitle` is the name either
   * way, until the agent reports a title after it.
   */
  async rename(title: string): Promise<void> {
    const name = renameTo(title, this.sessionTitle);
    if (name === null) return;
    this._localTitle = name;
    this.#titleAtRename = this._state?.title ?? null;
    const setTitle = this.connection?.setTitle;
    if (setTitle) {
      try {
        await setTitle.call(this.connection, name);
      } catch (error) {
        console.warn("adroit-chat: the agent did not take the title", error);
      }
      return;
    }
    this.dispatchEvent(
      new CustomEvent<{ title: string }>("rename-session", {
        detail: { title: name },
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  }

  /** The agent's title when the user last renamed the session. */
  #titleAtRename: string | null = null;
  /** The title last told by `title-change`. */
  #toldTitle: string | null = null;

  /** Tells the host, by `title-change`, when the title shown has changed. */
  #titleChanged(): void {
    const agent = this._state?.title ?? null;
    this._localTitle = keptName(this._localTitle, agent, this.#titleAtRename);
    const title = titleToTell(this.sessionTitle, this.#toldTitle);
    if (title === null) return;
    this.#toldTitle = title;
    this.dispatchEvent(
      new CustomEvent<{ title: string }>("title-change", {
        detail: { title },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** Shows the composer though the agent waits on an answer, or the ask again. */
  composeInstead(compose = true): void {
    this._composeInstead = compose;
  }

  /** The slash commands the agent offers. */
  get commands(): AvailableCommand[] {
    return this.#inputState.commands;
  }

  /**
   * Moves focus to the input: the ask shown in the composer's place, or else
   * the element in the `composer` slot, or the prompt input.
   */
  focusInput(): void {
    const asking = this.renderRoot.querySelector<HTMLElement>(".asking");
    if (asking) {
      asking.focus();
      return;
    }
    const slotted = this.querySelector<HTMLElement>(':scope > [slot="composer"]');
    if (slotted) slotted.focus();
    else this.#input.focus();
  }

  /** Moves focus to the transcript, where the keys scroll it and answer asks. */
  focusTranscript(): void {
    this.renderRoot.querySelector<HTMLElement>(".parts")?.focus();
  }

  /**
   * Brings the list of the work running in the background into view, its
   * first line focused, as the header's count of it asks.
   */
  showBackground(): void {
    const line = this.renderRoot.querySelector<HTMLElement>(".bg-list .bg-item");
    line?.scrollIntoView({ block: "nearest" });
    line?.focus();
  }

  /**
   * Shows the entry `id` of the conversation at the top of the view, the
   * transcript focused and its cursor on it, whatever was over it taken away
   * and whatever it is folded in opened. Resolves whether the conversation
   * told so far holds it.
   */
  async showEntry(id: string): Promise<boolean> {
    const entries = this._state?.entries ?? [];
    const starter = entries.findIndex(
      (entry) => entry.kind === "tool" && startedSubagent(entry) === id,
    );
    const index = starter < 0 ? entries.findIndex((entry) => entry.id === id) : starter;
    const entry = entries[index];
    if (!entry) return false;
    this._sheet = null;
    this.#sheetFromList = false;
    const fold = compacted(entries).find((f) => f.start <= index && index < f.end);
    if (fold) this.#unfolded.add(fold.compactionId);
    this.#rows.all();
    this.requestUpdate();
    await this.updateComplete;
    const named = CSS.escape(entry.id);
    const shown = this.renderRoot
      .querySelector<HTMLElement>(
        `.parts-inner [data-entry="${named}"], .parts-inner [data-at="${named}"]`,
      )
      ?.closest<HTMLElement>(".part");
    if (!shown) return false;
    this.#follower?.settle();
    this.renderRoot.querySelector<HTMLElement>(".parts")?.focus({ preventScroll: true });
    this.#nav.showElement(shown);
    this.#follower?.settle();
    this.#tellPromptInView();
    return true;
  }

  /** Lays the transcript of subagent `sessionId` over the conversation; false when there is none. */
  showSubagent(sessionId: string): boolean {
    const state = this._state;
    if (!state?.subagents[sessionId]) return false;
    this.#openSheet(sessionId, this.#announcedAt(state, sessionId));
    return true;
  }

  /** Lays the output of shell `terminalId` over the conversation; false when there is none. */
  showTerminal(terminalId: string): boolean {
    if (!this._state?.terminals[terminalId]) return false;
    this.#openShell(terminalId);
    return true;
  }

  #promptInView: string | null = null;

  /**
   * The id of the user's prompt the top of the view belongs to, or the last
   * one while the newest output is followed; none before the first prompt.
   */
  get promptInView(): string | null {
    return this.#promptInView;
  }

  /** Tells the host once the prompt in view is another. */
  #tellPromptInView(): void {
    const now = this.#readPromptInView();
    if (now === this.#promptInView) return;
    this.#promptInView = now;
    this.dispatchEvent(
      new CustomEvent<{ id: string | null }>("prompt-in-view-change", {
        detail: { id: now },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #readPromptInView(): string | null {
    const entries = this._state?.entries ?? [];
    let at = entries.length - 1;
    const scroller = this.renderRoot.querySelector<HTMLElement>(".parts");
    if (scroller && this.#follower?.following === false) {
      const top = scroller.getBoundingClientRect().top;
      // Half a line down, so that a prompt put at the top counts, its box off by a fraction or not.
      // An unfolded compaction is read by what it holds, not as one row.
      const part = [
        ...scroller.querySelectorAll<HTMLElement>(
          ".parts-inner > .part:not(:has(.history)), .history > .part, .folded-body > .summary",
        ),
      ].find((one) => one.getBoundingClientRect().bottom > top + 8);
      const named =
        part?.querySelector<HTMLElement>(":scope > [data-at]")?.dataset.at ??
        part?.closest<HTMLElement>("[data-entry]")?.dataset.entry;
      const found = entries.findIndex((entry) => entry.id === named);
      if (found >= 0) at = found;
    }
    return entries.slice(0, at + 1).findLast((entry) => promptBlocks(entry) !== null)?.id ?? null;
  }

  /** Scrolls the transcript to its start, as a reader going back up does, every row drawn. */
  scrollToStart(): void {
    this.#rows.all();
    this.requestUpdate();
    this.#follower?.toStart();
    void this.updateComplete.then(() => this.#follower?.toStart());
  }

  /**
   * Draws earlier rows once the view, read back, is within a few screens of
   * the first one drawn, and asks for the history before them while there are
   * still rows to draw, so that neither is waited for at the first row.
   * Asked only on a scroll, not after a draw: until the Follower has moved
   * the view down past the rows drawn above, it still reads as near them, and
   * every row would be drawn at once. Its move is a scroll, which asks again
   * from where the view has settled. A page of earlier history may move
   * nothing, and is followed up by `#readOnOncePlaced`.
   *
   * Nothing is drawn above while the view is scrolled by touch: the Follower
   * could not move it past what was drawn, and the reader would be carried
   * back by all of it, near the first row still, and by more each time. Asked
   * again once the view rests.
   */
  #drawEarlierIfNear(): void {
    const scroller = this.renderRoot.querySelector<HTMLElement>(".parts");
    if (!scroller?.clientHeight) return;
    this.#follower?.settle();
    if (this.#follower?.following !== false || this.#touchScroll?.moving) return;
    const ahead = this.#touch.matches ? SCREENS_AHEAD_BY_TOUCH : SCREENS_AHEAD;
    if (scroller.scrollTop > ahead * scroller.clientHeight) return;
    if (this.#rows.earlier(this.#rowCount)) this.requestUpdate();
    if (this.#rows.hidden(this.#rowCount) < ROWS_AHEAD) this.#loadEarlier();
  }

  /** Asks the connection for the history before the first row, when it may hold more of it. */
  #loadEarlier(): void {
    if (this._state?.earlier?.status === "more") void this.#controller?.loadEarlier();
  }

  /**
   * Asks for more, if the view still needs it, once a page of earlier history
   * that was told has been drawn and the view has settled. The page may have
   * folded into a row already shown, and then neither a scroll nor a resize
   * comes to ask.
   */
  #readOnOncePlaced(before: ChatState | null | undefined): void {
    const earlier = this._state?.earlier;
    // Compared by identity: a page told at once is never seen loading. One that failed is not asked again.
    if (!before?.earlier || before.earlier === earlier || earlier?.status !== "more") return;
    requestAnimationFrame(() => {
      this.#drawEarlierIfNear();
      this.#fillIfShort();
    });
  }

  /** Whether history before what is shown may still come, so that nothing shown is not yet the conversation's start. */
  #earlierAwaited(state: ChatState): boolean {
    return state.earlier?.status === "more" || state.earlier?.status === "loading";
  }

  /** The transcript, after a line that says where its earlier history stands once every row is drawn. */
  #transcriptFromStart(state: ChatState): unknown {
    const transcript = this.#transcript(state);
    const earlier = state.earlier;
    const line =
      earlier && this.#rows.hidden(this.#rowCount) === 0 ? this.#earlier(earlier) : nothing;
    // One template whatever the line shows: another would draw every row anew,
    // and what is read would be lost from under the reader.
    return html`${line}${transcript}`;
  }

  #earlier(earlier: Earlier): unknown {
    switch (earlier.status) {
      case "loading":
        return html`<div class="earlier loading" role="status">
          ${icon("loader", 12)}<span class="shimmer">Loading earlier messages…</span>
        </div>`;
      case "start":
        return html`<div class="earlier start">The start of the conversation</div>`;
      case "failed":
        return html`<div class="unsent earlier-error" role="alert">
            ${icon("alertCircle", 12)}
            <span class="why">Could not load earlier messages: ${earlier.error.summary}</span>
            ${this.#errorSwitch("earlier")}
            <button
              type="button"
              class="retry"
              title="Try again"
              aria-label="Try again"
              @click=${() => {
                this.#errors.delete("earlier");
                void this.#controller?.loadEarlier();
              }}
            >${icon("refresh", 11)}</button>
          </div>
          ${this.#errorOpened("earlier", earlier.error)}`;
      default:
        return nothing;
    }
  }

  /**
   * Scrolls the transcript to its newest output, where it follows what
   * comes in again.
   */
  scrollToEnd(): void {
    this.#follower?.toEnd();
  }

  /**
   * Scrolls the transcript by a line, half its view or a page, down for 1
   * and up for -1, as a reader's keys do: away from the end it stops
   * following what comes in, and back at the end it follows again.
   */
  scrollTranscript(amount: ScrollAmount, direction: 1 | -1): void {
    this.#nav.scroll(amount, direction);
  }

  /**
   * The transcript's cursor, search, folding and copying, as its keys drive
   * them, for a host to drive itself.
   */
  get transcript(): TranscriptNavigator {
    return this.#nav;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    registerAnimatedProperties();
    this.#dark.addEventListener("change", this.#retheme);
    this.#touch.addEventListener("change", this.#retheme);
    this.addEventListener("keydown", this.#onKey);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#composer.mentions.abort();
    this.#dark.removeEventListener("change", this.#retheme);
    this.#touch.removeEventListener("change", this.#retheme);
    this.removeEventListener("keydown", this.#onKey);
    this.#nav.clearSearch();
    this.#follower?.dispose();
    this.#progressWatch?.disconnect();
    this.#progressWatch = null;
    this.#progressSeen.clear();
    this.#touchScroll?.dispose();
    this.#touchScroll = null;
    if (this.#leaving !== null) clearTimeout(this.#leaving);
    this.#leaving = null;
    if (this.#mcpAgain !== null) clearTimeout(this.#mcpAgain);
    this.#mcpAgain = null;
    this.#follower = null;
  }

  protected override firstUpdated(): void {
    const root = this.renderRoot as ShadowRoot;
    const matches = new CSSStyleSheet();
    matches.replaceSync(`
      ::highlight(${this.#highlights.all}) { background: var(--wait-tint); color: inherit; }
      ::highlight(${this.#highlights.current}) { background: var(--wait); color: var(--ground); }
    `);
    this.#sheets = [markdownSheet(), ...root.adoptedStyleSheets, matches];
    this.#adoptInputStyles();
  }

  /** The Chat's own style sheets, before those of the prompt input. */
  #sheets: CSSStyleSheet[] | null = null;

  #adoptInputStyles(): void {
    const root = this.renderRoot;
    if (!this.#sheets || !(root instanceof ShadowRoot)) return;
    const own = (this.#input.styles ?? []).flatMap((s) => {
      const sheet = s instanceof CSSStyleSheet ? s : s.styleSheet;
      return sheet ? [sheet] : [];
    });
    root.adoptedStyleSheets = [...this.#sheets, ...own];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    this.#follower?.drawing();
    if (changed.has("fontScale")) {
      const scale = fontScaleProperty(this.fontScale);
      if (scale === null) this.style.removeProperty(FONT_SCALE_PROPERTY);
      else this.style.setProperty(FONT_SCALE_PROPERTY, scale);
    }
    if (changed.has("_composeInstead")) this.#inputChanged();
    if (changed.has("promptInput")) {
      this.#composer.bind(this.#input);
      this.#adoptInputStyles();
    }
    if (changed.has("references")) this.#composer.referencesChanged();
    if (changed.has("_state") || changed.has("_localTitle")) this.#titleChanged();
    // Back at the newest output, what comes next lets go of the rows drawn for
    // reading back; away from it, what comes next takes no row from the reader.
    if (changed.has("_state") && this.#follower) {
      if (this.#follower.following) this.#rows.letGo();
      else this.#rows.hold(this.#rowCount);
    }
    if (changed.has("_state") || changed.has("_mcpOpen")) this.#followMcp();
    if (changed.has("connection")) {
      this._contextFrom = null;
      this._mcpOpen = false;
      this.#composer.resetRecall();
      this.#cancelDraftResolution();
      this.#unsubscribe?.();
      this.#controller?.dispose();
      this.#controller = this.connection ? new ChatController(this.connection) : null;
      if (this.#controller) {
        this.#controller.promptContext = (prompt) => this.promptContext?.(prompt) ?? [];
      }
      this._state = this.#controller?.state ?? null;
      this.#endSignInStep();
      this.#inputChanged();
      this.#unsubscribe =
        this.#controller?.subscribe((state) => {
          this._state = state;
          if (!state.signIn) this.#endSignInStep();
          this.#inputChanged();
        }) ?? null;
      this.dispatchEvent(new CustomEvent("controller-change", { bubbles: true, composed: true }));
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    this.#viewInput();
    this.toggleAttribute("data-can-open", this.#canOpen);
    // A menu of files opens with its first one focused, for the keys to move from.
    if (changed.has("_pick") && this._pick && !changed.get("_pick")) {
      this.renderRoot.querySelector<HTMLElement>(".file-menu [role=menuitem]")?.focus();
    }
    // The chosen completion stays in view as it moves, and as items come or go.
    if (this.#composer.completion !== this.#shownCompletion) {
      this.#shownCompletion = this.#composer.completion;
      this.renderRoot
        .querySelector<HTMLElement>(".commands .command.selected")
        ?.scrollIntoView({ block: "nearest" });
    }
    this.#redrawLater();
    this.#watchProgress();
    this.#fadeBackground();
    const area = this.renderRoot.querySelector<HTMLElement>(".asking");
    // An ask that takes the composer's place takes its focus too.
    if (area && !this.#askFocused && this.#hasFocus()) area.focus();
    this.#askFocused = area !== null;
    void changed;
    const scroller = this.renderRoot.querySelector<HTMLElement>(".parts");
    const inner = this.renderRoot.querySelector<HTMLElement>(".parts-inner");
    const floor = this.renderRoot.querySelector<HTMLElement>(".parts-floor");
    if (scroller && inner && floor && !this.#follower) {
      this.#follower = new Follower(
        scroller,
        inner,
        floor,
        this.renderRoot.querySelector(".jump-latest"),
        () => this.#fillIfShort(),
      );
      this.#touchScroll = new TouchScroll(scroller, () => this.#drawEarlierIfNear());
    }
    // Another connection is another conversation: nothing read in the last one is left to keep in place.
    if (changed.has("connection")) this.#follower?.toEnd();
    else this.#follower?.drawn();
    this.#nav.redraw();
    if (changed.has("_state")) {
      this.#tellPromptInView();
      this.#readOnOncePlaced(changed.get("_state") as ChatState | null | undefined);
      const before = changed.get("_state");
      if (before && this._state && isWorking(before) && !isWorking(this._state)) this.#lookAgain();
    }
    if (changed.has("_searching") && this._searching !== null) {
      this.renderRoot.querySelector<HTMLInputElement>(".transcript-search input")?.focus();
    }
  }

  /** Draws more rows at the end while those drawn do not fill the view, which then could not be scrolled back. */
  #fillIfShort(): void {
    if (!this.#follower?.short) return;
    if (this.#rows.widen(this.#rowCount)) this.requestUpdate();
    else this.#loadEarlier();
  }

  #searchKey = (e: KeyboardEvent): void => {
    if (e.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
    e.preventDefault();
    e.stopPropagation();
    const direction = this._searching ?? 1;
    const query = e.target instanceof HTMLInputElement ? e.target.value : "";
    this._searching = null;
    this.focusTranscript();
    if (e.key === "Enter" && query !== "") void this.#nav.search(query, direction);
    else this.#nav.clearSearch();
  };

  #search(): unknown {
    const found = this.#nav.found;
    if (this._searching !== null) {
      return html`<div class="transcript-search">
        <span class="search-mark">${this._searching > 0 ? "/" : "?"}</span
        ><input
          aria-label="Search the transcript"
          spellcheck="false"
          @keydown=${this.#searchKey}
          @blur=${() => {
            this._searching = null;
          }}
        />
      </div>`;
    }
    if (!found) return nothing;
    return html`<div class="transcript-search found" role="status">
      <span class="search-mark">${icon("search", 12)}</span
      ><span class="query">${found.query}</span
      ><span class="count">${found.matches === 0 ? "No match" : found.current === 0 ? `${found.matches}` : `${found.current}/${found.matches}`}</span>
    </div>`;
  }

  #retheme = (): void => this.requestUpdate();

  /** Files can be opened: the host said so, or gave `openLocation`. */
  get #canOpen(): boolean {
    return this.openLocationEnabled || this.openLocation !== null;
  }

  #lookup: PathLookup | null = null;

  /** What the host's finder answered of the paths in replies, when they are to be linked. */
  get #replyPaths(): PathLookup | null {
    const finder = this.fileFinder;
    if (!finder || !this.#canOpen || !this.linkifyPaths) return null;
    if (this.#lookup?.finder !== finder) this.#lookup = new PathLookup(finder);
    return this.#lookup;
  }

  /** Looks again, once a turn has ended, for the files its replies named before they were written. */
  #lookAgain(): void {
    this.#lookup?.recheck();
    for (const view of this.renderRoot.querySelectorAll<MarkdownView>(".agent adroit-markdown")) {
      view.lookAgain();
    }
  }

  /**
   * Opens `location`, clicked at `anchor`: a relative path goes through the
   * host's file finder first, when it gave one.
   */
  #open(
    location: Location,
    source: OpenLocation["source"],
    toolCallId?: string,
    anchor?: Element | null,
  ): void {
    const finder = this.fileFinder;
    const absolute = parseLocation(location.path, null)?.absolutePath !== undefined;
    if (!finder || absolute || !this._state) {
      this.#send(location, source, toolCallId);
      return;
    }
    const open = (file: string): void =>
      this.#send({ ...location, absolutePath: file }, source, toolCallId);
    resolveLocation(location, this.cwd, sessionFiles(this._state, this.cwd), finder).then(
      (found) => {
        this.#anchor = anchor ?? null;
        const [only] = found;
        if (only !== undefined && found.length === 1) open(only);
        else if (found.length === 0) this.#sayUnfound(`No file found for ${location.path}`);
        else this._pick = { location, open, files: found };
      },
      (error: unknown) => {
        this.#anchor = anchor ?? null;
        const why = error instanceof Error ? error.message : String(error);
        this.#sayUnfound(`Could not look for ${location.path}: ${why}`);
      },
    );
  }

  /** The path the menu or the note of a resolution is drawn at. */
  #anchor: Element | null = null;
  #unfoundTimer: ReturnType<typeof setTimeout> | null = null;

  #sayUnfound(text: string): void {
    this._pick = null;
    this._unfound = text;
    if (this.#unfoundTimer !== null) clearTimeout(this.#unfoundTimer);
    this.#unfoundTimer = setTimeout(() => {
      this._unfound = null;
      this.#unfoundTimer = null;
    }, UNFOUND_NOTE_MS);
  }

  /** Where a box drawn at the clicked path goes in the Chat: under it, or over it near the bottom. */
  #atAnchor(): string {
    const chat = this.renderRoot.querySelector<HTMLElement>(".chat");
    if (!this.#anchor?.isConnected || !chat) return "left: 12px; bottom: 12px";
    const box = chat.getBoundingClientRect();
    const at = this.#anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(at.left - box.left, box.width - PICK_WIDTH - 8));
    return at.bottom - box.top > box.height * 0.6
      ? `left: ${left}px; bottom: ${box.bottom - at.top + 4}px`
      : `left: ${left}px; top: ${at.bottom - box.top + 4}px`;
  }

  #closePick(focusAnchor: boolean): void {
    this._pick = null;
    if (focusAnchor && this.#anchor instanceof HTMLElement) this.#anchor.focus();
  }

  /** The menu's keys: the arrows, Home and End move between the files; Escape closes it. */
  #onPickKey = (e: KeyboardEvent): void => {
    const items = [...this.renderRoot.querySelectorAll<HTMLElement>(".file-menu [role=menuitem]")];
    const target = e.composedPath()[0];
    const at = target instanceof HTMLElement ? items.indexOf(target) : -1;
    const moves: Record<string, number> = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      Home: 0,
      End: items.length - 1,
    };
    const next = moves[e.key];
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.#closePick(true);
    } else if (next !== undefined && items.length > 0) {
      e.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    }
  };

  /** The menu of the files a clicked path may name, and the note that it names none. */
  #resolution(): unknown {
    const pick = this._pick;
    const menu = pick
      ? html`<div
          class="file-menu"
          role="menu"
          aria-label="Open which ${pick.location.path}"
          style=${this.#atAnchor()}
          @keydown=${this.#onPickKey}
          @focusout=${(e: FocusEvent) => {
            const box = e.currentTarget as HTMLElement;
            if (!(e.relatedTarget instanceof Node && box.contains(e.relatedTarget))) {
              this.#closePick(false);
            }
          }}
        >
          <div class="file-menu-head">Open which <code>${pick.location.path}</code>?</div>
          ${pick.files.map(
            (file) => html`<button
              role="menuitem"
              class="file-menu-item"
              title=${file}
              @click=${() => {
                this.#closePick(true);
                pick.open(file);
              }}
            >
              ${icon("file", 13)}<span>${relativeTo(this.cwd, file)}</span>
            </button>`,
          )}
        </div>`
      : nothing;
    const note = this._unfound
      ? html`<div class="unfound" role="status" style=${this.#atAnchor()}>${this._unfound}</div>`
      : nothing;
    return html`${menu}${note}`;
  }

  /** Asks the host to open `location`; the Chat does nothing else with it. */
  #send(location: Location, source: OpenLocation["source"], toolCallId?: string): void {
    const detail: OpenLocation = { ...location, source, ...(toolCallId ? { toolCallId } : {}) };
    if (this.openLocation?.(detail) === true) return;
    this.dispatchEvent(
      new CustomEvent<OpenLocation>("open-location", {
        detail,
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  }

  #openUrl(url: string): void {
    if (this.openLink?.(url) === true) return;
    this.dispatchEvent(
      new CustomEvent<{ url: string }>("open-link", {
        detail: { url },
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  }

  /** A path written in the Chat, drawn as a link when the host opens files. */
  #pathLink(written: string, source: OpenLocation["source"], toolCallId?: string): unknown {
    const location = parseLocation(written, this.cwd);
    if (!this.#canOpen || !location) return written;
    return html`<a
      class="loc"
      href="#"
      title="Open ${location.absolutePath ?? location.path}"
      @click=${(e: Event) => {
        e.preventDefault();
        this.#open(location, source, toolCallId, e.currentTarget as Element);
      }}
    >${written}</a>`;
  }

  /**
   * Links in the transcript's Markdown never navigate the webview: files go
   * to the host as `open-location`, web and mail links as `open-link`; a
   * path written in a reply, in inline code or found by the host, opens too.
   */
  #onTranscriptClick = (e: MouseEvent): void => {
    const path = e.composedPath().filter((n): n is Element => n instanceof Element);
    const inMarkdown = path.some((n) => n.classList?.contains("markdown-body"));
    // An svg block switches between its image and its code.
    const toggle = path.find((n) => n.hasAttribute("data-svg-toggle"));
    const block = toggle?.closest<HTMLElement>(".svg-block");
    if (block) {
      e.preventDefault();
      block.dataset.svgView = block.dataset.svgView === "code" ? "image" : "code";
      return;
    }
    // A diagram drawn from the Markdown opens on its own, as an image does.
    const diagram = path.find(
      (n): n is SVGSVGElement =>
        n instanceof SVGSVGElement && n.parentElement?.matches("pre.preprocessed-mermaid") === true,
    );
    if (diagram && inMarkdown) {
      e.preventDefault();
      this.#showImage({ ...svgElementImage(diagram), name: "Diagram", source: "markdown" });
      return;
    }
    // An image the policy let into Markdown opens on its own.
    const picture = path.find((n): n is HTMLImageElement => n instanceof HTMLImageElement);
    if (picture && inMarkdown) {
      e.preventDefault();
      const src = picture.currentSrc || picture.src;
      const file = servedPath(src, this.imageBaseUrl);
      this.#showImage({
        src,
        ...(picture.alt ? { name: picture.alt } : file ? { name: file.split("/").pop() } : {}),
        ...(file ? { path: file } : {}),
        source: "markdown",
      });
      return;
    }
    const reference = path.map(linkedReference).find((r) => r !== undefined);
    if (reference !== undefined) {
      e.preventDefault();
      this.references?.open(reference);
      return;
    }
    const written = path.map(linkedPath).find((l) => l !== undefined);
    if (written) {
      e.preventDefault();
      const inCode = path.some((n) => n.tagName === "CODE");
      this.#open(written, inCode ? "code" : "link");
      return;
    }
    // arto-markdown draws a link to a file as a span carrying its target.
    const anchor = path.find(
      (n) => (n.tagName === "A" && n.hasAttribute("href")) || n.hasAttribute("data-md-link"),
    );
    if (anchor && !anchor.classList.contains("loc")) {
      const href = anchor.getAttribute("href") ?? anchor.getAttribute("data-md-link") ?? "";
      if (href.startsWith("#")) return;
      e.preventDefault();
      const target = linkTarget(href, this.cwd);
      if (target?.type === "link") this.#openUrl(target.url);
      if (target?.type === "location") {
        const mention = (anchor.textContent ?? "").startsWith("@");
        const open = (location: Location): void =>
          this.#open(location, mention ? "mention" : "link", undefined, anchor);
        if (target.named && this.fileFinder && this._state) {
          const session = sessionFiles(this._state, this.cwd);
          void namedLocation(
            target.location,
            target.named,
            this.cwd,
            session,
            this.fileFinder,
          ).then(open);
        } else {
          open(target.location);
        }
      }
      return;
    }
    const code = path.find((n) => n.tagName === "CODE");
    if (!code || !this.#canOpen || !this.linkifyPaths || path.some((n) => n.tagName === "PRE")) {
      return;
    }
    if (!path.some((n) => n.classList?.contains("agent"))) return;
    const text = code.textContent ?? "";
    const location = looksLikePath(text, this.cwd) ? parseLocation(text, this.cwd) : null;
    if (location) this.#open(location, "code", undefined, code);
  };

  /** Marks inline code that would open a file, so it reads as clickable under the pointer. */
  #onTranscriptOver = (e: PointerEvent): void => {
    if (!this.#canOpen || !this.linkifyPaths) return;
    const code = e
      .composedPath()
      .find((n): n is Element => n instanceof Element && n.tagName === "CODE");
    if (
      !code ||
      code.closest("pre") ||
      !code.closest(".message.agent") ||
      code.querySelector("a.loc")
    )
      return;
    code.classList.toggle("loc-code", looksLikePath(code.textContent ?? "", this.cwd));
  };

  #leaving: ReturnType<typeof setTimeout> | null = null;

  /**
   * Draws the Chat again when the first finished line of the background list
   * is to leave it, the first progress row falls silent, or the agent has
   * been quiet long enough for the line that says it works, the wait rounded
   * up to whole seconds: lines that finished together leave in one drawing,
   * not one each. What still runs counts on in `<adroit-elapsed>`, by itself,
   * rather than by drawing the whole Chat once a second.
   */
  #redrawLater(): void {
    if (this.#leaving !== null) clearTimeout(this.#leaving);
    this.#leaving = null;
    const now = Date.now();
    let first = Number.POSITIVE_INFINITY;
    const due = (time: number) => {
      const left = time - now;
      if (left > 0 && left < first) first = left;
    };
    const activity = this._state ? currentActivity(this._state) : null;
    if (activity?.type === "working" && activity.startedAt !== null) {
      due(activity.startedAt + WORKING_AFTER);
    }
    const held = this._state ? heldActivity(this._state) : null;
    if (held) due(held.at + WORKING_AFTER);
    for (const e of this._state?.entries ?? []) {
      if (e.kind === "background-end" && e.at) due(e.at.time + BACKGROUND_LINGER);
      if (isProgress(e) && progressState(e, now) === "running") {
        due(e.progress.at + PROGRESS_SILENCE);
      }
    }
    if (first === Number.POSITIVE_INFINITY) return;
    this.#leaving = setTimeout(
      () => {
        this.#leaving = null;
        this.requestUpdate();
      },
      Math.ceil(first / 1000) * 1000,
    );
  }

  #progressWatch: IntersectionObserver | null = null;
  /** Whether each progress row drawn is in view; null until the observer has told. */
  readonly #progressSeen = new Map<Element, boolean | null>();

  /**
   * Follows which progress rows under way are out of view: scrolled away, or
   * not drawn at all. The line that then stands for one takes its height from
   * the view's lower end, which brings no row into view, and leaving gives it
   * back, which takes none out, so the two never take turns.
   */
  #watchProgress(): void {
    const underWay = this._state ? progressUnderWay(this._state) : [];
    if (underWay.length === 0 && this.#progressSeen.size === 0) {
      if (this._progressAway.size > 0) this._progressAway = new Set();
      return;
    }
    this.#progressWatch ??= new IntersectionObserver(
      (told) => {
        for (const { target, isIntersecting } of told) {
          if (this.#progressSeen.has(target)) this.#progressSeen.set(target, isIntersecting);
        }
        this.#watchProgress();
      },
      // A sliver of the row at the edge of the view shows nothing of it.
      { root: this.renderRoot.querySelector(".parts"), rootMargin: "-4px 0px" },
    );
    const drawn = new Map<string, Element>();
    for (const row of this.renderRoot.querySelectorAll<HTMLElement>(".parts .progress-row")) {
      if (row.dataset.entry) drawn.set(row.dataset.entry, row);
    }
    const rows = new Set(underWay.flatMap((tool) => drawn.get(tool.id) ?? []));
    for (const row of this.#progressSeen.keys()) {
      if (rows.has(row)) continue;
      this.#progressWatch.unobserve(row);
      this.#progressSeen.delete(row);
    }
    for (const row of rows) {
      if (this.#progressSeen.has(row)) continue;
      this.#progressSeen.set(row, null);
      this.#progressWatch.observe(row);
    }
    const away = underWay.flatMap(({ id }) => {
      const row = drawn.get(id);
      const seen = row ? this.#progressSeen.get(row) : false;
      return (seen ?? !this._progressAway.has(id)) ? [] : [id];
    });
    const same =
      away.length === this._progressAway.size && away.every((id) => this._progressAway.has(id));
    if (!same) this._progressAway = new Set(away);
  }

  /** A length of time: counting on by itself from `since` while it runs, else `text`. */
  #elapsed(text: string, since: number | null, format = formatElapsed): unknown {
    if (since === null) return text;
    return html`<adroit-elapsed .since=${since} .format=${format}></adroit-elapsed>`;
  }

  /** Tells the host, by `input-state-change`, when what an input needs has changed. */
  #inputChanged(): void {
    const next = inputStateOf(this._state);
    const asking = this._state?.signIn != null || (next.openAsks > 0 && !this._composeInstead);
    if (sameInputState(next, this.#inputState) && asking === this.#asking) return;
    this.#inputState = next;
    this.#asking = asking;
    this.dispatchEvent(
      new CustomEvent<InputState & { asking: boolean }>("input-state-change", {
        detail: { ...next, asking },
        bubbles: true,
        composed: true,
      }),
    );
  }

  get #themeName(): "light" | "dark" {
    return this.theme ?? (this.#dark.matches ? "dark" : "light");
  }

  get #policy(): MarkdownPolicy {
    return { ...SAFE_MARKDOWN, ...this.markdown };
  }

  get #host(): MarkdownHost {
    return {
      basePath: `${(this.cwd ?? "/").replace(/\/$/, "")}/.chat.md`,
      files: this.files,
      deferredImageBaseUrl: this.imageBaseUrl,
    };
  }

  protected override render(): TemplateResult {
    const state = this._state;
    const composerOnly = this.#composerOnly;
    this.#composerOnly = false;
    return html`<div
      class="chat ${this._dropping ? "dropping" : ""}"
      @dragenter=${this.#onDrag}
      @dragover=${this.#onDrag}
      @dragleave=${(e: DragEvent) => {
        // Leaving for a part of the Chat is not leaving the Chat.
        if (!(e.relatedTarget instanceof Node && this.renderRoot.contains(e.relatedTarget))) {
          this._dropping = false;
        }
      }}
      @drop=${this.#onDrop}
    >
      <div class="parts-wrap">
        <div
          class="parts"
          tabindex="-1"
          @click=${this.#onTranscriptClick}
          @pointerover=${this.#onTranscriptOver}
          @scroll=${() => {
            if (this._pick || this._unfound) this.requestUpdate();
            this.#drawEarlierIfNear();
            this.#tellPromptInView();
          }}
        >
          ${
            !state || (state.entries.length === 0 && !this.#earlierAwaited(state))
              ? html`<slot name="empty"
                  >${state && state.pending.length > 0 ? nothing : this.#empty(state)}</slot
                >`
              : nothing
          }
          <div class="parts-floor"><div class="parts-inner">${
            composerOnly ? noChange : state ? this.#transcriptFromStart(state) : nothing
          }</div></div>
        </div>
        ${this.#search()}
        ${
          state && this._sheet
            ? "terminalId" in this._sheet
              ? this.#shellSheet(state, this._sheet.terminalId)
              : this.#sheet(state, this._sheet)
            : nothing
        }
        <button class="jump-latest" tabindex="-1" title="Go to the newest output">
          ${icon("arrowBarToDown", 14)} New output
        </button>
      </div>
      ${this.#resolution()}
      ${state ? this.#foot(state) : nothing}
      ${state ? this.#retry(state) : nothing}
      ${state?.signIn ? this.#signIn(state) : state ? this.#asks(state) : nothing}
      <slot name="composer" ?hidden=${this.#asking}>${this.#composerCard(state)}</slot>
      ${
        this._dropping
          ? html`<div class="drop-target" aria-hidden="true">
              ${icon("photo", 22)}<span>${
                this.imagesAllowed ? "Drop images to attach them" : "The agent takes no images"
              }</span>
            </div>`
          : nothing
      }
      ${this._imageList ? this.#imageListView(this._imageList) : nothing}
      ${this._lightbox ? this.#lightboxView(this._lightbox) : nothing}
    </div>`;
  }

  /**
   * Every image of a prompt, as tiles laid in rows to scan at a glance, in a
   * panel drawn as the viewer is. A sent one opens the viewer over the list;
   * one still to send is taken off from its corner.
   */
  #imageListView(list: NonNullable<AdroitChat["_imageList"]>): TemplateResult {
    const close = () => {
      this._imageList = null;
      this.focusInput();
    };
    const attached = list.from === "attachment";
    const count = attached ? this._attachments.length : list.images.length;
    const title = `${count} ${count === 1 ? "image" : "images"}${attached ? " attached" : ""}`;
    return html`<div
      class="lightbox"
      @click=${(e: Event) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        class="image-list"
        role="dialog"
        aria-label=${title}
        tabindex="-1"
        @keydown=${(e: KeyboardEvent) => {
          if (e.key !== "Escape" || this._lightbox) return;
          e.preventDefault();
          e.stopPropagation();
          close();
        }}
      >
        <header>
          <span class="name">${title}</span>
          <span class="controls">
            <button class="close" title="Close (Esc)" aria-label="Close" @click=${close}>
              ${icon("x", 14)}
            </button>
          </span>
        </header>
        <div class="list-body ${attached ? "draft" : ""}">
          ${attached ? this.#attachedList() : this.#sentList(list.images)}
        </div>
      </section>
    </div>`;
  }

  #sentList(images: readonly OpenImage[]): unknown {
    return images.map(
      (image, n) => html`<button
        type="button"
        class="list-image"
        title=${image.name ?? `Image ${n + 1}`}
        aria-label="Show image ${n + 1} of ${images.length}"
        @click=${() => this.#showImage(image, images)}
      >
        <img alt="" src="data:${image.mimeType};base64,${image.data}" />
      </button>`,
    );
  }

  #attachedList(): unknown {
    const attached = this._attachments;
    const gallery: OpenImage[] = attached.map((a) => ({
      data: a.data,
      mimeType: a.mimeType,
      name: a.name,
      source: "attachment",
    }));
    return attached.map(
      (a, n) => html`<span class="list-item">
        <button
          type="button"
          class="list-image"
          title="${a.name}, ${formatBytes(a.size)}"
          aria-label="Show ${a.name}"
          @click=${() => this.#showImage(gallery[n] as OpenImage, gallery)}
        >
          <img alt="" src="data:${a.mimeType};base64,${a.data}" />
        </button>
        <span class="list-name">${a.name}</span>
        <span class="list-size">${formatBytes(a.size)}</span>
        <button
          type="button"
          class="list-remove"
          title="Remove ${a.name}"
          aria-label="Remove ${a.name}"
          @click=${() => {
            this.removeAttachment(a.id);
            if (this._attachments.length === 0) this._imageList = null;
          }}
        >${icon("x", 11)}</button>
      </span>`,
    );
  }

  /** An image in the transcript, small, opening on its own on a click. */
  #imageThumb(
    image: { data: string; mimeType: string; name?: string; path?: string },
    source: "message" | "tool",
  ): TemplateResult {
    return html`<button
      type="button"
      class="image-thumb"
      title="Show the image"
      aria-label="Show the image"
      @click=${() =>
        this.#showImage({
          data: image.data,
          mimeType: image.mimeType,
          ...(image.name !== undefined ? { name: image.name } : {}),
          ...(image.path !== undefined ? { path: image.path } : {}),
          source,
        })}
    >
      <img alt="" src="data:${image.mimeType};base64,${image.data}" />
    </button>`;
  }

  #onDrag = (e: DragEvent): void => {
    if (!dragsFiles(e.dataTransfer)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = this.imagesAllowed ? "copy" : "none";
    this._dropping = true;
  };

  #onDrop = (e: DragEvent): void => {
    if (!dragsFiles(e.dataTransfer)) return;
    e.preventDefault();
    this._dropping = false;
    void this.attach(filesOf(e.dataTransfer));
  };

  /** An image shown over the Chat, for a host that does not open images itself: zoomed, panned, copied and shared as in a window. */
  #lightboxView({
    image,
    images,
  }: {
    image: OpenImage;
    images: readonly OpenImage[];
  }): TemplateResult {
    const close = () => {
      this._lightbox = null;
      if (this._imageList) {
        void this.updateComplete.then(() =>
          this.renderRoot.querySelector<HTMLElement>(".image-list")?.focus(),
        );
      } else this.focusInput();
    };
    return html`<div
      class="lightbox"
      role="dialog"
      aria-label=${image.name ?? "Image"}
      @click=${(e: Event) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <adroit-image-viewer
        closable
        .image=${image}
        .images=${images}
        .actions=${this.imageActions}
        theme=${this.#themeName}
        @close=${close}
      ></adroit-image-viewer>
    </div>`;
  }

  #markdown(
    source: string,
    options: Partial<MarkdownPolicy> = {},
    streaming = false,
    lineBreaks = false,
    paths: PathLookup | null = null,
    references: TextReferences | null = null,
  ): TemplateResult {
    return html`<adroit-markdown
      .source=${source}
      .streaming=${streaming}
      .lineBreaks=${lineBreaks}
      .paths=${paths}
      .references=${references}
      .policy=${{ ...this.#policy, ...options }}
      .host=${this.#host}
      theme=${this.#themeName}
    ></adroit-markdown>`;
  }

  #code(language: string, text: string): TemplateResult {
    return this.#markdown(fenced(language, text));
  }

  #empty(state: ChatState | null): TemplateResult {
    return html`<div class="empty">
      ${icon("messageUp", 28)}
      <strong>${state ? "Nothing said yet" : "Not connected"}</strong>
      <span>${state?.signIn ? "Sign in below to start." : state ? "Write below to start." : "The Chat shows a session once it is connected to one."}</span>
    </div>`;
  }

  #transcript(state: ChatState): unknown {
    this.#replyTokens = replyTokens(state.entries);
    const rows = layOut(state.entries);
    const last = lastMessage(state.entries);
    // A turn is drawn by how it went wrong, if it did, after its last line.
    const items: Item[] = [];
    // What each finished compaction folds, drawn inside its line when it is opened.
    const history = new Map<string, Item[]>();
    let turn: TurnEntry | null = null;
    let turnAt = -1;
    // The line goes after the row before it, in the conversation or in the history that row is in.
    let lastList = items;
    const ended = () => {
      const t = turn;
      if (t && (t.outcome === "failed" || t.outcome === "cancelled")) {
        lastList.push({ key: `end:${t.id}`, draw: () => this.#turnEnd(t) });
      } else if (t?.outcome === "ended") {
        const summary = turnSummary(state.entries, t, turnAt);
        const line = turnLine(summary);
        const took = summary.took !== null;
        if (line) lastList.push({ key: `end:${t.id}`, draw: () => this.#turnLine(line, took) });
      }
    };
    const folds = compacted(state.entries);
    const foldAt = new Map(folds.map((f) => [f.end, f]));
    const listFor = (index: number): Item[] => {
      const fold = folds.find((f) => f.start <= index && index < f.end);
      if (!fold) return items;
      const list = history.get(fold.compactionId) ?? [];
      history.set(fold.compactionId, list);
      return list;
    };
    for (const row of rows) {
      const entry = row.type === "entry" ? state.entries[row.index] : undefined;
      if (entry?.kind === "turn") {
        ended();
        turn = entry;
        turnAt = row.index;
        continue;
      }
      // What another session said while the agent worked is a row of that turn, as a tool's is.
      const starts = entry?.kind === "user" && !(isPeerRow(entry) && entry.takenIn);
      // A prompt after a finished turn starts what comes next, as does background work
      // finishing after it, or progress that begins after it: the turn's line goes before it.
      if (
        turn &&
        turn.outcome !== "running" &&
        (starts ||
          entry?.kind === "background-end" ||
          (isProgress(entry) &&
            (toolTimes(entry)?.startedAt ?? 0) > (turn.times?.endedAt ?? Infinity)))
      ) {
        ended();
        turn = null;
      }
      lastList = listFor(row.index);
      const fold = foldAt.get(row.index);
      if (entry?.kind === "compaction" && fold) {
        const earlier = history.get(fold.compactionId) ?? [];
        lastList.push({
          key: keyOf(row, state.entries),
          draw: () => this.#compaction(entry, { fold, history: earlier }),
        });
        continue;
      }
      if (isPeerRow(entry)) {
        // History told without turns does not say what began one.
        const begins = starts || (entry.kind === "user" && turnAt < 0);
        lastList.push({
          key: keyOf(row, state.entries),
          draw: () => this.#peer(entry, state, begins),
        });
        continue;
      }
      lastList.push({ key: keyOf(row, state.entries), draw: () => this.#row(row, state, last) });
    }
    ended();
    for (const p of state.pending) {
      if (p.sending) items.push({ key: `sending:${p.id}`, draw: () => this.#user(p.prompt, true) });
    }
    this.#rowCount = items.length;
    this.#rows.place(items.map((item) => item.key));
    return html`${repeat(
      this.#rows.slice(items),
      (item) => item.key,
      (item) => item.draw(),
    )}
    ${this.#activity(state)}
    ${repeat(
      queued(state),
      (p) => p.id,
      (p) => this.#ghost(p),
    )}`;
  }

  /**
   * What the agent is doing while no row says so, laid out as a tool's row,
   * where the next one will land. A screen reader is told what it is, not
   * each count of it.
   */
  #activity(state: ChatState): unknown {
    const line = activityLine(currentActivity(state), Date.now(), heldActivity(state));
    if (!line) return nothing;
    return html`<div class="row activity" role="status" title=${line.hint ?? nothing}>
      <span class="status">${icon("loader", 13)}</span
      ><span class="kind">${icon(line.icon, 13)}</span
      ><span class="title">${line.title}</span
      ><span class="told" aria-hidden="true">${line.detail}</span
      >${line.since === null ? nothing : html`<span class="duration" aria-hidden="true">${this.#elapsed("", line.since)}</span>`}
    </div>`;
  }

  /**
   * A prompt not yet taken in, where it will land: the user's message, faint
   * and hollow, with no sender, only how it stands and the buttons the agent
   * side allows.
   */
  #ghost(p: Submission): TemplateResult {
    const ghost = ghostOf(p, this.#controller?.abilities ?? {});
    const mark: Record<Ghost["state"], IconName> = {
      queued: "clock",
      later: "clock",
      sending: "loader",
      failed: "alertCircle",
    };
    const label: Record<Ghost["state"], string> = {
      queued: "Queued",
      later: "After this turn",
      sending: "Sending…",
      failed: "Not taken in",
    };
    const text = this.#mentions(p.prompt);
    return html`<div
      class="part message user queued-msg ${ghost.state}"
      role="group"
      aria-label="Queued prompt, not sent yet"
    >
      <div class="who">
        <span class="queued-state" title=${p.error?.summary ?? ""}
          >${icon(mark[ghost.state], 11)}${label[ghost.state]} · ${ghost.time}</span
        >${ghost.buttons.map(({ action, disabled }) => this.#ghostButton(p, action, disabled, ghost.now))}
      </div>
      ${this.#markdown(text, {}, false, true, null, this.references)} ${this.#attachments(p.prompt)}
      ${p.error ? this.#errorBox(`pending:${p.id}`, p.error) : nothing}
    </div>`;
  }

  #ghostButton(
    p: Submission,
    action: GhostAction,
    disabled: boolean,
    now: PromptDelivery = "now",
  ): TemplateResult {
    const looks: Record<GhostAction, { icon: IconName; title: string; label: string }> = {
      now:
        now === "now"
          ? {
              icon: "arrowUp",
              title: "Send now: end this turn at its next step and run it",
              label: "Send now",
            }
          : {
              icon: "arrowUp",
              title: "Send it into the work under way, at its next step",
              label: "Send into this turn",
            },
      later: {
        icon: "hourglass",
        title: "Hold it until this turn ends",
        label: "Send after this turn",
      },
      back: { icon: "x", title: "Don't send; put it back in the composer", label: "Don't send" },
      retry: { icon: "refresh", title: "Send it again", label: "Send again" },
    };
    const look = looks[action];
    return html`<button
      type="button"
      class="queued-btn"
      data-action=${action}
      title=${look.title}
      aria-label=${look.label}
      ?disabled=${disabled}
      @click=${() => this.#onGhost(p, action)}
    >
      ${icon(look.icon, 13)}
    </button>`;
  }

  #onGhost(p: Submission, action: GhostAction): void {
    const controller = this.#controller;
    if (!controller) return;
    switch (action) {
      case "now":
      case "later":
        void controller.deliver(p.id, action);
        return;
      case "retry":
        controller.retry(p.id);
        return;
      case "back":
        void this.#takeBack(p);
        return;
    }
  }

  /** Takes a prompt back from the queue and writes it in the composer again, after what is there. */
  async #takeBack(p: Submission): Promise<void> {
    const controller = this.#controller;
    if (!controller) return;
    if (p.error) controller.dismiss(p.id);
    else if (!(await controller.withdraw(p.id))) return;
    const { text, images } = draftOf(p.prompt);
    this.draft = restoredDraft(this.draft, text);
    if (images.length > 0) {
      this._attachments = [...this._attachments, ...reattached(images)];
      this.#attachmentsChanged();
    }
    this.focusInput();
  }

  #row(row: Row, state: ChatState, last: Entry | undefined): unknown {
    const entries = state.entries;
    switch (row.type) {
      case "quiet": {
        const tool = entries[row.index] as ToolEntry;
        return html`<div class="part row quiet ${toolState(tool.status)}" data-entry=${tool.id}>
          <span class="status">${icon(statusIcon(tool.status), 13)}</span><span class="kind">${icon(kindIcon(tool.toolKind), 13)}</span
          ><span class="title">${inline(tool.title || tool.toolKind)}</span>
        </div>`;
      }
      case "subagent":
        return this.#subagent(state, row.sessionId, entries[row.index] as Entry);
      case "entry":
        return this.#entry(entries[row.index] as Entry, state, last, state);
    }
  }

  #entry(entry: Entry, state: ChatState, last: Entry | undefined, transcript: Session): unknown {
    if (isPeerRow(entry)) return this.#peer(entry, transcript);
    switch (entry.kind) {
      case "user":
        return this.#user(
          promptBlocks(entry) ?? [],
          false,
          entry.id,
          entry.at,
          entry.message?.peer,
        );
      case "agent":
        return this.#agent(entry, isWorking(transcript) && entry === last);
      case "thought":
        return this.#thought(
          entry,
          isWorking(transcript) &&
            entry === last &&
            // A tool's input being written comes after the thinking.
            !(transcript === state && state.doing?.type === "tool_input"),
        );
      case "session-message":
        return this.#fromParent(entry);
      case "tool":
        return isProgress(entry)
          ? this.#progress(entry, transcript)
          : this.#tool(entry, transcript);
      case "turn":
        return nothing;
      case "ask":
        return this.#ask(entry, state);
      case "notice":
        return this.#notice(entry);
      case "compaction":
        return this.#compaction(entry);
      case "subagent":
        return this.#subagent(state, entry.id, entry);
      case "background-end":
        return this.#backgroundEnd(state, entry);
    }
  }

  /** A quiet line where background work was seen to finish, which opens what it did. */
  #backgroundEnd(state: ChatState, entry: BackgroundEndEntry): unknown {
    const end = backgroundEnd(state, entry);
    if (!end) return nothing;
    const subagent = entry.work.type === "subagent";
    const name = end.name ?? (subagent ? "Subagent" : "Shell");
    const parts = backgroundEndLine(end);
    return html`<button
      type="button"
      class="part row quiet bg-done ${end.state}"
      tabindex="-1"
      title=${subagent ? "Show what it did" : "Show its output"}
      @click=${() =>
        subagent
          ? this.#openSheet(entry.work.id, this.#announcedAt(state, entry.work.id))
          : this.#openShell(entry.work.id)}
    >
      <span class="status">${icon(standingIcon(end.state), 12)}</span
      ><span class="kind">${icon(subagent ? "robot" : "terminal", 12)}</span
      ><span class="bg-done-name">${subagent ? name : html`<code>${name}</code>`}</span
      >${parts.map((p, i) => html`${i > 0 ? html`<span class="sep">·</span>` : nothing}<span>${p}</span>`)}<span
        class="chevron"
        >${icon("chevronRight", 11)}</span
      >
    </button>`;
  }

  /** A prompt; one in the transcript, by its `id`, folds to its first line. `by` is the session that passed it on. */
  #user(
    content: ContentBlock[],
    sending = false,
    id?: string,
    at?: Instant,
    by?: Peer,
  ): TemplateResult {
    const clock = promptClock(at);
    const folded = id !== undefined && this.#prompts.has(id);
    const text = this.#mentions(content);
    const images = content.filter((c) => c.type === "image").length;
    // Folded, the whole card opens it; open, only its corner folds it, so the text stays to select.
    return html`<div
      class="part message user prompt ${sending ? "sending" : ""} ${folded ? "folded" : ""}"
      data-entry=${id ?? nothing}
      @click=${folded && id !== undefined ? () => this.#toggle(this.#prompts, id) : nothing}
    >
      <div class="who">
        ${clock === null ? nothing : html`<span class="when">${clock}</span>`}        ${sending ? html`<span class="sending-mark">Sending…</span>` : nothing}${
          id === undefined
            ? nothing
            : html`<button
                class="fold-prompt"
                aria-label="Your prompt"
                aria-expanded=${folded ? "false" : "true"}
                title=${folded ? "Show this prompt" : "Fold this prompt"}
                @click=${(e: Event) => {
                  e.stopPropagation();
                  this.#toggle(this.#prompts, id);
                }}
              >
                ${folded ? html`<span class="amount">${foldedAmount(textOf(content), images)}</span>` : nothing}
                <span class="chevron">${icon("chevronRight", 12)}</span>
              </button>`
        }
      </div>
      ${
        folded
          ? html`<div class="first-line">${firstLine(text)}</div>`
          : html`${by ? html`<div class="passed-on">Your words, passed on by <code>#${by.code}</code></div>` : nothing}${this.#markdown(text, {}, false, true, null, this.references)} ${this.#attachments(content, true)}`
      }
    </div>`;
  }

  /** The user's `@path` mentions as links, when the host opens files. */
  #mentions(content: ContentBlock[]): string {
    return this.#canOpen ? linkMentions(content, this.cwd) : textOf(content);
  }

  /** A subagent's task, with when it was given, by when the subagent started, if that is known. */
  #fromParent(entry: SessionMessageEntry, given: string | null = null): TemplateResult {
    return html`<div class="part message user from-parent" data-entry=${entry.id}>
      <div class="who">Task from the agent${given === null ? nothing : ` · ${given}`}</div>
      ${this.#markdown(textOf(entry.content), {}, false, false, null, this.references)}
    </div>`;
  }

  #agent(entry: MessageEntry, streaming: boolean): TemplateResult {
    const text = textOf(entry.content);
    return html`<div class="part message agent" data-entry=${entry.id}>
      ${text.trim() ? this.#markdown(text, {}, streaming, false, this.#replyPaths, this.references) : nothing} ${this.#attachments(entry.content)}
      ${
        this.#replyTokens.has(entry.id)
          ? html`<div class="reply-meta">${tokens(this.#replyTokens.get(entry.id) ?? 0)} thinking tokens</div>`
          : nothing
      }
    </div>`;
  }

  /** Thinking: open while the agent thinks it, then a row shaped like a tool's, opening on its text. */
  #thought(entry: MessageEntry, now: boolean): unknown {
    const text = textOf(entry.content);
    // A thought known only by its count has nothing to read; the count goes with the turn's usage.
    if (!isReadable(entry)) return nothing;
    const open = thinkingOpen({
      running: now,
      foldThinking: this.foldThinking,
      chosen: this.#thoughts.get(entry.id),
    });
    return html`<div class="part thinking ${open ? "open" : ""} ${now ? "running" : "done"}" data-entry=${entry.id}>
      <button
        class="thinking-head"
        aria-expanded=${open ? "true" : "false"}
        title=${open ? "Fold this thinking" : "Show this thinking"}
        @click=${() => {
          this.#thoughts.set(entry.id, !open);
          this.requestUpdate();
        }}
      >
        <span class="status">${icon(now ? "loader" : "check", 13)}</span
        ><span class="kind">${icon("brain", 13)}</span><span class="title ${now ? "shimmer" : ""}">Thinking${
          entry.thinkingTokens ? ` for ~${tokens(entry.thinkingTokens)} tokens` : ""
        }</span><span class="chevron">${icon("chevronRight", 12)}</span>
      </button>
      ${open ? html`<div class="thinking-body">${this.#markdown(text, {}, now)}</div>` : nothing}
    </div>`;
  }

  /** What a message carries; a prompt lays its images out as tiles, `tileRow` of them. */
  #attachments(content: ContentBlock[], tiles = false): unknown {
    const all = attachmentsOf(content);
    if (all.length === 0) return nothing;
    if (!tiles) {
      return html`<div class="attachments">
        ${all.map((a) =>
          a.type === "image"
            ? this.#imageThumb(a, "message")
            : html`<span class="link" title=${a.uri}>${a.label}</span>`,
        )}
      </div>`;
    }
    const images = all.flatMap((a) => (a.type === "image" ? [a] : []));
    const links = all.flatMap((a) => (a.type === "image" ? [] : [a]));
    return html`${images.length > 0 ? this.#promptImages(images) : nothing}${
      links.length > 0
        ? html`<div class="attachments">
            ${links.map((a) => html`<span class="link" title=${a.uri}>${a.label}</span>`)}
          </div>`
        : nothing
    }`;
  }

  /** A sent prompt's images: tiles of one size, the last standing for those past the row. */
  #promptImages(images: ReadonlyArray<{ data: string; mimeType: string }>): TemplateResult {
    const { shown, more } = tileRow(images.length);
    const gallery: OpenImage[] = images.map((image) => ({
      data: image.data,
      mimeType: image.mimeType,
      source: "message",
    }));
    const open = (index: number) => {
      const image = gallery[index];
      if (image) this.#showImage(image, gallery);
    };
    const tile = (index: number) => {
      const image = images[index] as { data: string; mimeType: string };
      return html`<button
        type="button"
        class="image-thumb"
        title="Show the image"
        aria-label="Show image ${index + 1} of ${images.length}"
        @click=${() => open(index)}
      >
        <img alt="" src="data:${image.mimeType};base64,${image.data}" />
      </button>`;
    };
    return html`<div class="prompt-images">
      ${images.slice(0, shown).map((_, index) => tile(index))}
      ${
        more > 0
          ? html`<span class="fold-tile">
              <span class="image-thumb" aria-hidden="true"
                ><img alt="" src="data:${images[shown]?.mimeType};base64,${images[shown]?.data}"
              /></span>
              <button
                type="button"
                class="more"
                title="Show all ${images.length} images"
                aria-label="Show all ${images.length} images"
                @click=${() => this.#showList({ from: "message", images: gallery })}
              >+${more}</button>
            </span>`
          : nothing
      }
    </div>`;
  }

  /** A call that tells how far its work is: a row with a bar and what is being handled, one line once it is over. */
  #progress(tool: ProgressEntry, transcript: Session): TemplateResult {
    const { progress } = tool;
    const now = Date.now();
    const state = progressState(tool, now);
    const times = toolTimes(tool);
    const open = this.openTools !== this.#tools.has(tool.id);
    const took = toolDuration(tool, now);
    const since = times?.endedAt === null ? times.startedAt : null;
    const title = tool.title || tool.name || "Progress";
    const over = state === "done" || state === "failed";
    const doing = {
      running: progress.now,
      silent: this.#elapsed("", progress.at, silentFor),
      done: null,
      failed: null,
      stopped: "Stopped",
      "cut-off": "Cut off",
    }[state];
    const unnamed = failuresUnnamed(progress);
    const more = tool.content.length > 0 || tool.rawInput != null || tool.rawOutput != null;
    return html`<div class="part tool progress-row ${state}" data-entry=${tool.id}>
      <button
        type="button"
        class="progress-head"
        aria-expanded=${open ? "true" : "false"}
        title=${title}
        @click=${() => this.#toggle(this.#tools, tool.id)}
      >
        <span class="status">${icon(progressIcon(state), 13)}</span
        ><span class="kind">${icon("repeat", 13)}</span
        ><span class="title">${inline(title)}</span
        ><span class="tail"
          >${progress.failed > 0 ? html`<span class="failed-count">${progress.failed.toLocaleString("en-US")} failed</span>` : nothing}<span
          class="handled"
          >${handledCount(tool)}</span
        >${took === null ? nothing : html`<span class="duration" title="How long it took">${this.#elapsed(formatElapsed(took), since)}</span>`}<span
          class="chevron"
          >${icon("chevronRight", 12)}</span
        ></span>
      </button>
      ${over ? nothing : this.#progressBar(tool, state, title)}
      ${doing ? html`<div class="now" title=${state === "running" ? (progress.now ?? "") : nothing}>${doing}</div>` : nothing}
      ${
        open
          ? html`<div class="tool-box failures">
                ${progress.failures.map((name) => html`<div class="path">${name}</div>`)}
                ${unnamed === null ? nothing : html`<div class="unnamed">${unnamed}</div>`}
              </div>
              ${more ? this.#toolBox(tool, transcript) : nothing}`
          : nothing
      }
    </div>`;
  }

  /** The bar of a progress row; without a `label`, one beside words that say the same. */
  #progressBar({ progress }: ProgressEntry, state: ProgressState, label: string | null): unknown {
    const shares = barShares(progress);
    const parts = shares
      ? html`<span class="did" style="transform: scaleX(${shares.done})"></span
          ><span
            class="failed"
            style="transform: translateX(${shares.done * 100}%) scaleX(${shares.failed})"
          ></span>`
      : html`<span class="unknown"></span>`;
    if (label === null) {
      return html`<span class="progress-bar ${state}" aria-hidden="true">${parts}</span>`;
    }
    const total = progress.total ?? nothing;
    return html`<div
      class="progress-bar ${state}"
      role="progressbar"
      aria-label=${label}
      aria-valuemin=${shares ? 0 : nothing}
      aria-valuemax=${total}
      aria-valuenow=${progress.total === null ? nothing : Math.min(progress.done + progress.failed, progress.total)}
      aria-valuetext=${handledText(progress)}
    >${parts}</div>`;
  }

  #tool(tool: ToolEntry, transcript: Session): TemplateResult {
    const state = toolState(tool.status);
    const open = this.openTools !== this.#tools.has(tool.id);
    const asked = askedQuestions(tool, this.#askFor(tool.id, transcript));
    const detail = asked ? null : toolDetail(tool);
    const took = toolDuration(tool, Date.now());
    const running = tool.times?.endedAt === null ? tool.times.startedAt : null;
    const waiting = this.#askLookup()?.waiting(transcript.sessionId).has(tool.id) ?? false;
    const asks = asked ? questionsAskLine(asked, waiting) : null;
    return html`<details class="part tool ${state}" ?open=${open} data-entry=${tool.id}>
      <summary
        title=${tool.name ?? tool.title}
        @click=${(e: Event) => {
          e.preventDefault();
          this.#toggle(this.#tools, tool.id);
        }}
      >
        <span class="status">${icon(statusIcon(tool.status), 13)}</span>
        <span class="kind">${icon(kindIcon(tool.toolKind), 13)}</span>
        <span class="title">${asks ? asks.title : inline(tool.title || tool.name || tool.toolKind)}</span>
        <span class=${detail?.code ? "told" : "note"}>${asks ? asks.detail : (detail?.text ?? "")}</span>
        ${
          waiting
            ? html`<span class="waiting">Waiting for you</span>`
            : asks
              ? html`<span class="ask-state">${asks.outcome}</span>`
              : nothing
        }
        ${took !== null ? html`<span class="duration" title="How long it took">${this.#elapsed(formatDuration(took), running, formatDuration)}</span>` : nothing}
        <span class="chevron">${icon("chevronRight", 12)}</span>
      </summary>
      ${open ? this.#toolBox(tool, transcript) : nothing}
    </details>`;
  }

  /**
   * A message to or from another session: a tool's row, whichever way it
   * went, opened to the whole of it. One that `begins` a turn stands off
   * from the turn before.
   */
  #peer(entry: PeerEntry, transcript: Session, begins = false): TemplateResult {
    const { message } = entry;
    const mark = peerMark(message, entry.kind === "tool" ? entry.status : null);
    const line = peerLine(message);
    const open = this.openTools !== this.#tools.has(entry.id);
    const startedAt = entry.kind === "tool" ? toolTimes(entry)?.startedAt : entry.at?.time;
    const waiting =
      entry.kind === "tool" &&
      (this.#askLookup()?.waiting(transcript.sessionId).has(entry.id) ?? false);
    return html`<details
      class="part tool peer ${mark.tone} ${begins ? "begins" : ""}"
      ?open=${open}
      data-entry=${entry.id}
    >
      <summary
        aria-label=${waiting ? `Waiting for you. ${line.spoken}` : line.spoken}
        @click=${(e: Event) => {
          e.preventDefault();
          this.#toggle(this.#tools, entry.id);
        }}
      >
        <span class="status">${icon(mark.icon, 13)}</span>
        <span class="kind">${icon(message.direction === "in" ? "arrowLeft" : "arrowRight", 13)}</span>
        <span class="title" title="${line.code} ${line.name}"><code>${line.code}</code> ${line.name}</span>
        ${line.label ? html`<span class="peer-label">${line.label}</span>` : nothing}
        <span class="note">${line.label && line.text ? "· " : nothing}${inline(line.text)}</span>
        ${waiting ? html`<span class="waiting">Waiting for you</span>` : nothing}
        ${startedAt == null ? nothing : html`<span class="duration">${formatClock(startedAt)}</span>`}
        <span class="chevron">${icon("chevronRight", 12)}</span>
      </summary>
      ${open ? this.#peerBox(entry, transcript) : nothing}
    </details>`;
  }

  #peerBox(entry: PeerEntry, transcript: Session): TemplateResult {
    const { message } = entry;
    const original = this.#originals.has(entry.id);
    const { openPeer } = this;
    return html`<div class="tool-box">
      <div class="section wrap">
        <div class="label">
          <span>${message.direction === "in" ? "Received" : "Sent"}</span>
          <button
            type="button"
            class="box-button"
            aria-pressed=${original ? "true" : "false"}
            @click=${() => this.#toggle(this.#originals, entry.id)}
          >
            What the agent saw
          </button>
          ${
            openPeer
              ? html`<button type="button" class="box-button" @click=${() => openPeer(message.peer)}>
                  ${icon("arrowUpRight", 11)}Go to session
                </button>`
              : nothing
          }
        </div>
        ${
          original && entry.kind === "tool"
            ? nothing
            : html`<div class="body">
                ${this.#markdown(original && entry.kind === "user" ? textOf(entry.content) : message.text, {}, false, false, null, this.references)}
                ${entry.kind === "user" ? this.#attachments(entry.content) : nothing}
              </div>`
        }
      </div>
      ${original && entry.kind === "tool" ? this.#toolSections(entry, transcript) : nothing}
    </div>`;
  }

  /** The ask the Chat answered, or waits on, for tool call `id` of the session `transcript` is. */
  #askFor(id: string, transcript: Session): AskEntry | null {
    return this.#askLookup()?.askFor(transcript.sessionId, id) ?? null;
  }

  #askIndex: { state: ChatState; index: AskIndex } | null = null;

  /**
   * The asks of the state drawn, by session and tool call: read from its
   * entries once for every tool row drawn, not once a row.
   */
  #askLookup(): AskIndex | null {
    const state = this._state;
    if (!state) return null;
    if (this.#askIndex?.state !== state) this.#askIndex = { state, index: askIndex(state) };
    return this.#askIndex.index;
  }

  #toolBox(tool: ToolEntry, transcript: Session): TemplateResult {
    return html`<div class="tool-box">${this.#toolSections(tool, transcript)}</div>`;
  }

  #toolSections(tool: ToolEntry, transcript: Session): TemplateResult {
    const parts = drawnParts(tool, this.toolRenderer, this.#askFor(tool.id, transcript));
    const diffs = toolDiffs(tool);
    const terminals = toolTerminals(tool).flatMap((id) => {
      const t = transcript.terminals[id];
      return t ? [t] : [];
    });
    const images = imagesOf(tool.content);
    return html`${parts.input ? this.#section(tool.id, "input", "Input", this.#drawn(parts.input, tool.id)) : nothing}
      ${parts.output ? this.#section(tool.id, "output", "Output", this.#drawn(parts.output, tool.id)) : nothing}
      ${
        images.length > 0
          ? html`<div class="attachments tool-images">
              ${images.map((image) => this.#imageThumb(image, "tool"))}
            </div>`
          : nothing
      }
      ${diffs.map((diff, n) =>
        this.#section(
          tool.id,
          `diff-${n}`,
          "Changes",
          html`${diff.changes.map(
            (c) =>
              html`<div class="path">${c.operation} ${c.oldPath ? html`${this.#pathLink(c.oldPath, "diff", tool.id)} → ` : nothing}${this.#pathLink(c.path, "diff", tool.id)}</div>`,
          )}
          ${diff.patch ? this.#code("diff", diff.patch) : nothing}`,
        ),
      )}
      ${terminals.map((t, n) =>
        this.#section(
          tool.id,
          `terminal-${n}`,
          html`Terminal${t.command ? html` · ${t.command}` : nothing}`,
          html`<pre class="terminal">${t.output}</pre>
            ${t.exitStatus ? html`<div class="path">exit ${t.exitStatus.exitCode ?? t.exitStatus.signal}</div>` : nothing}`,
        ),
      )}`;
  }

  /** One part of a tool's box: its label, a switch between wrapping and scrolling long lines, and what it holds. */
  #section(id: string, name: string, label: unknown, body: unknown): TemplateResult {
    const key = `${id}:${name}`;
    const wrap = (this.toolWrap !== "scroll") !== this.#rewrapped.has(key);
    return html`<div class="section ${name} ${wrap ? "wrap" : "scroll"}">
      <div class="label">
        <span>${label}</span>
        <button
          type="button"
          class="wrap-toggle"
          aria-pressed=${wrap ? "false" : "true"}
          title=${wrap ? "Don't wrap long lines: scroll them instead" : "Wrap long lines"}
          @click=${() => this.#toggle(this.#rewrapped, key)}
        >
          ${icon(wrap ? "arrowsHorizontal" : "textWrap", 11)}${wrap ? "No wrap" : "Wrap"}
        </button>
      </div>
      <div class="body">${body}</div>
    </div>`;
  }

  #drawn(drawn: Drawn, toolCallId?: string): unknown {
    switch (drawn.as) {
      case "code":
        return this.#code(drawn.language, drawn.text);
      case "markdown":
        return this.#markdown(drawn.text, drawn.options);
      case "fields":
        return html`<dl class="fields">
          ${drawn.fields.map(
            (f) =>
              html`<dt>${f.label}</dt><dd class=${f.as ?? "text"}>${
                f.as === "path" ? this.#pathLink(f.value, "tool", toolCallId) : f.value
              }</dd>`,
          )}
        </dl>`;
      case "group":
        return drawn.parts.map((part) => this.#drawn(part, toolCallId));
      case "views": {
        const key = `${toolCallId ?? ""}:${drawn.views.map((v) => v.label).join("/")}`;
        const chosen =
          drawn.views.find((v) => v.label === this.#views.get(key)) ??
          (drawn.views[0] as (typeof drawn.views)[number]);
        return html`<div class="views">
          <div class="view-switch" role="tablist" aria-label="Show as">
            ${drawn.views.map(
              (v) => html`<button
                role="tab"
                class=${v === chosen ? "on" : ""}
                aria-selected=${v === chosen ? "true" : "false"}
                @click=${() => {
                  this.#views.set(key, v.label);
                  this.requestUpdate();
                }}
              >${v.label}</button>`,
            )}
          </div>
          ${this.#drawn(chosen.drawn, toolCallId)}
        </div>`;
      }
      case "images":
        return html`<div class="attachments tool-images file-images">
          ${drawn.images.map((image) => this.#imageThumb(image, "tool"))}
        </div>`;
      case "element":
        return drawn.element;
      case "answers":
        return this.#answers(drawn);
    }
  }

  /** Questions as the form that asked them laid them out, read only, with what was answered. */
  #answers(asked: AskedQuestions): TemplateResult {
    return html`<div class="form answers">
      ${asked.questions.map((q) => {
        const written = q.chosen.filter((c) => !q.options.some((o) => o.label === c));
        return html`<span class="answer-label">${q.header ?? "Question"}</span>
          <div class="field">
            <span class="question">${q.question}</span>
            <div class="choices">
              ${q.options.map((o) =>
                readOnlyChoice(
                  q.multiSelect ? "check" : "radio",
                  q.chosen.includes(o.label),
                  o.label,
                  o.description,
                ),
              )}
              ${[...written, ...(q.text ? [q.text] : [])].map(
                (t) => html`<span class="written">${icon("filePencil", 11)}${t}</span>`,
              )}
            </div>
          </div>`;
      })}
      ${answerOutcome(asked.status === "answered" ? "accept" : asked.status === "cancelled" ? "cancel" : null)}
    </div>`;
  }

  /** A form the user answered, read only: each field with what was entered, and the button pressed. */
  #answeredForm(form: AnsweredForm): TemplateResult {
    const question = questionBody(form.message);
    return html`<div class="form answers">
      ${question ? html`<span class="answer-label"></span><span class="question">${question}</span>` : nothing}
      ${form.fields.map(
        (f) => html`<span class="answer-label">${f.label}</span>
          <div class="field">
            ${answeredValue(f)}
            ${f.description ? html`<span class="hint">${f.description}</span>` : nothing}
          </div>`,
      )}
      ${answerOutcome(form.action)}
    </div>`;
  }

  /** What a finished turn came to, quiet under its last line. */
  #turnLine(parts: string[], took: boolean): TemplateResult {
    return html`<div class="part turn-end">
      ${parts.map(
        (p, i) =>
          html`${i > 0 ? html`<span class="sep">·</span>` : nothing}<span
              class=${took && i === 0 ? "took" : ""}
              >${p}</span
            >`,
      )}
    </div>`;
  }

  #turnEnd(turn: TurnEntry): TemplateResult {
    if (turn.outcome === "failed" && turn.error) {
      const key = `turn:${turn.id}`;
      const open = this.#errors.has(key);
      return html`<details class="part turn failed" ?open=${open}>
        <summary
          title=${open ? "Hide the error's details" : "Show the error's details"}
          @click=${(e: Event) => {
            e.preventDefault();
            this.#toggle(this.#errors, key);
          }}
        >
          ${icon("alertCircle", 12)}<span class="why">failed: ${turn.error.summary}</span
          ><span class="chevron">${icon("chevronRight", 11)}</span><span class="rule"></span>
        </summary>
        ${open ? this.#errorBox(key, turn.error) : nothing}
      </details>`;
    }
    const label = turn.outcome === "failed" ? "failed" : "interrupted";
    return html`<div class="part turn ${turn.outcome}">
      ${icon(turn.outcome === "failed" ? "alertCircle" : "playerStop", 12)}<span>${label}</span
      ><span class="rule"></span>
    </div>`;
  }

  /** `error` whole, to read and copy: its code, message and data, wrapped as a tool's output is. */
  #errorBox(key: string, error: ChatError): TemplateResult {
    return html`<div class="tool-box error-box">
      ${this.#section(key, "error", "Error", this.#code("json", errorDetails(error)))}
    </div>`;
  }

  /** The switch that opens the details of an error shown by its summary alone, under `key`. */
  #errorSwitch(key: string): TemplateResult {
    const open = this.#errors.has(key);
    return html`<button
      class="error-switch"
      aria-expanded=${open ? "true" : "false"}
      @click=${(e: Event) => {
        e.preventDefault();
        this.#toggle(this.#errors, key);
      }}
    >
      <span class="chevron">${icon("chevronRight", 11)}</span>Details
    </button>`;
  }

  /** The details `#errorSwitch` opened under `key`, if it did. */
  #errorOpened(key: string, error: ChatError): TemplateResult | typeof nothing {
    return this.#errors.has(key) ? this.#errorBox(key, error) : nothing;
  }

  /** An ask's trace in the transcript: where it waits, then how it was answered. */
  #ask(entry: AskEntry, state: ChatState): unknown {
    // An ask about a tool call is told in that call's row.
    if (askTool(entry) !== null && entry.ask.type === "elicitation") return nothing;
    if (askTool(entry) !== null && entry.answer === null) return nothing;
    const line = askLine(entry, state);
    const kind = icon(entry.ask.type === "permission" ? "lock" : "listCheck", 13);
    const parts = (status: TemplateResult) =>
      html`<span class="status">${status}</span><span class="kind">${kind}</span
        ><span class="title">${inline(line.title)}</span><span class="note">${line.detail}</span
        ><span class=${entry.answer === null ? "waiting" : "ask-state"}>${line.outcome}</span>`;
    const form = answeredForm(entry);
    if (form) {
      const key = `ask:${entry.id}`;
      const open = this.openTools !== this.#tools.has(key);
      return html`<details class="part tool ask-form ${form.action === "accept" ? "done" : "cancelled"}" ?open=${open}>
        <summary
          @click=${(e: Event) => {
            e.preventDefault();
            this.#toggle(this.#tools, key);
          }}
        >
          ${parts(icon(form.action === "accept" ? "check" : "ban", 13))}
          <span class="chevron">${icon("chevronRight", 12)}</span>
        </summary>
        ${
          open
            ? html`<div class="tool-box">
                <div class="section"><div class="label"><span>Answer</span></div>${this.#answeredForm(form)}</div>
              </div>`
            : nothing
        }
      </details>`;
    }
    const status =
      entry.answer === null
        ? icon("loader", 13)
        : icon(entry.answer.type === "withdrawn" ? "ban" : "check", 13);
    return html`<div class="part row ask-record ${entry.answer === null ? "running" : ""}">
      ${parts(status)}
    </div>`;
  }

  /** Lets go of the step of a sign-in no longer asked for, so that the next one starts from its ways. */
  #endSignInStep(): void {
    this._signInStep = null;
    this.#signInAsked++;
  }

  /** Sign-in, in the composer's place, while the agent waits for it. */
  #signIn(state: ChatState): unknown {
    const signIn = state.signIn;
    if (!signIn) return nothing;
    const methods = this.#controller?.auth?.methods ?? [];
    const step = this._signInStep;
    const run = async (method: SignInMethod) => {
      if (takesApiKey(method)) {
        this._signInStep = { method, key: true };
        return;
      }
      if (method.type !== "terminal") {
        await this.#controller?.signIn(method.id);
        return;
      }
      const asked = this.#signInAsked;
      const command = this.terminalSignIn ? await this.terminalSignIn(method) : null;
      if (asked === this.#signInAsked) this._signInStep = { method, command };
    };
    return html`<section class="part ask open asking signin" tabindex="-1" aria-label="Sign in">
      <div class="ask-head">
        ${icon("lock", 13)}<span class="what">Sign in?</span
        ><span class="title"
          >${signIn.reason === "signed_out" ? "You were signed out" : "The agent needs you to sign in"}</span
        >
      </div>
      <div class="description">
        ${
          signIn.reason === "signed_out"
            ? signIn.retry
              ? "Sign in again to go on; the prompt that failed can be sent again after."
              : "Sign in again to go on."
            : "Sign in to start the session."
        }
      </div>
      ${
        step && "key" in step
          ? this.#signInKey(step.method)
          : step
            ? html`<div class="description">
                ${
                  step.command
                    ? html`Run this in a terminal to sign in, then continue:`
                    : html`Finish signing in in the terminal that opened, then continue.`
                }
              </div>
              ${step.command ? html`<pre class="ask-line">${step.command}</pre>` : nothing}
              <div class="ask-answers">
                <button class="ask-answer primary default" @click=${async () => {
                  await this.#controller?.signIn(step.method.id);
                  this._signInStep = null;
                }}>Continue</button>
                <button class="ask-answer reject" @click=${() => {
                  this._signInStep = null;
                }}>Back</button>
              </div>`
            : html`<div class="ask-answers">
              ${methods.map(
                (method, n) => html`<button
                  class="ask-answer ${n === 0 ? "default" : ""}"
                  title=${method.description ?? ""}
                  @click=${() => run(method)}
                >
                  ${method.type === "terminal" ? icon("terminal", 12) : nothing}${method.name}
                </button>`,
              )}
              ${methods.length === 0 ? html`<span class="description">The agent names no way to sign in.</span>` : nothing}
            </div>`
      }
      ${
        signIn.error
          ? html`<div class="signin-error">
                <span>${signIn.error.summary}</span>${this.#errorSwitch("sign-in")}
              </div>
              ${this.#errorOpened("sign-in", signIn.error)}`
          : nothing
      }
    </section>`;
  }

  /**
   * The field a method that takes an API key asks for it in. The key is read
   * from the field when sent and the field emptied at once, so nothing the
   * Chat renders or keeps holds it.
   */
  #signInKey(method: SignInMethod): unknown {
    const submit = async (event: SubmitEvent) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (!(form instanceof HTMLFormElement)) return;
      const field = form.elements.namedItem("api-key");
      if (!(field instanceof HTMLInputElement) || field.value === "") return;
      const apiKey = field.value;
      field.value = "";
      await this.#controller?.signIn(method.id, { apiKey });
    };
    return html`<form class="signin-key" @submit=${submit}>
      <label class="description" for="signin-api-key">API key for ${method.name}</label>
      <input
        id="signin-api-key"
        name="api-key"
        type="password"
        autocomplete="off"
        spellcheck="false"
        required
      />
      <div class="ask-answers">
        <button type="submit" class="ask-answer primary default">Sign in</button>
        <button type="button" class="ask-answer reject" @click=${() => {
          this._signInStep = null;
        }}>Back</button>
      </div>
    </form>`;
  }

  /** The prompt that failed for want of sign-in, offered again once signed in. */
  #retry(state: ChatState): unknown {
    const retry = state.retry;
    if (!retry || state.signIn) return nothing;
    return html`<section class="part ask open asking retry" aria-label="Send again">
      <div class="ask-head">
        ${icon("refresh", 13)}<span class="what">Send again?</span
        ><span class="title">${firstLine(textOf(retry.prompt))}</span>
      </div>
      <div class="description">Signed in. The prompt that failed for want of it can go again.</div>
      <div class="ask-answers">
        <button class="ask-answer primary default" @click=${() => this.#controller?.retrySignedOut()}>
          Send again
        </button>
        <button class="ask-answer reject" @click=${() => this.#controller?.dismissRetry()}>
          Dismiss
        </button>
      </div>
    </section>`;
  }

  /** The open asks, one at a time, in the composer's place; or a note that one waits. */
  #asks(state: ChatState): unknown {
    const asks = openAsks(state);
    if (asks.length === 0) return nothing;
    const index = Math.min(this._askIndex, asks.length - 1);
    const entry = asks[index] as AskEntry;
    if (this._composeInstead) {
      return html`<div class="ask-waiting">
        ${icon("alertTriangle", 12)}
        <span>The agent waits for your answer${asks.length > 1 ? ` to ${asks.length} questions` : ""}</span>
        <button class="link" @click=${() => this.composeInstead(false)}>Answer</button>
      </div>`;
    }
    const pager =
      asks.length > 1
        ? html`<span class="pager">
            <button
              title="The previous question"
              ?disabled=${index === 0}
              @click=${() => {
                this._askIndex = index - 1;
              }}
            >${icon("chevronLeft", 12)}</button>
            <span>${index + 1} of ${asks.length}</span>
            <button
              title="The next question"
              ?disabled=${index === asks.length - 1}
              @click=${() => {
                this._askIndex = index + 1;
              }}
            >${icon("chevronRight", 12)}</button>
          </span>`
        : nothing;
    const body =
      entry.ask.type === "permission"
        ? this.#permissionAsk(entry, state, pager)
        : this.#elicitationAsk(entry, pager);
    return html`<section class="part ask open asking" tabindex="-1" aria-label="The agent asks">
      ${body}
      <div class="ask-foot">
        ${this.#touch.matches ? nothing : html`<span class="hint">${this.#askHint(entry)}</span>`}
        <button class="link" @click=${() => this.composeInstead(true)}>
          Write a message instead
        </button>
      </div>
    </section>`;
  }

  #askHint(entry: AskEntry): unknown {
    const stop = html`<kbd>${this.#chord("stop")}</kbd> stops`;
    if (entry.ask.type !== "permission") return stop;
    const options = entry.ask.request.options;
    const first = options[0];
    return html`<kbd>1</kbd>${options.length > 1 ? html`–<kbd>${options.length}</kbd>` : nothing}
      answer${first ? html` · <kbd>Enter</kbd> ${first.name}` : nothing} · ${stop}`;
  }

  #permissionAsk(entry: AskEntry, state: ChatState, pager: unknown): TemplateResult {
    const request = (entry.ask as { request: RequestPermissionRequest }).request;
    const subject = request.subject as { type: string; cwd?: string } | null | undefined;
    const line = askSubject(entry, state);
    const reject = request.options.find((o) => o.kind.startsWith("reject"));
    const reason = () =>
      this.renderRoot.querySelector<HTMLInputElement>(".ask-reason")?.value ?? "";
    const choose = (option: PermissionOption) =>
      this.#controller?.answerPermission(
        entry.id,
        option.optionId,
        option.kind.startsWith("reject") ? reason() : undefined,
      );
    return html`<div class="ask-head">
        ${icon("alertTriangle", 13)}<span class="what">Allow?</span
        ><span class="title">${inline(request.title)}</span>${pager}
      </div>
      ${request.description ? html`<div class="description">${request.description}</div>` : nothing}
      ${
        line
          ? html`<pre class="ask-line">${line}${
              subject?.type === "command" && subject.cwd
                ? html`<span class="cwd">  in ${subject.cwd}</span>`
                : nothing
            }</pre>`
          : nothing
      }
      <div class="ask-answers">
        ${request.options.map(
          (option, n) => html`<button
            class="ask-answer ${option.kind.startsWith("reject") ? "reject" : ""} ${n === 0 ? "default" : ""}"
            @click=${() => choose(option)}
          >
            ${this.#touch.matches ? nothing : html`<kbd>${n + 1}</kbd>`}${option.name}
          </button>`,
        )}
      </div>
      ${
        reject
          ? html`<input
              class="ask-reason"
              type="text"
              enterkeyhint="send"
              placeholder=${
                this.#touch.matches
                  ? `What to do instead, then tap ${reject.name}`
                  : "Or tell the agent what to do instead, and Enter to reject"
              }
              @keydown=${(e: KeyboardEvent) => {
                if (e.key === "Escape") {
                  // Escape leaves the field for the options, whose keys answer.
                  this.renderRoot.querySelector<HTMLElement>(".asking")?.focus();
                  return;
                }
                if (e.key !== "Enter" || e.isComposing || !reason().trim()) return;
                e.preventDefault();
                choose(reject);
              }}
            />`
          : nothing
      }`;
  }

  #elicitationAsk(entry: AskEntry, pager: unknown): TemplateResult {
    const request = entry.ask.request as {
      mode: string;
      message: string;
      url?: string;
      requestedSchema?: {
        properties?: Record<string, ElicitationPropertySchema>;
        required?: string[] | null;
      };
    };
    const [lead = "", ...rest] = request.message.split("\n");
    const more = rest.join("\n").trim();
    return html`<div class="ask-head">
        ${icon("alertTriangle", 13)}<span class="what">Answer?</span
        ><span class="title">${inline(lead)}</span>${pager}
      </div>
      ${more ? html`<div class="description">${more}</div>` : nothing}
      <div class="ask-body">
        ${
          request.mode === "form"
            ? this.#form(entry.id, request.requestedSchema ?? {})
            : html`${request.url ? html`<pre class="ask-line">${request.url}</pre>` : nothing}
                <div class="ask-answers">
                  <button class="ask-answer primary default" @click=${() => this.#controller?.answerElicitation(entry.id, { action: "accept" })}>Done</button>
                  <button class="ask-answer reject" @click=${() => this.#controller?.answerElicitation(entry.id, { action: "decline" })}>Decline</button>
                </div>`
        }
      </div>`;
  }

  /** Focus is in the Chat: in its shadow root, or in an element the host put in it. */
  #hasFocus(): boolean {
    const active = document.activeElement;
    return active === this || (active !== null && this.contains(active));
  }

  #form(
    id: string,
    schema: { properties?: Record<string, ElicitationPropertySchema>; required?: string[] | null },
  ): TemplateResult {
    const fields = Object.entries(schema.properties ?? {});
    const required = new Set(schema.required ?? []);
    const submit = (e: Event) => {
      e.preventDefault();
      const form = e.target as HTMLFormElement;
      const content: Record<string, string | number | boolean | string[]> = {};
      for (const [name, field] of fields) {
        const type = (field as { type: string }).type;
        if (type === "boolean") {
          content[name] = (form.elements.namedItem(name) as HTMLInputElement).checked;
        } else if (type === "array") {
          content[name] = [
            ...form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]:checked`),
          ].map((i) => i.value);
        } else {
          const value = (form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement)
            .value;
          if (value === "") continue;
          content[name] = type === "number" || type === "integer" ? Number(value) : value;
        }
      }
      this.#controller?.answerElicitation(id, { action: "accept", content });
    };
    return html`<form @submit=${submit}>
      <div class="form">
        ${fields.map(([name, field]) => {
          const f = field as Record<string, unknown> & {
            type: string;
            title?: string;
            description?: string;
          };
          return html`<label for=${name}
              >${f.title ?? name}${required.has(name) ? html`<span class="required"> *</span>` : nothing}</label
            >
            <div class="field">
              ${formField(name, f, required.has(name))}
              ${f.description ? html`<span class="hint">${f.description}</span>` : nothing}
            </div>`;
        })}
      </div>
      <div class="ask-answers" style="margin-top:calc(8 * var(--px))">
        <button class="ask-answer primary default" type="submit">Submit</button>
        <button
          class="ask-answer reject"
          type="button"
          @click=${() => this.#controller?.answerElicitation(id, { action: "decline" })}
        >
          Decline
        </button>
      </div>
    </form>`;
  }

  #notice(entry: NoticeEntry): TemplateResult {
    const name: IconName = entry.severity === "info" ? "infoCircle" : "alertCircle";
    return html`<div class="part row notice ${entry.severity}" data-entry=${entry.id}>
      <span class="status"></span><span class="kind">${icon(name, 13)}</span
      ><span class="title">${entry.title}</span><span class="note">${entry.description ?? ""}</span>
    </div>`;
  }

  /**
   * A compaction: while it runs, the line it will leave with a light flowing
   * through it; once done, that line, holding what it folded, which opens
   * there as it was, followed by the summary the agent carried forward.
   */
  #compaction(
    entry: CompactionEntry,
    folded?: { fold: Compacted; history: readonly Item[] },
  ): TemplateResult {
    if (entry.status === "in_progress") {
      return html`<div class="part compacting" role="status">
        <span class="label">${icon("fold", 12)} Compacting the context</span>
      </div>`;
    }
    const open = this.#unfolded.has(entry.id);
    const prompts = folded
      ? html`<span class="sep">·</span> ${folded.fold.prompts}
          ${folded.fold.prompts === 1 ? "prompt" : "prompts"}`
      : nothing;
    const label =
      entry.status === "failed"
        ? `Compaction failed${entry.error ? `: ${entry.error}` : ""}`
        : "Context compacted";
    return html`<details class="part compaction folded" ?open=${open} data-entry=${entry.id}>
      <summary
        aria-expanded=${open ? "true" : "false"}
        title=${open ? "Fold the earlier conversation" : "Show the earlier conversation"}
        @click=${(e: Event) => {
          e.preventDefault();
          this.#toggle(this.#unfolded, entry.id);
        }}
      >
        <span class="chevron">${icon("chevronRight", 11)}</span>${icon("fold", 12)} ${label}
        ${prompts}
      </summary>
      ${
        open
          ? html`<div class="folded-body">
              ${
                folded && folded.history.length > 0
                  ? html`<div class="history">
                      ${repeat(
                        folded.history,
                        (item) => item.key,
                        (item) => item.draw(),
                      )}
                    </div>`
                  : nothing
              }
              ${
                entry.summary.length > 0
                  ? html`<div class="summary-rule">What the agent carried forward</div>
                      <div class="summary">${this.#markdown(textOf(entry.summary))}</div>`
                  : nothing
              }
            </div>`
          : nothing
      }
    </details>`;
  }

  /** What a subagent's row and its sheet say of it: who it is, what it was given, how it stands. */
  #aboutSubagent(state: ChatState, sessionId: string, at: Entry | undefined) {
    const subagent: Subagent | undefined = state.subagents[sessionId];
    const starter = at?.kind === "tool" ? at : undefined;
    const status = subagentState({
      working: subagent ? isWorking(subagent) : null,
      starter: starter?.status ?? null,
      outcome: subagent ? (lastTurn(subagent)?.outcome ?? null) : null,
      cutOff: subagent?.cutOff ?? false,
    });
    const steps = (subagent?.entries ?? []).filter((e): e is ToolEntry => e.kind === "tool");
    const task = subagent?.entries.find((e) => e.kind === "session-message");
    const description =
      subagent?.description ?? (task ? firstLine(textOf(task.content)) : (starter?.title ?? ""));
    const name = subagent?.title ?? starter?.title ?? "Subagent";
    const head = html`<span class="status">${icon(standingIcon(status), 13)}</span
      ><span class="kind">${icon("robot", 13)}</span>`;
    const times = subagentTimes(subagent?.times, Date.now(), status === "running");
    const since = subagent?.times?.endedAt === null ? subagent.times.startedAt : null;
    const elapsed = times.elapsed === null ? null : this.#elapsed(times.elapsed, since);
    return { subagent, status, steps, description, name, head, times, elapsed };
  }

  #subagent(state: ChatState, sessionId: string, at: Entry): TemplateResult {
    const { subagent, status, steps, description, name, head, elapsed } = this.#aboutSubagent(
      state,
      sessionId,
      at,
    );
    const running = status === "running";
    const opened = this.#cards.has(sessionId);
    const { shown, earlier } = stepsShown(steps, { running, all: opened });
    const toggle = () => this.#toggle(this.#cards, sessionId);
    return html`<div class="part subagent ${status} ${opened ? "opened" : ""}">
      <button
        class="subagent-head"
        data-at=${at.id}
        title="Open what it did"
        @click=${() => this.#openSheet(sessionId, at.id)}
      >
        ${head}<span class="name ${running ? "shimmer" : ""}">${name}</span
        ><span class="description ${running ? "shimmer" : ""}">${description}</span
        >${inBackground(state, sessionId) ? html`<span class="where">background</span>` : nothing}<span class="count">${steps.length === 1 ? "1 step" : `${steps.length} steps`}</span
        >${elapsed === null ? nothing : html`<span class="duration">${elapsed}</span>`}<span class="chevron">${icon("chevronRight", 12)}</span>
      </button>
      ${
        shown.length > 0
          ? html`<div class="subagent-steps">
              ${
                earlier > 0 || opened
                  ? html`<button class="subagent-more" tabindex="-1" @click=${toggle}>
                      ${opened ? "Fewer steps" : earlierSteps(earlier)}
                    </button>`
                  : nothing
              }${shown.map((s) => (isPeerRow(s) ? this.#peer(s, subagent ?? state) : this.#tool(s, subagent ?? state)))}
            </div>`
          : nothing
      }
    </div>`;
  }

  /** Lays subagent `sessionId`'s transcript over the conversation, the row that started it at `at`. */
  #openSheet(sessionId: string, at: string): void {
    this._sheet = { sessionId, at };
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>(".agent-view .view-back")?.focus(),
    );
  }

  /** Back from a subagent's sheet to the conversation, at the row it was opened from. */
  #closeSheet(): void {
    const sheet = this._sheet;
    const at = sheet && "at" in sheet ? sheet.at : undefined;
    const line = this.#sheetFromList
      ? this.renderRoot.querySelector<HTMLElement>(".bg-item.current")
      : null;
    this.#sheetFromList = false;
    this._sheet = null;
    if (line) {
      line.focus({ preventScroll: true });
      return;
    }
    const row = [...this.renderRoot.querySelectorAll<HTMLElement>(".parts .subagent-head")].find(
      (r) => r.dataset.at === at,
    );
    (row ?? this.renderRoot.querySelector<HTMLElement>(".parts"))?.focus({ preventScroll: true });
  }

  /**
   * A subagent's own transcript, from the task it was given to its report,
   * as a sheet over the conversation, under a header that names it.
   */
  #sheet(state: ChatState, sheet: { sessionId: string; at: string }): unknown {
    const at = state.entries.find((e) => e.id === sheet.at);
    const { subagent, status, steps, description, name, head, times, elapsed } =
      this.#aboutSubagent(state, sheet.sessionId, at);
    const session: Session = subagent ?? { ...state, sessionId: sheet.sessionId };
    const entries = subagent?.entries ?? [];
    const last = lastMessage(entries);
    return html`<section class="agent-view ${status}" aria-label=${`${name}: what it did`}>
      <div class="view-head">
        <button class="view-back" title="Back to the conversation (Esc)" @click=${() => this.#closeSheet()}>
          ${icon("chevronLeft", 13)}Conversation
        </button>
        ${head}<span class="view-name">${name}</span
        ><span class="view-desc">${description}</span
        ><span class="view-count">${steps.length === 1 ? "1 step" : `${steps.length} steps`}</span
        ><span class="view-state ${status}"
          >${standing(status)}${elapsed === null ? nothing : html` · ${elapsed}`}</span
        >
      </div>
      <div
        class="view-body"
        @click=${this.#onTranscriptClick}
        @pointerover=${this.#onTranscriptOver}
      >
        ${entries.map((e) =>
          e.kind === "session-message"
            ? this.#fromParent(e, times.started)
            : this.#entry(e, state, last, session),
        )}
      </div>
    </section>`;
  }

  #foot(state: ChatState): unknown {
    const plans = Object.values(state.plans);
    const plan = plans[plans.length - 1];
    const background = this.#background(state);
    if (!plan && background === nothing) return nothing;
    return html`<div class="foot">${background}${plan ? this.#plan(plan) : nothing}</div>`;
  }

  /**
   * The work running in the background, a line each, under a quiet title
   * that counts what still runs; a finished line stays a moment, checked.
   */
  #background(state: ChatState): unknown {
    const now = Date.now();
    const lines = backgroundLines(state, now);
    const progress = progressUnderWay(state).filter((tool) => this._progressAway.has(tool.id));
    if (lines.length + progress.length === 0) return nothing;
    const running = lines.filter((l) => l.state === "running").length + progress.length;
    const sheet = this._sheet;
    const open = sheet ? ("terminalId" in sheet ? sheet.terminalId : sheet.sessionId) : null;
    return html`<div class="bg-head">Running in the background · ${running}</div>
      <div
        class="bg-list ${lines.length + progress.length > BACKGROUND_LINES ? "many" : ""}"
        role="list"
        aria-label="Running in the background"
        @scroll=${() => this.#fadeBackground()}
      >
        ${repeat(
          progress,
          (tool) => tool.id,
          (tool) => this.#progressLine(tool, now),
        )}
        ${repeat(
          lines,
          (l) => `${l.type}:${l.id}`,
          (l) => this.#backgroundLine(state, l, l.id === open, now),
        )}
      </div>`;
  }

  /** The line that stands for a progress row out of view, and goes to it. */
  #progressLine(tool: ProgressEntry, now: number): TemplateResult {
    const state = progressState(tool, now);
    const took = toolDuration(tool, now);
    const since = toolTimes(tool)?.startedAt ?? null;
    return html`<div class="bg-line" role="listitem"><button
      type="button"
      class="bg-item progress ${state}"
      title="Show it in the conversation"
      @click=${() => void this.showEntry(tool.id)}
    >
      <span class="status">${icon(progressIcon(state), 12)}</span
      ><span class="kind">${icon("repeat", 12)}</span
      ><span class="bg-name">${inline(tool.title || tool.name || "Progress")}</span
      >${this.#progressBar(tool, state, null)}<span class="handled">${handledCount(tool)}</span
      >${took === null ? nothing : html`<span class="duration">${this.#elapsed(formatElapsed(took), since)}</span>`}<span
        class="chevron"
        >${icon("chevronRight", 11)}</span
      >
    </button></div>`;
  }

  #backgroundLine(
    state: ChatState,
    line: BackgroundLine,
    current: boolean,
    now: number,
  ): TemplateResult {
    const elapsed =
      line.elapsed === null
        ? nothing
        : html`<span class="duration">${this.#elapsed(formatElapsed(line.elapsed), line.state === "running" ? now - line.elapsed : null)}</span>`;
    if (line.type === "other") {
      const about = OTHER_WORK[line.kind ?? ""] ?? OTHER_WORK[""];
      return html`<div class="bg-line" role="listitem"><div class="bg-item running other" title=${otherTitle(line, about)}>
        <span class="status">${icon("loader", 12)}</span
        ><span class="kind">${icon(about.icon, 12)}</span
        ><span class="bg-name">${line.name ?? about.name}</span
        ><span class="bg-now">${otherDoing(line, about)}</span
        >${elapsed}<span
          class="chevron"
          aria-hidden="true"
          style="visibility: hidden"
          >${icon("chevronRight", 11)}</span
        >
      </div></div>`;
    }
    const subagent = line.type === "subagent";
    const finished = line.state !== "running";
    const name = line.name ?? (subagent ? "Subagent" : "Shell");
    const press = () => {
      this.#sheetFromList = true;
      if (subagent) this.#openSheet(line.id, this.#announcedAt(state, line.id));
      else this.#openShell(line.id);
    };
    return html`<div class="bg-line" role="listitem"><button
      type="button"
      class="bg-item ${line.state} ${finished ? "leaving" : ""} ${current ? "current" : ""}"
      title=${subagent ? "Show what it is doing" : "Show its output"}
      @click=${press}
    >
      <span class="status">${icon(standingIcon(line.state), 12)}</span
      ><span class="kind">${icon(subagent ? "robot" : "terminal", 12)}</span
      ><span class="bg-name">${subagent ? name : html`<code>${name}</code>`}</span
      ><span class="bg-now">${finished ? standing(line.state) : subagent ? inline(line.doing ?? "") : (line.doing ?? "")}</span
      >${elapsed}<span class="chevron">${icon("chevronRight", 11)}</span>
    </button></div>`;
  }

  /** The sheet open was opened from the background list, to which Esc goes back. */
  #sheetFromList = false;

  /** Fades the background list's lower edge while more of it lies below. */
  #fadeBackground(): void {
    const list = this.renderRoot.querySelector<HTMLElement>(".bg-list");
    if (!list) return;
    list.classList.toggle("below", list.scrollTop + list.clientHeight < list.scrollHeight - 1);
  }

  /** The id of the entry where subagent `sessionId`'s row is drawn: the call that started it, or its announcement. */
  #announcedAt(state: ChatState, sessionId: string): string {
    const at = state.entries.find(
      (e) =>
        (e.kind === "tool" && startedSubagent(e) === sessionId) ||
        (e.kind === "subagent" && e.id === sessionId),
    );
    return at?.id ?? sessionId;
  }

  /** Lays terminal `terminalId`'s output over the conversation. */
  #openShell(terminalId: string): void {
    this._sheet = { terminalId };
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>(".agent-view .view-back")?.focus(),
    );
  }

  /**
   * A shell the agent runs in the background: its output as it printed it,
   * as a sheet over the conversation, under a header that names it.
   */
  #shellSheet(state: ChatState, terminalId: string): TemplateResult {
    const now = Date.now();
    const line = backgroundLine(state, { type: "terminal", id: terminalId }, now);
    const terminal = state.terminals[terminalId];
    const status = line?.state ?? "running";
    const command = terminal?.command ?? "Shell";
    const elapsed = line?.elapsed ?? null;
    return html`<section class="agent-view shell ${status}" aria-label=${command}>
      <div class="view-head">
        <button class="view-back" title="Back to the conversation (Esc)" @click=${() => this.#closeSheet()}>
          ${icon("chevronLeft", 13)}Conversation
        </button>
        <span class="status">${icon(standingIcon(status), 13)}</span
        ><span class="kind">${icon("terminal", 13)}</span
        ><span class="view-name"><code>${command}</code></span
        ><span class="view-desc">Started in the background by the agent</span
        ><span class="view-state ${status}"
          >${standing(status)}${elapsed === null ? nothing : html` · ${this.#elapsed(formatElapsed(elapsed), status === "running" ? now - elapsed : null)}`}</span
        >
      </div>
      <div class="view-body">
        <pre class="view-output"><span class="out-cmd">$ ${command}</span>
${terminal?.output ?? ""}</pre>
      </div>
    </section>`;
  }

  #plan(plan: PlanUpdateContent): TemplateResult {
    if (plan.type === "markdown") {
      return html`<div class="plan">
        <div class="plan-head">${icon("listCheck", 12)} Plan</div>
        ${this.#markdown((plan as { content: string }).content)}
      </div>`;
    }
    const entries =
      (plan as { entries?: Array<{ content: string; status: string }> }).entries ?? [];
    return html`<div class="plan">
      <div class="plan-head">${icon("listCheck", 12)} Plan</div>
      ${entries.map((item) => {
        // Marked as a tool row's status is: done, running, or nothing yet.
        const mark =
          item.status === "completed" ? "done" : item.status === "in_progress" ? "doing" : "todo";
        return html`<div class="item ${mark}">
          <span class="mark" data-mark=${mark}
            >${mark === "done" ? icon("check", 12) : mark === "doing" ? icon("loader", 12) : nothing}</span
          ><span class="text">${item.content}</span>
        </div>`;
      })}
    </div>`;
  }

  /** The completion list last drawn, to keep its chosen item in view as it changes. */
  #shownCompletion: Completion | null = null;

  /** Gives the prompt input what the Chat decides it shows, and names the completion list on it. */
  #viewInput(): void {
    const state = this._state;
    const working = state ? isWorking(state) : false;
    this.#composer.view({
      placeholder: placeholderOf(
        working,
        this.#providers.map((p) => p.trigger),
        this.#touch.matches ? null : this.#chord("send") || null,
      ),
      editable: !state ? "disabled" : this._resolving ? "readonly" : "editable",
      suggestion: suggestionText(state?.suggestion ?? null),
    });
    const field = this.#input.field;
    const completion = this.#composer.completion;
    const attribute = (name: string, value: string | null) => {
      if (value === null) field.removeAttribute(name);
      else field.setAttribute(name, value);
    };
    // The suggestion is drawn where a screen reader does not read; it is told here instead.
    const suggested = this.#composer.suggested;
    attribute(
      "aria-description",
      suggested === null ? null : `Suggested: ${suggested}. Tab writes it here.`,
    );
    attribute("aria-controls", completion ? "completion-list" : null);
    attribute("aria-expanded", completion ? "true" : "false");
    attribute(
      "aria-activedescendant",
      completion && completion.items.length > 0 ? `completion-${completion.selected}` : null,
    );
  }

  #composerCard(state: ChatState | null): TemplateResult {
    const working = state ? isWorking(state) : false;
    const completion = this.#composer.completion;
    const empty = this.#composer.draft.trim() === "";
    const cue = composerCue({
      ready: state !== null,
      working,
      asking: state?.signIn != null || this.#inputState.openAsks > 0,
      sending: state?.pending.some((p) => p.sending) ?? false,
    });
    return html`<form class="composer ${cue === "still" ? "" : cue}" ?hidden=${this.#asking} @submit=${(
      e: Event,
    ) => {
      e.preventDefault();
      void this.#submit();
    }}>
      ${cue === "busy" ? html`<span class="orbit" aria-hidden="true"><span></span></span>` : nothing}
      ${this.#contextPanel(state)}${this.#mcpPanel(state)}${completion ? this.#completionList(completion) : nothing}
      <div class="composer-top">${this.#composerTop()}</div>
      ${this.#input.element}${this.#attachmentStrip()}
      <div class="composer-foot">
        <span class="tools">${this.#composerTools(state)}</span>
        <span class="end">
          ${this.#contextUse(state)}
          ${
            working || this._resolving
              ? html`<button
                  type="button"
                  class="composer-button stop"
                  title="Stop${this.#chordHint("stop")}"
                  aria-label="Stop"
                  @click=${() => this.stop()}
                >
                  ${icon("playerStop", 14)}
                </button>`
              : nothing
          }
          ${
            // Beside Stop, a Send with nothing to send would only be a disabled twin; with a
            // draft it is how a touch user, who has no keys, sends into the work.
            (working && this.#canSend(empty) && !this._resolving) || !(working || this._resolving)
              ? html`<button
                  type="submit"
                  class="composer-button send"
                  title="Send${this.#chordHint("send")}"
                  aria-label="Send"
                  ?disabled=${!this.#canSend(empty) || !state}
                >
                  ${icon("arrowUp", 14)}
                </button>`
              : nothing
          }
        </span>
      </div>
    </form>`;
  }

  /** What sits above the text area: why a setting did not change, and the prompt not sent. */
  #composerTop(): unknown {
    return html`${this.#configError()}${this.#sending()}`;
  }

  /** The mentions being read before the draft is sent, or why it was not sent. */
  #sending(): unknown {
    if (this._resolving) {
      return html`<div class="unsent resolving" role="status">
        ${icon("loader", 12)}<span class="why">Reading what the prompt mentions…</span>
      </div>`;
    }
    if (this._unsent.length === 0) return nothing;
    return html`<div class="unsent" role="alert">
      ${icon("alertCircle", 12)}
      <span class="why">Not sent: ${this._unsent.join("; ")}</span>
      <button
        type="button"
        title="Dismiss"
        aria-label="Dismiss"
        @click=${() => {
          this._unsent = [];
        }}
      >${icon("x", 11)}</button>
    </div>`;
  }

  #attachmentStrip(): unknown {
    if (this._attachments.length === 0 && this._rejected.length === 0) return nothing;
    return html`<div class="strip" role="list" aria-label="Attached images">
      ${this._rejected.map(
        (r) => html`<span class="refused" role="listitem" title=${r.text}>
          ${icon("alertCircle", 12)}<span class="why">${r.text}</span>
          <button
            type="button"
            title="Dismiss"
            aria-label="Dismiss"
            @click=${() => {
              this._rejected = this._rejected.filter((x) => x.id !== r.id);
            }}
          >${icon("x", 11)}</button>
        </span>`,
      )}
      ${this.#attachedTiles()}
    </div>`;
  }

  /** The images on the next prompt, as tiles: no more than `tileRow` lets into one row. */
  #attachedTiles(): unknown {
    const attached = this._attachments;
    const { shown, more } = tileRow(attached.length);
    const gallery: OpenImage[] = attached.map((a) => ({
      data: a.data,
      mimeType: a.mimeType,
      name: a.name,
      source: "attachment",
    }));
    const show = (a: AttachedImage) => {
      const image = gallery[attached.indexOf(a)];
      if (image) this.#showImage(image, gallery);
    };
    const tiles = attached.slice(0, shown).map(
      (a) => html`<span class="thumb" role="listitem">
        <button
          type="button"
          class="thumb-image"
          title="${a.name}, ${formatBytes(a.size)}"
          aria-label="Show ${a.name}"
          @click=${() => show(a)}
        >
          <img alt="" src="data:${a.mimeType};base64,${a.data}" />
        </button>
        <span class="thumb-name">${a.name}</span>
        <span class="thumb-size">${formatBytes(a.size)}</span>
        <button
          type="button"
          class="thumb-remove"
          title="Remove ${a.name}"
          aria-label="Remove ${a.name}"
          @click=${() => this.removeAttachment(a.id)}
        >${icon("x", 11)}</button>
      </span>`,
    );
    const next = attached[shown];
    if (more === 0 || !next) return tiles;
    return html`${tiles}<span class="thumb more-thumb" role="listitem">
        <button
          type="button"
          class="thumb-image"
          title="Show all ${attached.length} images"
          aria-label="Show all ${attached.length} images"
          @click=${() => this.#showList({ from: "attachment" })}
        >
          <img alt="" src="data:${next.mimeType};base64,${next.data}" />
          <span class="more">+${more}</span>
        </button>
        <span class="thumb-name">Show all</span>
        <span class="thumb-size">${attached.length} images</span>
      </span>`;
  }

  /** The toolbar's own tools, left of the delivery. */
  #composerTools(state: ChatState | null): unknown {
    const allowed = this.imagesAllowed;
    return html`<button
        type="button"
        class="composer-tool attach"
        ?disabled=${!state || !allowed}
        title=${allowed ? "Attach images: PNG, JPEG, GIF or WebP" : "The agent takes no images"}
        aria-label="Attach images"
        @click=${() => void this.#pick()}
      >
        ${icon("photo", 15)}
      </button>
      ${this._noImages ? html`<span class="no-images" role="status">This agent takes no images</span>` : nothing}
      <input
        class="pick"
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        multiple
        hidden
        @change=${(e: Event) => {
          const input = e.target as HTMLInputElement;
          void this.attach([...(input.files ?? [])]);
          input.value = "";
        }}
      />${this.#picks(state)}`;
  }

  /** The mode, model and effort the session runs with: each the agent offers picked from its choices in place. */
  #picks(state: ChatState | null): unknown {
    const change = state?.configChange ?? null;
    const focus = async (selector: string) => {
      await this.updateComplete;
      this.renderRoot.querySelector<HTMLElement>(selector)?.focus();
    };
    return picksTemplate({
      picks: composerSettings(state?.configOptions ?? [], this.startedWith ?? {}, change),
      changeable: this.#controller?.canSetConfigOption === true,
      changing: change?.configId ?? null,
      open: this._openPick,
      show: (configId) => {
        this._openPick = configId;
        void focus(".composer-pick.open [aria-selected=true]");
      },
      hide: (refocus) => {
        const open = this._openPick;
        this._openPick = null;
        if (refocus && open !== null) {
          void focus(`.composer-pick[data-config-id="${CSS.escape(open)}"] button`);
        }
      },
      choose: (configId, value) => this.#controller?.setConfigOption(configId, value),
    });
  }

  /** Why the last change to a setting did not take, until the user lets it go or changes one again. */
  #configError(): unknown {
    const failed = this._state?.configError;
    if (!failed) return nothing;
    const option = this._state?.configOptions.find((o) => o.configId === failed.configId);
    const key = `config:${failed.configId}`;
    return html`<div class="unsent config-error" role="alert">
        ${icon("alertCircle", 12)}
        <span class="why">Could not change ${option?.name ?? failed.configId}: ${failed.error.summary}</span>
        ${this.#errorSwitch(key)}
        <button
          type="button"
          class="dismiss"
          title="Dismiss"
          aria-label="Dismiss"
          @click=${() => {
            this.#errors.delete(key);
            this.#controller?.dismissConfigError();
          }}
        >${icon("x", 11)}</button>
      </div>
      ${this.#errorOpened(key, failed.error)}`;
  }

  /** How full the context window is, as a ring and a percentage; nothing until the agent says. */
  #contextUse(state: ChatState | null): unknown {
    const context = state?.context;
    const fill = context ? contextFill(context) : null;
    if (!context || context.used === null || context.size === null || fill === null) return nothing;
    const count = (n: number) => n.toLocaleString("en-US");
    const title = `${count(context.used)} of ${count(context.size)} tokens of context used`;
    const label = `${contextShare(context)} of the context window used`;
    const ring = html`<svg class="ring" viewBox="0 0 16 16" aria-hidden="true">
        <circle class="ring-track" cx="8" cy="8" r="6"></circle>
        <circle
          class="ring-fill"
          cx="8"
          cy="8"
          r="6"
          pathLength="100"
          stroke-dasharray="${fill * 100} 100"
          transform="rotate(-90 8 8)"
        ></circle>
      </svg>
      <span class="share">${contextShare(context)}</span>`;
    if (!this.#controller?.canReadContext) {
      return html`<span class="composer-context" role="img" title=${title} aria-label=${label}
        >${ring}</span
      >`;
    }
    const open = this._contextFrom !== null;
    return html`<button
      type="button"
      class="composer-context"
      title="${title}; show what fills it"
      aria-label="${label}; show what fills it"
      aria-haspopup="dialog"
      aria-expanded=${open ? "true" : "false"}
      @mousedown=${
        // Pressing it would take focus from the open panel, which closes it before the click.
        (e: Event) => e.preventDefault()
      }
      @click=${() => (open ? this.#hideContext(true) : this.#showContext("ring"))}
    >
      ${ring}
    </button>`;
  }

  /** Opens the panel of what fills the context window, read anew. */
  #showContext(from: "ring" | "input"): void {
    this._contextFrom = from;
    this.#controller?.readContext();
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>(".context-panel")?.focus(),
    );
  }

  #hideContext(refocus: boolean): void {
    const from = this._contextFrom;
    this._contextFrom = null;
    if (!refocus) return;
    const ring = this.renderRoot.querySelector<HTMLElement>("button.composer-context");
    if (from === "ring" && ring) ring.focus();
    else this.#input.focus();
  }

  /** What fills the context window, over the composer while it is open. */
  #contextPanel(state: ChatState | null): TemplateResult | typeof nothing {
    if (this._contextFrom === null || !state?.breakdown) return nothing;
    return contextPanel({
      reading: state.breakdown,
      retry: () => this.#controller?.readContext(),
      hide: (refocus) => this.#hideContext(refocus),
    });
  }

  /** Opens the panel of the agent's MCP servers, read anew. */
  #showMcp(): void {
    this._mcpOpen = true;
    this.#controller?.readMcp();
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>(".mcp-panel")?.focus(),
    );
  }

  /** The agent's MCP servers, over the composer while they are open. */
  #mcpPanel(state: ChatState | null): TemplateResult | typeof nothing {
    if (!this._mcpOpen || !state?.mcp) return nothing;
    return mcpPanel({
      mcp: state.mcp,
      retry: () => this.#controller?.readMcp(),
      change: (server, change) => this.#controller?.changeMcp(server, change),
      openPage: (url) => this.#openUrl(url),
      hide: (refocus) => {
        this._mcpOpen = false;
        if (refocus) this.#input.focus();
      },
    });
  }

  /** While the panel is open, reads the servers again as long as one moves unasked. */
  #followMcp(): void {
    const follow = this._mcpOpen && mcpSettles(this._state?.mcp ?? null);
    if (!follow && this.#mcpAgain !== null) clearTimeout(this.#mcpAgain);
    if (!follow) this.#mcpAgain = null;
    if (!follow || this.#mcpAgain !== null) return;
    this.#mcpAgain = setTimeout(() => {
      this.#mcpAgain = null;
      this.#controller?.readMcp();
    }, MCP_AGAIN_MS);
  }

  /** Whether there is something to send. */
  #canSend(empty: boolean): boolean {
    return !empty || this._attachments.length > 0;
  }

  /** ` (Cmd+Enter)`: the first key of `action`, spelled out, for a tooltip. */
  #chordHint(action: "send" | "newline" | "stop"): string {
    const chord = this.#chord(action);
    return chord ? ` (${chord})` : "";
  }

  /** The completion list over the composer: its items, or that none came yet. */
  #completionList(completion: Completion): TemplateResult {
    return html`<div class="commands" role="listbox" id="completion-list">
      ${
        completion.items.length === 0
          ? html`<div class="completion-empty">${emptyCompletionText({
              loading: completion.loading,
              commands: completion.commands,
              reported: this._state?.commandsReported === true,
            })}</div>`
          : completion.items.map(
              (item, n) => html`<button
                type="button"
                role="option"
                id="completion-${n}"
                tabindex="-1"
                aria-selected=${n === completion.selected ? "true" : "false"}
                class="command ${item.kind} ${n === completion.selected ? "selected" : ""}"
                @mousedown=${(e: Event) => e.preventDefault()}
                @click=${() => this.#composer.accept(item)}
              >
                ${icon(completionIcon(item.kind), 12)}<span class="name">${item.label}</span
                >${item.hint ? html`<span class="hint">${item.hint}</span>` : nothing}<span class="description"
                  >${item.detail ?? ""}</span
                >${completion.kinds ? html`<span class="kind-label">${item.kind}</span>` : nothing}
              </button>`,
            )
      }
    </div>`;
  }

  /** How the first key of `action` is written. */
  #chord(action: "send" | "newline" | "stop"): string {
    const chord = this.effectiveKeymap[action][0];
    return chord ? chordLabel(chord) : "";
  }

  /**
   * Sends the draft, its mentions read first when a provider resolves them:
   * a read that fails, runs too long or brings too much keeps the draft, and
   * says why; one stopped keeps it as well.
   */
  async #submit(): Promise<void> {
    if (this._resolving) return;
    const text = this.#composer.draft;
    if (!text.trim() && this._attachments.length === 0) return;
    this._unsent = [];
    this.#composer.closeCompletion();
    const command = hostCommandOf(text, this.hostCommands);
    if (command) {
      this.#composer.sent();
      this.dispatchEvent(
        new CustomEvent<HostCommand>("host-command", {
          detail: command,
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }
    if (this.#controller?.canReadContext && isContextCommand(text)) {
      this.#composer.sent();
      this.#showContext("input");
      return;
    }
    if (this.#controller?.canManageMcp && isMcpCommand(text)) {
      this.#composer.sent();
      this.#showMcp();
      return;
    }
    const mentions = this.#composer.mentions;
    if (!mentions.needsResolving(text)) {
      this.#sendDraft(text, mentions.links(text));
      return;
    }
    this._resolving = true;
    const epoch = ++this.#resolveEpoch;
    const resolved = await mentions.resolve(
      text,
      this.#controller?.closed ?? new AbortController().signal,
    );
    if (epoch !== this.#resolveEpoch) return;
    this._resolving = false;
    if (resolved.type === "refused") this._unsent = resolved.reasons;
    if (resolved.type === "resolved") this.#sendDraft(text, resolved.blocks);
  }

  #sendDraft(text: string, resources: ContentBlock[]): void {
    this.send(text, resources.length > 0 ? { resources } : {});
    this.#composer.sent();
    this.#follower?.toEnd();
  }

  /** Text is selected in the Chat, or in the prompt input the key was pressed in. */
  #hasSelection(e: KeyboardEvent): boolean {
    const input = this.#input;
    if (e.composedPath().includes(input.field)) {
      const { from, to } = selectionOf(input.state);
      if (from !== to) return true;
    }
    const root = this.renderRoot as ShadowRoot & { getSelection?: () => Selection | null };
    const inShadow = root.getSelection?.()?.toString() ?? "";
    return inShadow !== "" || (document.getSelection()?.toString() ?? "") !== "";
  }

  #onKey = (e: KeyboardEvent): void => {
    const state = this._state;
    if (!state || e.isComposing || this.#fromSlot(e)) return;
    if (this._sheet && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.#closeSheet();
      return;
    }
    if (actionOf(e, this.effectiveKeymap) === "stop" && this.#stopKey(e)) {
      e.preventDefault();
      return;
    }
    const target = e.composedPath()[0];
    if (
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLInputElement ||
      target instanceof HTMLSelectElement
    ) {
      return;
    }
    if (this.#transcriptKey(e, target)) return;
    if (!this.#asking) return;
    const asks = openAsks(state);
    const ask = asks[Math.min(this._askIndex, asks.length - 1)];
    if (ask?.ask.type !== "permission") return;
    const options = ask.ask.request.options;
    // Enter on a button presses that button; elsewhere it takes the first option.
    const n = e.key === "Enter" && !(target instanceof HTMLButtonElement) ? 1 : Number(e.key);
    if (!Number.isInteger(n) || n < 1) return;
    const option = options[n - 1];
    if (!option) return;
    e.preventDefault();
    this.#controller?.answerPermission(ask.id, option.optionId);
  };

  /**
   * Takes a key of the transcript's keymap, pressed in the transcript: not
   * in an ask, which keeps its own keys, nor Enter on a control, which
   * presses it. Returns whether it took the key.
   */
  #transcriptKey(e: KeyboardEvent, target: EventTarget | undefined): boolean {
    const parts = this.renderRoot.querySelector(".parts");
    if (!this.transcriptKeys || !parts || !(target instanceof Element)) return false;
    if (!parts.contains(target) || target.closest(".ask")) return false;
    if (e.key === "Enter" && (this.#asking || target.closest("button, summary, a"))) return false;
    const action = this.#keys.read(e, this.#nav.selecting);
    if (action === null) return false;
    e.preventDefault();
    if (action !== "pending") this.#nav.act(action);
    return true;
  }

  /** The key comes from what the host put in the `composer` slot, which owns its keys. */
  #fromSlot(e: KeyboardEvent): boolean {
    return e
      .composedPath()
      .some(
        (node) =>
          node instanceof Element && node.slot === "composer" && node.parentElement === this,
      );
  }

  /**
   * Acts on the stop key: stops reading the draft's mentions, or else the
   * work running, what the agent runs between turns and cannot name included.
   * With text selected it does neither, so that the key copies the text, as
   * Ctrl+C does everywhere else.
   */
  #stopKey(e: KeyboardEvent): boolean {
    const state = this._state;
    if (!state || this.#hasSelection(e)) return false;
    if (this._resolving) {
      this.#composer.mentions.abort();
      return true;
    }
    if (!canStop(state)) return false;
    this.#controller?.cancel();
    return true;
  }

  #toggle(set: Set<string>, id: string): void {
    if (!set.delete(id)) set.add(id);
    this.requestUpdate();
  }
}

/** Each turn's thinking tokens, by the id of the last reply in it. */
function replyTokens(entries: Entry[]): Map<string, number> {
  const counts = new Map<string, number>();
  let turn: TurnEntry | null = null;
  let reply: string | null = null;
  const close = () => {
    if (turn?.thinkingTokens && reply) counts.set(reply, turn.thinkingTokens);
  };
  for (const entry of entries) {
    if (entry.kind === "turn") {
      close();
      turn = entry;
      reply = null;
    } else if (entry.kind === "agent") {
      reply = entry.id;
    }
  }
  close();
  return counts;
}

/** A file the user clicked in the Chat, for the host to open. */
/** A slash command of the host's the user sent: the `host-command` event's detail. */
export interface HostCommand {
  name: string;
  /** What was written after the command's name. */
  input: string;
}

export interface OpenLocation extends Location {
  source: "tool" | "diff" | "mention" | "link" | "code";
  toolCallId?: string;
}

function keyOf(row: Row, entries: Entry[]): string {
  const entry = entries[row.index] as Entry;
  return `${row.type}:${entry.kind}:${entry.id}`;
}

function toolState(status: string): "running" | "failed" | "cancelled" | "paused" | "done" {
  switch (status) {
    case "pending":
    case "in_progress":
      return "running";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    case "paused":
      return "paused";
    default:
      return "done";
  }
}

function statusIcon(status: string): IconName {
  switch (toolState(status)) {
    case "running":
      return "loader";
    case "failed":
      return "x";
    case "cancelled":
      return "ban";
    case "paused":
      return "playerPause";
    default:
      return "check";
  }
}

/**
 * What other background work is doing: a task's latest summary and the tool
 * it called last, else its type; why unreported work cannot be named, or what
 * became of a stop asked of it; else what is said of its kind.
 */
function otherDoing(line: BackgroundLine, about: OtherWork): unknown {
  const { summary, lastTool } = line.progress ?? { summary: null, lastTool: null };
  if (summary !== null) {
    return lastTool === null ? summary : html`${summary} · <code>${lastTool}</code>`;
  }
  if (line.stopAsked) {
    return line.reason === "uncertain" || line.reason === "coverage_lost"
      ? "Cannot tell what to stop; closing the session ends it"
      : "Asked the agent to stop it";
  }
  const code = lastTool ?? line.doing;
  if (code !== null) return html`<code>${code}</code>`;
  return (line.reason ? UNREPORTED_BECAUSE[line.reason] : null) ?? about.doing ?? "";
}

/** Why the agent cannot say what unreported work is, as its line says it. */
const UNREPORTED_BECAUSE: Record<UnreportedReason, string> = {
  native_running: "The agent says something runs, but lists no task for it",
  uncertain: "Lost track of what the agent runs",
  coverage_lost: "The agent can no longer account for work it reported",
};

/** The hover text of other background work: what it is, then what a task has spent. */
function otherTitle(line: BackgroundLine, about: OtherWork): string {
  const usage = line.progress?.usage;
  const spent = [
    usage?.totalTokens != null ? `${tokens(usage.totalTokens)} tokens` : null,
    usage?.toolUses != null
      ? `${usage.toolUses} tool ${usage.toolUses === 1 ? "use" : "uses"}`
      : null,
    usage?.durationMs != null ? `${formatElapsed(usage.durationMs)} of work` : null,
  ].filter((s) => s !== null);
  return spent.length === 0 ? about.title : `${about.title}\nSo far: ${spent.join(" · ")}`;
}

/** `text` with its `code spans` drawn as code, as agents write titles. */
function inline(text: string): unknown {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 1
      ? html`<code>${part.slice(1, -1)}</code>`
      : part,
  );
}

/** A choice as a form showed it, drawn rather than an input so it does not look as if it could change. */
function readOnlyChoice(
  kind: "radio" | "check",
  chosen: boolean,
  label: string,
  hint: string | null = null,
): TemplateResult {
  return html`<span
    class="ro-choice ${chosen ? "chosen" : ""}"
    role=${kind === "check" ? "checkbox" : "radio"}
    aria-checked=${chosen ? "true" : "false"}
    aria-disabled="true"
    ><span class="ro-mark ${kind}">${chosen ? (kind === "check" ? icon("check", 10) : html`<span class="dot"></span>`) : nothing}</span
    >${label}${hint ? html`<span class="hint">${hint}</span>` : nothing}</span
  >`;
}

/** What was entered in `field`, drawn as its kind of control, read only. */
function answeredValue(field: AnsweredField): TemplateResult {
  const value = field.value;
  switch (field.kind) {
    case "boolean":
      return html`<div class="choices">${readOnlyChoice("check", value === true, "Yes")}</div>`;
    case "choices":
      return html`<div class="choices">
        ${field.options.map((o) => readOnlyChoice("check", Array.isArray(value) && value.includes(o.value), o.label))}
      </div>`;
    case "choice": {
      const chosen = field.options.find((o) => o.value === value);
      return html`<span class="ro-value select ${chosen ? "" : "empty"}"
        >${chosen?.label ?? (value === null ? "Not chosen" : String(value))}${icon("chevronRight", 11)}</span
      >`;
    }
    default:
      return value === null || value === ""
        ? html`<span class="ro-value empty">Not entered</span>`
        : html`<span class="ro-value">${String(value)}</span>`;
  }
}

/** The button that answered a form, or that it was not answered. */
function answerOutcome(action: AnsweredForm["action"] | null): TemplateResult {
  const [glyph, label] =
    action === "accept"
      ? (["check", "Submitted"] as const)
      : action === "decline"
        ? (["x", "Declined"] as const)
        : action === "cancel"
          ? (["playerStop", "Cancelled"] as const)
          : (["progress", "Not answered"] as const);
  return html`<span class="answer-label"></span
    ><span class="outcome ${action ?? "none"}">${icon(glyph, 11)}${label}</span>`;
}

function formField(
  name: string,
  field: Record<string, unknown> & { type: string },
  required: boolean,
): TemplateResult {
  const oneOf = field.oneOf as Array<{ const: string; title: string }> | undefined;
  const choices = field.enum as string[] | undefined;
  if (field.type === "boolean") {
    return html`<label class="check"><input type="checkbox" name=${name} id=${name} ?checked=${field.default === true} /> Yes</label>`;
  }
  if (field.type === "array") {
    const items = field.items as
      | { enum?: string[]; anyOf?: Array<{ const: string; title: string }> }
      | undefined;
    const values =
      items?.anyOf?.map((o) => [o.const, o.title]) ?? items?.enum?.map((v) => [v, v]) ?? [];
    return html`<div class="choices">
      ${values.map(([value, title]) => html`<label><input type="checkbox" name=${name} value=${value ?? ""} /> ${title}</label>`)}
    </div>`;
  }
  if (oneOf || choices) {
    const values = oneOf?.map((o) => [o.const, o.title]) ?? choices?.map((v) => [v, v]) ?? [];
    return html`<select name=${name} id=${name} ?required=${required}>
      ${required ? nothing : html`<option value=""></option>`}
      ${values.map(([value, title]) => html`<option value=${value ?? ""} ?selected=${field.default === value}>${title}</option>`)}
    </select>`;
  }
  const numeric = field.type === "number" || field.type === "integer";
  const bounds = numeric ? numberInput(field) : null;
  return html`<input
    type=${numeric ? "number" : "text"}
    name=${name}
    id=${name}
    step=${bounds?.step ?? nothing}
    min=${bounds?.min ?? nothing}
    max=${bounds?.max ?? nothing}
    ?required=${required}
    .value=${field.default === undefined || field.default === null ? "" : String(field.default)}
  />`;
}

if (!customElements.get("adroit-chat")) customElements.define("adroit-chat", AdroitChat);

declare global {
  interface HTMLElementTagNameMap {
    "adroit-chat": AdroitChat;
  }
}

function completionIcon(kind: string): IconName {
  switch (kind) {
    case "file":
      return "file";
    case "directory":
      return "folder";
    case "skill":
      return "sparkles";
    default:
      return "slash";
  }
}

/** Whether the agent lists subagent `sessionId` as running in the background. */
function inBackground(state: ChatState, sessionId: string): boolean {
  return (state.background ?? []).some((w) => {
    const work = workOf(w);
    return work?.type === "subagent" && work.id === sessionId;
  });
}
