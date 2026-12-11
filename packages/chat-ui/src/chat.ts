import {
  type AnsweredField,
  type AnsweredForm,
  type AskEntry,
  type AskedQuestions,
  type AttachedImage,
  type AvailableCommand,
  accept,
  answeredForm,
  argumentHint,
  askedQuestions,
  askFor,
  askRecord,
  askSubject,
  askTool,
  attachmentsOf,
  type ChatConnection,
  ChatController,
  type ChatError,
  type ChatState,
  type CompactionEntry,
  type Compacted,
  Completer,
  type CompletionItem,
  type CompletionProvider,
  type CompletionRange,
  type ContentBlock,
  commandProvider,
  completeAll,
  completionAsks,
  contextShare,
  displayTitle,
  type ElicitationPropertySchema,
  errorDetails,
  type Entry,
  type FileFinder,
  findTrigger,
  firstLine,
  formatBytes,
  formatDuration,
  IMAGE_MAX_DIMENSION,
  type InputState,
  imageRefusal,
  imagesOf,
  inputStateOf,
  isWorking,
  type Location,
  lastTurn,
  compacted,
  layOut,
  linkTarget,
  looksLikePath,
  type MessageEntry,
  Mentions,
  money,
  type NoticeEntry,
  type OpenImage,
  openAsks,
  type PermissionOption,
  type PlanUpdateContent,
  parseLocation,
  promptOf,
  questionsLine,
  relativeTo,
  resolveLocation,
  type RequestPermissionRequest,
  type Row,
  type SendOptions,
  type SessionMessageEntry,
  type SessionSetting,
  type SettingChoice,
  type SettingOption,
  type SignInMethod,
  type StartedWith,
  type Subagent,
  type Submission,
  sameInputState,
  sessionFiles,
  sessionSettings,
  takesApiKey,
  type ToolEntry,
  tokenEdit,
  type Transcript,
  type TurnEntry,
  textOf,
  tokens,
  toolDetail,
  toolDiffs,
  toolDuration,
  toolTerminals,
  waitingTools,
} from "@adroit-app/chat-core";
import type { Files } from "@arto-app/markdown/wasm";
import { html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { dragsFiles, filesOf, readImage } from "./attach.ts";
import {
  type Delivery,
  deliveryOf,
  emptyCompletionText,
  movedSelection,
  placeholderOf,
} from "./composer.ts";
import { Follower } from "./follow.ts";
import { numberInput } from "./form.ts";
import { type IconName, icon, kindIcon } from "./icons.ts";
import { actionOf, chordLabel, type Keymap, keymapOf } from "./keymap.ts";
import { PromptRecall, promptTexts } from "./prompt-recall.ts";

/** The unfinished text after a change in the composer or by its host. */
export interface DraftChange {
  text: string;
}
import { markdownSheet } from "./markdown/frontend.ts";
import { svgElementImage } from "./markdown/picture.ts";
import {
  fenced,
  type MarkdownHost,
  type MarkdownPolicy,
  SAFE_MARKDOWN,
  servedPath,
} from "./markdown/render.ts";
import "./markdown/view.ts";
import type { ImageActions } from "./image-actions.ts";
import "./viewer.ts";
import { FONT_SCALE_PROPERTY, fontScaleProperty } from "./scale.ts";
import { chatStyles, documentTokens, tokens as themeTokens } from "./styles.ts";
import { type Drawn, drawnParts, type ToolRenderer } from "./tools.ts";

/** How many of its latest steps a running subagent shows while its card is closed. */
const LATEST_STEPS = 3;

/** How long the note that a clicked path names no file stays. */
const UNFOUND_NOTE_MS = 3000;

/** The widest the menu of the files a clicked path may name is drawn, in pixels. */
const PICK_WIDTH = 360;

/** A transcript drawn, with the session it is: the Chat's own or a subagent's. */
type Session = Transcript & { sessionId: string };

/**
 * The Chat: one ACP session's transcript, the asks it waits on, and a
 * composer to prompt it. Its only input is `connection`.
 */
export class AdroitChat extends LitElement {
  static override properties = {
    connection: { attribute: false },
    theme: { reflect: true },
    markdown: { attribute: false },
    toolRenderer: { attribute: false },
    cwd: {},
    files: { attribute: false },
    imageBaseUrl: { attribute: "image-base-url" },
    openTools: { type: Boolean, attribute: "open-tools" },
    keymap: { attribute: false },
    foldThinking: { type: Boolean, attribute: "fold-thinking" },
    toolWrap: { attribute: "tool-wrap" },
    openLocation: { attribute: false },
    openLink: { attribute: false },
    openLocationEnabled: { type: Boolean, attribute: "open-location-enabled" },
    fileFinder: { attribute: false },
    _pick: { state: true },
    _unfound: { state: true },
    linkifyPaths: { attribute: false },
    titleEditable: { type: Boolean, attribute: "title-editable" },
    agent: { attribute: false },
    _renaming: { state: true },
    _localTitle: { state: true },
    fontScale: { type: Number, attribute: "font-scale" },
    _state: { state: true },
    _draft: { state: true },
    _askIndex: { state: true },
    _composeInstead: { state: true },
    _signInStep: { state: true },
    _completion: { state: true },
    _resolving: { state: true },
    _unsent: { state: true },
    _delivery: { state: true },
    completionProviders: { attribute: false },
    terminalSignIn: { attribute: false },
    imageMaxDimension: { type: Number, attribute: "image-max-dimension" },
    openImage: { attribute: false },
    imageActions: { attribute: false },
    pickImages: { attribute: false },
    _attachments: { state: true },
    _rejected: { state: true },
    _dropping: { state: true },
    _lightbox: { state: true },
  };

  static override styles = [themeTokens, chatStyles, documentTokens];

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
  /** The host's files, for a policy that lets local images be read. */
  declare files: Files | null;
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
  /** A listener of `open-location` opens files: paths are drawn as links. */
  declare openLocationEnabled: boolean;
  /**
   * Looks at the session's files, so that a relative path the user clicks
   * that names no file as written, or not the one the agent worked on, is
   * resolved before it is opened: one file is opened, several are offered,
   * none is said. Without one, a click is passed on as written.
   */
  declare fileFinder: FileFinder | null;
  /** The files a clicked path may name, offered at it for the user to choose. */
  declare _pick: { location: Location; open: (file: string) => void; files: string[] } | null;
  /** Says beside a clicked path that it names no file, for a moment. */
  declare _unfound: string | null;
  /** Inline code in replies that names a file under the session's folder opens it. */
  declare linkifyPaths: boolean;
  /**
   * How large the Chat draws its text, and the spacing that goes with it: 1
   * as designed. Unset, the page's `--adroit-chat-font-scale` says, if it does.
   */
  declare fontScale: number | null;
  /** The session's title can be renamed from the header. */
  declare titleEditable: boolean;
  /**
   * The agent the host runs, named for the header, with the model and mode
   * it started it with; what the agent itself reports of its settings
   * stands over those.
   */
  declare agent: ({ name: string } & StartedWith) | null;
  /** The header's title is a text field, being renamed. */
  declare _renaming: boolean;
  /** The name the user gave the session here, until the agent reports a title after it. */
  declare _localTitle: string | null;
  declare _state: ChatState | null;
  declare _draft: string;
  #recall = new PromptRecall();
  #resolveEpoch = 0;
  #sizedInput: HTMLTextAreaElement | null = null;
  /** Which of the open asks is shown, when there are several. */
  declare _askIndex: number;
  /** The composer is shown though the agent waits on an answer. */
  declare _composeInstead: boolean;
  /** The completion the caret is in: where, what came, which is chosen. */
  /** When the next prompt is sent, as the composer's toolbar chose. */
  declare _delivery: Delivery;
  declare _completion: {
    range: CompletionRange;
    items: CompletionItem[];
    selected: number;
    loading: boolean;
    /** The list is the agent's `/` commands, the Chat's own provider. */
    commands: boolean;
    /** The list merges several providers' items: each shows its kind. */
    kinds: boolean;
  } | null;
  /**
   * The host's completions, after the Chat's own for the agent's `/`
   * commands: what follows each provider's trigger is completed from what it
   * answers. The Chat reads no files itself; paths come from a provider.
   */
  declare completionProviders: CompletionProvider[];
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
  declare _attachments: AttachedImage[];
  /** Files that could not be attached, and why, until the user dismisses them. */
  declare _rejected: Array<{ id: string; text: string }>;
  /** Files are dragged over the Chat. */
  declare _dropping: boolean;
  /** The image shown over the Chat, when the host does not open it. */
  declare _lightbox: OpenImage | null;

  #controller: ChatController | null = null;
  #unsubscribe: (() => void) | null = null;
  #follower: Follower | null = null;
  #tools = new Set<string>();
  /** Errors the user opened the details of, by where they are shown. */
  #errors = new Set<string>();
  /** Tool box sections the user switched against `toolWrap`, by call and section. */
  #rewrapped = new Set<string>();
  /** The view the user switched a tool's output to, by the box and its views; the first when none. */
  #views = new Map<string, string>();
  /** Thinking the user folded or opened, against `foldThinking`. */
  #thoughts = new Set<string>();
  #cards = new Set<string>();
  /** Prompts the user folded to their first line. */
  #prompts = new Set<string>();
  /** The compactions whose folded conversation the user opened. */
  #unfolded = new Set<string>();
  #completer = new Completer(80, (items) => {
    if (this._completion) this._completion = { ...this._completion, items, loading: false };
  });
  /** Items accepted in the draft, sent beside it while still written. */
  #accepted = new Mentions();
  #unrecalledMentions: Mentions | null = null;
  #inputState: InputState = inputStateOf(null, {});
  #asking = false;
  #askFocused = false;
  /** The thinking tokens of each turn, by the turn's last reply. */
  #replyTokens = new Map<string, number>();
  #dark = matchMedia("(prefers-color-scheme: dark)");

  constructor() {
    super();
    this.connection = null;
    this.markdown = {};
    this.toolRenderer = null;
    this.cwd = null;
    this.files = null;
    this.imageBaseUrl = null;
    this.openTools = false;
    this.keymap = null;
    this.foldThinking = false;
    this.toolWrap = "wrap";
    this.openLocation = null;
    this.openLink = null;
    this.openLocationEnabled = false;
    this.fileFinder = null;
    this._pick = null;
    this._unfound = null;
    this.linkifyPaths = true;
    this.fontScale = null;
    this.titleEditable = true;
    this.agent = null;
    this._renaming = false;
    this._localTitle = null;
    this._state = null;
    this._draft = "";
    this._askIndex = 0;
    this._composeInstead = false;
    this._completion = null;
    this._resolving = false;
    this._unsent = [];
    this._delivery = "after";
    this.completionProviders = [];
    this._signInStep = null;
    this.terminalSignIn = null;
    this.imageMaxDimension = IMAGE_MAX_DIMENSION;
    this.openImage = null;
    this.imageActions = null;
    this.pickImages = null;
    this._attachments = [];
    this._rejected = [];
    this._dropping = false;
    this._lightbox = null;
  }

  /** Unfinished composer text, for the host to keep with its conversation. */
  get draft(): string {
    return this._draft;
  }

  set draft(text: string) {
    if (text === this._draft) return;
    this.#resetRecall();
    this.#cancelDraftResolution();
    this.#accepted.clear();
    this.#closeCompletion();
    this.#changeDraft(text);
  }

  #changeDraft(text: string): void {
    if (text === this._draft) return;
    this._draft = text;
    this.dispatchEvent(
      new CustomEvent<DraftChange>("draft-change", {
        detail: { text },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #resetRecall(): void {
    this.#recall.reset();
    this.#unrecalledMentions = null;
  }

  #cancelDraftResolution(): void {
    this.#resolveEpoch++;
    this.#accepted.abort();
    this._resolving = false;
  }

  /** The Chat's own provider, the agent's `/` commands, then the host's. */
  get #providers(): CompletionProvider[] {
    return [this.#commandProvider, ...this.completionProviders];
  }

  #commandProvider = commandProvider(() => this._state?.commands ?? []);

  /**
   * What the providers of `trigger` complete `query` with, merged: the same
   * providers the composer asks, for a host's own input to show its own way.
   */
  async complete(trigger: string, query: string, signal?: AbortSignal): Promise<CompletionItem[]> {
    const asks = completionAsks(this.#providers, trigger, query);
    return completeAll(asks, signal ?? new AbortController().signal);
  }

  /** The controller of the session shown; none before a connection is set. */
  get controller(): ChatController | null {
    return this.#controller;
  }

  /**
   * Sends `text`, with any images, as a prompt, as the composer does.
   * Delivered with `steer`, it stops the work running and runs first when
   * `canSteer`; otherwise the agent takes it in when it can.
   */
  send(text: string, options: SendOptions = {}): void {
    // Without images of its own, a prompt takes the ones attached in the composer.
    if (options.images === undefined && this._attachments.length > 0) {
      const images = this._attachments.map(({ data, mimeType }) => ({ data, mimeType }));
      this.clearAttachments();
      this.send(text, { ...options, images });
      return;
    }
    const sent = promptOf(text, options, this.#inputState);
    if (sent) this.#controller?.send(sent.prompt, { steer: sent.steer });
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
   * `imageMaxDimension`; a file that is no image the agent takes, or any
   * file while the agent takes none, is listed as refused instead. A host that read
   * a file and could not take it passes `{ refused }` with why.
   */
  async attach(files: Iterable<Blob | { refused: string }>): Promise<void> {
    for (const file of files) {
      if (!(file instanceof Blob)) {
        this._rejected = [...this._rejected, { id: crypto.randomUUID(), text: file.refused }];
        continue;
      }
      const name = file instanceof File ? file.name : "image";
      const refusal = this.imagesAllowed
        ? imageRefusal({ name, type: file.type, size: file.size })
        : `${name}: the agent takes no images`;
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

  /** Shows `image` on its own: the host's way, or over the Chat when the host has none. */
  #showImage(image: OpenImage): void {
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
    this._lightbox = image;
    // Its keys (zoom, copy, Escape) go to the viewer at once.
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>(".lightbox adroit-image-viewer")?.focus(),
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
    if (this.#accepted.resolving) this.#accepted.abort();
    else if (this.#inputState.working) this.#controller?.cancel();
  }

  /** The keys in effect: `keymap` over the default, for a host's own input to read too. */
  get effectiveKeymap(): Keymap {
    return keymapOf(this.keymap);
  }

  /** The agent is working in the foreground, or waiting on the user. */
  get working(): boolean {
    return this.#inputState.working;
  }

  /** A prompt sent now with `delivery: "steer"` stops the work running and runs first. */
  get canSteer(): boolean {
    return this.#inputState.canSteer;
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
   * The session's title as the header shows it: the name given here, the
   * agent's, the first prompt's first line, or "New session".
   */
  get sessionTitle(): string {
    return displayTitle(this._state ?? { title: null, entries: [] }, this._localTitle);
  }

  /**
   * Renames the session to `title`: through the agent (`session/set_title`)
   * when it can; otherwise a cancelable `rename-session` event tells the
   * host, which may keep the name itself. The header shows the name either
   * way, until the agent reports a title after it.
   */
  async rename(title: string): Promise<void> {
    const name = title.trim();
    if (!name || name === this.sessionTitle) return;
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
    // A title the agent reports after a rename is the session's own again.
    if (this._localTitle !== null && agent !== this.#titleAtRename) this._localTitle = null;
    const title = this.sessionTitle;
    if (title === this.#toldTitle) return;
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
   * the element in the `composer` slot, or the Chat's own composer.
   */
  focusInput(): void {
    const asking = this.renderRoot.querySelector<HTMLElement>(".asking");
    if (asking) {
      asking.focus();
      return;
    }
    const slotted = this.querySelector<HTMLElement>(':scope > [slot="composer"]');
    (slotted ?? this.renderRoot.querySelector<HTMLElement>("textarea"))?.focus();
  }

  /** Moves focus to the transcript, where the keys scroll it and answer asks. */
  focusTranscript(): void {
    this.renderRoot.querySelector<HTMLElement>(".parts")?.focus();
  }

  /** Scrolls the transcript to its start, as a reader going back up does. */
  scrollToStart(): void {
    const scroller = this.renderRoot.querySelector<HTMLElement>(".parts");
    if (scroller) scroller.scrollTop = 0;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#dark.addEventListener("change", this.#retheme);
    this.addEventListener("keydown", this.#onKey);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#accepted.abort();
    this.#dark.removeEventListener("change", this.#retheme);
    this.removeEventListener("keydown", this.#onKey);
    this.#follower?.dispose();
    if (this.#ticker !== null) clearInterval(this.#ticker);
    this.#ticker = null;
    this.#follower = null;
  }

  protected override firstUpdated(): void {
    const root = this.renderRoot as ShadowRoot;
    root.adoptedStyleSheets = [markdownSheet(), ...root.adoptedStyleSheets];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("fontScale")) {
      const scale = fontScaleProperty(this.fontScale);
      if (scale === null) this.style.removeProperty(FONT_SCALE_PROPERTY);
      else this.style.setProperty(FONT_SCALE_PROPERTY, scale);
    }
    if (changed.has("_composeInstead")) this.#inputChanged();
    if (changed.has("_state") || changed.has("_localTitle")) this.#titleChanged();
    if (changed.has("connection")) {
      this.#resetRecall();
      this.#cancelDraftResolution();
      this.#unsubscribe?.();
      this.#controller?.dispose();
      this.#controller = this.connection ? new ChatController(this.connection) : null;
      this._state = this.#controller?.state ?? null;
      this.#inputChanged();
      this.#unsubscribe =
        this.#controller?.subscribe((state) => {
          this._state = state;
          this.#inputChanged();
        }) ?? null;
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    const input = this.renderRoot.querySelector<HTMLTextAreaElement>(".composer textarea");
    if (input && (changed.has("_draft") || input !== this.#sizedInput)) this.#sizeInput(input);
    this.#sizedInput = input;
    this.toggleAttribute("data-can-open", this.#canOpen);
    // A menu of files opens with its first one focused, for the keys to move from.
    if (changed.has("_pick") && this._pick && !changed.get("_pick")) {
      this.renderRoot.querySelector<HTMLElement>(".file-menu [role=menuitem]")?.focus();
    }
    // The chosen completion stays in view as it moves, and as items come or go.
    if (changed.has("_completion")) {
      this.renderRoot
        .querySelector<HTMLElement>(".commands .command.selected")
        ?.scrollIntoView({ block: "nearest" });
    }
    this.#tick();
    const area = this.renderRoot.querySelector<HTMLElement>(".asking");
    // An ask that takes the composer's place takes its focus too.
    if (area && !this.#askFocused && this.#hasFocus()) area.focus();
    this.#askFocused = area !== null;
    void changed;
    const scroller = this.renderRoot.querySelector<HTMLElement>(".parts");
    const inner = this.renderRoot.querySelector<HTMLElement>(".parts-inner");
    if (scroller && inner && !this.#follower) {
      this.#follower = new Follower(scroller, inner, this.renderRoot.querySelector(".jump-latest"));
    }
  }

  #retheme = (): void => this.requestUpdate();

  /** Files can be opened: the host said so, or gave `openLocation`. */
  get #canOpen(): boolean {
    return this.openLocationEnabled || this.openLocation !== null;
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
   * to the host as `open-location`, web and mail links as `open-link`; inline
   * code in a reply that names a file under the session's folder opens it too.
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
        this.#open(target.location, mention ? "mention" : "link", undefined, anchor);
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
    if (!code || code.closest("pre") || !code.closest(".message.agent")) return;
    code.classList.toggle("loc-code", looksLikePath(code.textContent ?? "", this.cwd));
  };

  #ticker: ReturnType<typeof setInterval> | null = null;

  /** While a timed call runs, redraws once a second so its count runs. */
  #tick(): void {
    const running = (this._state?.entries ?? []).some(
      (e) => e.kind === "tool" && e.times && e.times.startedAt !== null && e.times.endedAt === null,
    );
    if (running && this.#ticker === null) {
      this.#ticker = setInterval(() => this.requestUpdate(), 1000);
    } else if (!running && this.#ticker !== null) {
      clearInterval(this.#ticker);
      this.#ticker = null;
    }
  }

  /** Tells the host, by `input-state-change`, when what an input needs has changed. */
  #inputChanged(): void {
    const next = inputStateOf(this._state, this.#controller?.abilities ?? {});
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
      ${this.#head(state)}
      ${this.#configError(state)}
      <div class="parts-wrap">
        <div
          class="parts"
          tabindex="-1"
          @click=${this.#onTranscriptClick}
          @pointerover=${this.#onTranscriptOver}
          @scroll=${() => {
            if (this._pick || this._unfound) this.requestUpdate();
          }}
        >
          <div class="parts-inner">${state ? this.#transcript(state) : nothing}</div>
          ${
            !state || (state.entries.length === 0 && !state.pending.some((p) => p.sending))
              ? this.#empty(state)
              : nothing
          }
        </div>
        <button class="jump-latest" tabindex="-1" title="Go to the newest output">
          ${icon("arrowBarToDown", 14)} New output
        </button>
      </div>
      ${this.#resolution()}
      ${state ? this.#foot(state) : nothing}
      ${state ? this.#retry(state) : nothing}
      ${state?.signIn ? this.#signIn(state) : state ? this.#asks(state) : nothing}
      <slot name="composer" ?hidden=${this.#asking}>${this.#composer(state)}</slot>
      ${
        this._dropping
          ? html`<div class="drop-target" aria-hidden="true">
              ${icon("photo", 22)}<span>${
                this.imagesAllowed ? "Drop images to attach them" : "The agent takes no images"
              }</span>
            </div>`
          : nothing
      }
      ${this._lightbox ? this.#lightboxView(this._lightbox) : nothing}
    </div>`;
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
  #lightboxView(image: OpenImage): TemplateResult {
    const close = () => {
      this._lightbox = null;
      this.focusInput();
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
  ): TemplateResult {
    return html`<adroit-markdown
      .source=${source}
      .streaming=${streaming}
      .lineBreaks=${lineBreaks}
      .policy=${{ ...this.#policy, ...options }}
      .host=${this.#host}
      theme=${this.#themeName}
    ></adroit-markdown>`;
  }

  #code(language: string, text: string): TemplateResult {
    return this.#markdown(fenced(language, text));
  }

  /** The header's title: renamed in place on a click, Enter or F2. */
  #title(): TemplateResult {
    const title = this.sessionTitle;
    if (this._renaming) {
      const done = (save: boolean, input: HTMLInputElement) => {
        if (!this._renaming) return;
        this._renaming = false;
        if (save) void this.rename(input.value);
      };
      return html`<input
        class="title-field"
        aria-label="The session's title"
        .value=${title}
        @keydown=${(e: KeyboardEvent) => {
          if (e.isComposing) return;
          if (e.key === "Enter") {
            e.preventDefault();
            done(true, e.target as HTMLInputElement);
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            done(false, e.target as HTMLInputElement);
          }
        }}
        @blur=${(e: Event) => done(false, e.target as HTMLInputElement)}
      />`;
    }
    if (!this.titleEditable || !this._state) {
      return html`<span class="title">${title}</span>`;
    }
    const start = async () => {
      this._renaming = true;
      await this.updateComplete;
      const field = this.renderRoot.querySelector<HTMLInputElement>(".title-field");
      field?.focus();
      field?.select();
    };
    return html`<button
      class="title"
      title="Rename the session (F2)"
      @click=${start}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key !== "F2") return;
        e.preventDefault();
        void start();
      }}
    >${title}</button>`;
  }

  /** Which agent runs the session, with its model, effort and mode as far as they are known. */
  #about(state: ChatState | null): TemplateResult | typeof nothing {
    const change = state?.configChange ?? null;
    const settings = sessionSettings(state?.configOptions ?? [], this.agent ?? {}, change);
    const name = this.agent?.name;
    if (!name && settings.length === 0) return nothing;
    const lines = [
      ...(name ? [`Agent: ${name}`] : []),
      ...settings.map((s) => `${s.label}: ${s.value}`),
    ];
    const changeable = this.#controller?.canSetConfigOption === true;
    return html`<span class="about" title=${lines.join("\n")}
      >${name ? html`<span class="agent">${name}</span>` : nothing}${settings.map((s) =>
        s.option && changeable
          ? this.#settingSelect(s, s.option, change?.configId === s.option.configId)
          : html`<span class=${`setting ${s.category}`}><span class="value">${s.value}</span></span>`,
      )}</span
    >`;
  }

  /**
   * A setting the agent reports, as a select over its value: the value reads
   * as the header's text, and the select, laid over it unseen, takes the
   * click and the keys, so it is reached with Tab and changed as any select.
   */
  #settingSelect(
    setting: SessionSetting,
    option: SettingOption,
    changing: boolean,
  ): TemplateResult {
    const groups = new Map<string | null, SettingChoice[]>();
    for (const choice of option.choices) {
      groups.set(choice.group, [...(groups.get(choice.group) ?? []), choice]);
    }
    const choices = (list: SettingChoice[]) =>
      list.map(
        (c) =>
          html`<option value=${c.value} ?selected=${c.value === option.current} title=${c.description ?? ""}>${c.name}</option>`,
      );
    return html`<span class=${`setting ${setting.category} changeable${changing ? " changing" : ""}`}
      ><span class="value">${setting.value}</span>${icon("chevronDown", 9)}<select
        aria-label=${setting.label}
        aria-busy=${changing ? "true" : "false"}
        .value=${live(option.current)}
        @change=${(e: Event) => {
          this.#controller?.setConfigOption(option.configId, (e.target as HTMLSelectElement).value);
          // A change not sent, as while another waits, leaves the select on the value shown.
          this.requestUpdate();
        }}
      >${[...groups].map(([group, list]) =>
        group === null ? choices(list) : html`<optgroup label=${group}>${choices(list)}</optgroup>`,
      )}</select></span
    >`;
  }

  /** Why the last change to a setting did not take, until the user lets it go or changes one again. */
  #configError(state: ChatState | null): TemplateResult | typeof nothing {
    const failed = state?.configError;
    if (!failed) return nothing;
    const option = state.configOptions.find((o) => o.configId === failed.configId);
    return html`<div class="config-error" role="alert">
      ${icon("alertCircle", 12)}
      <span class="why">Could not change ${option?.name ?? failed.configId}: ${failed.error.summary}</span>
      ${this.#errorSwitch(`config:${failed.configId}`)}
      <button @click=${() => this.#controller?.dismissConfigError()}>${icon("x", 11)} Dismiss</button>
    </div>
    ${this.#errorOpened(`config:${failed.configId}`, failed.error)}`;
  }

  #head(state: ChatState | null): TemplateResult {
    const turn = state ? lastTurn(state) : undefined;
    const working = state ? isWorking(state) : false;
    const usage = turn?.outcome === "ended" && turn.usage ? turn.usage : null;
    const context = state?.context;
    return html`<header class="head">
      ${this.#title()}
      ${this._renaming ? nothing : html`${this.#about(state)}<span class="spacer-title"></span>`}
      ${
        state?.account
          ? state.account.signedIn
            ? state.account.label
              ? html`<span class="meta account" title="Signed in">${state.account.label}</span>`
              : nothing
            : html`<span class="ended blocked">Signed out</span>`
          : nothing
      }
      ${
        working
          ? state?.activity === "requires_action"
            ? html`<span class="ended blocked">Waiting for you</span>`
            : html`<span class="ended running">Working</span>`
          : turn?.outcome === "failed"
            ? html`<span class="ended failed" title=${turn.error?.summary ?? ""}>failed: ${turn.error?.summary ?? ""}</span>`
            : turn?.outcome === "cancelled"
              ? html`<span class="ended cancelled">interrupted</span>`
              : turn?.stopReason && turn.stopReason !== "end_turn"
                ? html`<span class="ended cancelled">stopped: ${turn.stopReason.replaceAll("_", " ")}</span>`
                : nothing
      }
      ${usage ? html`<span class="meta">${tokens(usage.inputTokens)} in · ${tokens(usage.outputTokens)} out</span>` : nothing}
      ${
        context
          ? html`<span class="sep"></span
              ><span class="meta" title="${context.used} of ${context.size} tokens"
                >${contextShare(context)} of context${context.cost ? html` · ${money(context.cost)}` : nothing}</span
              >`
          : nothing
      }
    </header>`;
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
    const items: Array<{ key: string; draw: () => unknown }> = [];
    let turn: TurnEntry | null = null;
    // The line goes after the row before it: folded with that row, shown with it.
    let lastFolded = false;
    const ended = () => {
      const t = turn;
      if (t && !lastFolded && (t.outcome === "failed" || t.outcome === "cancelled")) {
        items.push({ key: `end:${t.id}`, draw: () => this.#turnEnd(t) });
      }
    };
    const folds = compacted(state.entries);
    const folded = (index: number) =>
      folds.some((f) => f.start <= index && index < f.end && !this.#unfolded.has(f.compactionId));
    let next = 0;
    for (const row of rows) {
      for (let fold = folds[next]; fold && fold.start <= row.index; fold = folds[++next]) {
        const f = fold;
        const open = this.#unfolded.has(f.compactionId);
        items.push({ key: `compacted:${f.compactionId}`, draw: () => this.#compacted(f, open) });
      }
      const entry = row.type === "entry" ? state.entries[row.index] : undefined;
      if (entry?.kind === "turn") {
        ended();
        turn = entry;
        continue;
      }
      lastFolded = folded(row.index);
      if (lastFolded) continue;
      items.push({ key: keyOf(row, state.entries), draw: () => this.#row(row, state, last) });
    }
    ended();
    for (const p of state.pending) {
      if (p.sending) items.push({ key: `sending:${p.id}`, draw: () => this.#user(p.prompt, true) });
    }
    return html`${repeat(
      items,
      (item) => item.key,
      (item) => item.draw(),
    )}
    ${
      isWorking(state)
        ? html`<div class="working ${state.activity === "requires_action" ? "blocked" : ""}">
            ${
              state.activity === "requires_action"
                ? html`${icon("alertTriangle", 12)} Waiting for you`
                : html`<span class="dots"><span></span><span></span><span></span></span
                    ><span class="shimmer">Working</span>`
            }
          </div>`
        : nothing
    }`;
  }

  #row(row: Row, state: ChatState, last: Entry | undefined): unknown {
    const entries = state.entries;
    switch (row.type) {
      case "quiet": {
        const tool = entries[row.index] as ToolEntry;
        return html`<div class="part row quiet">
          <span class="status"></span><span class="kind">${icon(kindIcon(tool.toolKind), 13)}</span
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
    switch (entry.kind) {
      case "user":
        return this.#user(entry.content, false, entry.id);
      case "agent":
        return this.#agent(entry, isWorking(transcript) && entry === last);
      case "thought":
        return this.#thought(entry, isWorking(transcript) && entry === last);
      case "session-message":
        return this.#fromParent(entry);
      case "tool":
        return this.#tool(entry, transcript);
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
    }
  }

  /** A prompt; one in the transcript, by its `id`, folds to its first line. */
  #user(content: ContentBlock[], sending = false, id?: string): TemplateResult {
    const folded = id !== undefined && this.#prompts.has(id);
    const text = this.#mentions(textOf(content));
    const who = html`${icon("messageUp", 13)} You`;
    return html`<div class="part message user ${sending ? "sending" : ""} ${folded ? "folded" : ""}">
      <div class="who">
        ${
          id === undefined
            ? who
            : html`<button
                class="fold-prompt"
                aria-expanded=${folded ? "false" : "true"}
                title=${folded ? "Show this prompt" : "Fold this prompt"}
                @click=${() => this.#toggle(this.#prompts, id)}
              >
                ${who}<span class="chevron">${icon("chevronRight", 12)}</span>
              </button>`
        }${sending ? html`<span class="sending-mark">Sending…</span>` : nothing}
      </div>
      ${
        folded
          ? html`<div class="first-line">${firstLine(text)}</div>`
          : html`${this.#markdown(text, {}, false, true)} ${this.#attachments(content)}`
      }
    </div>`;
  }

  /** What a compaction folds, one line until opened. */
  #compacted(fold: Compacted, open: boolean): TemplateResult {
    const prompts = `${fold.prompts} ${fold.prompts === 1 ? "prompt" : "prompts"}`;
    return html`<button
      class="part earlier ${open ? "open" : ""}"
      aria-expanded=${open ? "true" : "false"}
      title=${open ? "Fold the earlier conversation" : "Show the earlier conversation"}
      @click=${() => this.#toggle(this.#unfolded, fold.compactionId)}
    >
      <span class="status"><span class="chevron">${icon("chevronRight", 12)}</span></span
      ><span class="kind">${icon("fold", 13)}</span><span class="title"
        >Earlier conversation · ${prompts}</span
      >
    </button>`;
  }

  /** The user's `@path` mentions as links, when the host opens files. */
  #mentions(text: string): string {
    if (!this.#canOpen) return text;
    return text.replace(/(^|\s)@([\w./-]*[\w/])(?=\s|$)/g, (whole, space: string, path: string) =>
      looksLikePath(path, this.cwd) || path.endsWith("/") ? `${space}[@${path}](<${path}>)` : whole,
    );
  }

  #fromParent(entry: SessionMessageEntry): TemplateResult {
    return html`<div class="part message user from-parent">
      <div class="who">${icon("usersGroup", 13)} Task</div>
      ${this.#markdown(textOf(entry.content))}
    </div>`;
  }

  #agent(entry: MessageEntry, streaming: boolean): TemplateResult {
    const text = textOf(entry.content);
    return html`<div class="part message agent">
      ${text.trim() ? this.#markdown(text, {}, streaming) : nothing} ${this.#attachments(entry.content)}
      ${streaming ? html`<span class="streaming"></span>` : nothing}
      ${
        this.#replyTokens.has(entry.id)
          ? html`<div class="reply-meta">${tokens(this.#replyTokens.get(entry.id) ?? 0)} thinking tokens</div>`
          : nothing
      }
    </div>`;
  }

  #thought(entry: MessageEntry, now: boolean): unknown {
    const text = textOf(entry.content);
    // A thought known only by its count has nothing to read; the count goes with the turn's usage.
    if (entry.tally || !text.trim()) return nothing;
    const open = this.foldThinking === this.#thoughts.has(entry.id);
    return html`<div class="part thinking ${open ? "open" : ""}">
      <button
        class="thinking-head"
        aria-expanded=${open ? "true" : "false"}
        title=${open ? "Fold this thinking" : "Show this thinking"}
        @click=${() => this.#toggle(this.#thoughts, entry.id)}
      >
        <span class="status"><span class="chevron">${icon("chevronRight", 12)}</span></span
        ><span class="kind">${icon("notes", 13)}</span><span class="title ${now ? "shimmer" : ""}">Thinking${
          entry.thinkingTokens ? ` for ~${tokens(entry.thinkingTokens)} tokens` : ""
        }</span>
      </button>
      ${open ? html`<div class="thinking-body">${this.#markdown(text, {}, now)}</div>` : nothing}
    </div>`;
  }

  #attachments(content: ContentBlock[]): unknown {
    const all = attachmentsOf(content);
    if (all.length === 0) return nothing;
    return html`<div class="attachments">
      ${all.map((a) =>
        a.type === "image"
          ? this.#imageThumb(a, "message")
          : html`<span class="link" title=${a.uri}>${a.label}</span>`,
      )}
    </div>`;
  }

  #tool(tool: ToolEntry, transcript: Session): TemplateResult {
    const state = toolState(tool.status);
    const open = this.openTools !== this.#tools.has(tool.id);
    const asked = askedQuestions(tool, this.#askFor(tool.id, transcript));
    const detail = asked ? null : toolDetail(tool);
    const took = toolDuration(tool, Date.now());
    const waiting = this._state
      ? waitingTools(this._state, transcript.sessionId).has(tool.id)
      : false;
    return html`<details class="part tool ${state}" ?open=${open}>
      <summary
        title=${tool.name ?? tool.title}
        @click=${(e: Event) => {
          e.preventDefault();
          this.#toggle(this.#tools, tool.id);
        }}
      >
        <span class="status">${icon(statusIcon(tool.status), 13)}</span>
        <span class="kind">${icon(kindIcon(tool.toolKind), 13)}</span>
        <span class="title">${asked ? questionsLine(asked) : inline(tool.title || tool.name || tool.toolKind)}</span>
        <span class=${detail?.code ? "told" : "note"}>${detail?.text ?? ""}</span>
        ${waiting ? html`<span class="waiting">${icon("alertTriangle", 11)} waiting for you</span>` : nothing}
        ${took !== null ? html`<span class="duration" title="How long it took">${formatDuration(took)}</span>` : nothing}
        <span class="chevron">${icon("chevronRight", 12)}</span>
      </summary>
      ${open ? this.#toolBox(tool, transcript) : nothing}
    </details>`;
  }

  /** The ask the Chat answered, or waits on, for tool call `id` of the session `transcript` is. */
  #askFor(id: string, transcript: Session): AskEntry | null {
    return this._state ? askFor(this._state, transcript.sessionId, id) : null;
  }

  #toolBox(tool: ToolEntry, transcript: Session): TemplateResult {
    const parts = drawnParts(tool, this.toolRenderer, this.#askFor(tool.id, transcript));
    const diffs = toolDiffs(tool);
    const terminals = toolTerminals(tool).flatMap((id) => {
      const t = transcript.terminals[id];
      return t ? [t] : [];
    });
    const images = imagesOf(tool.content);
    return html`<div class="tool-box">
      ${parts.input ? this.#section(tool.id, "input", "Input", this.#drawn(parts.input, tool.id)) : nothing}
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
      )}
    </div>`;
  }

  /** One part of a tool's box: its label, a switch between wrapping and scrolling long lines, and what it holds. */
  #section(id: string, name: string, label: unknown, body: unknown): TemplateResult {
    const key = `${id}:${name}`;
    const wrap = (this.toolWrap !== "scroll") !== this.#rewrapped.has(key);
    return html`<div class="section ${name} ${wrap ? "wrap" : "scroll"}">
      <div class="label">
        <span>${label}</span>
        <button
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
    return html`<div class="form answers">
      ${form.message ? html`<span class="answer-label"></span><span class="question">${form.message}</span>` : nothing}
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
          <span class="status">${icon(form.action === "accept" ? "check" : "ban", 13)}</span>
          <span class="kind">${icon("listCheck", 13)}</span>
          <span class="title">${askRecord(entry, state)}</span>
          <span class="chevron">${icon("chevronRight", 12)}</span>
        </summary>
        ${open ? html`<div class="tool-box">${this.#answeredForm(form)}</div>` : nothing}
      </details>`;
    }
    if (entry.answer !== null) {
      return html`<div class="part row ask-record">
        <span class="status">${icon(entry.answer.type === "withdrawn" ? "ban" : "check", 13)}</span
        ><span class="kind">${icon(entry.ask.type === "permission" ? "lock" : "listCheck", 13)}</span
        ><span class="title">${askRecord(entry, state)}</span>
      </div>`;
    }
    if (askTool(entry) !== null) return nothing;
    const title =
      entry.ask.type === "permission"
        ? entry.ask.request.title
        : (entry.ask.request as { message: string }).message;
    return html`<div class="part row ask-record waiting">
      <span class="status">${icon("alertTriangle", 13)}</span><span class="kind"></span
      ><span class="title">Waiting for you · ${inline(firstLine(title))}</span>
    </div>`;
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
      const command = this.terminalSignIn ? await this.terminalSignIn(method) : null;
      this._signInStep = { method, command };
    };
    return html`<section class="part ask open asking signin" tabindex="-1" aria-label="Sign in">
      <div class="ask-head">
        ${icon("lock", 13)}<span class="what">Sign in</span
        ><span class="title"
          >${signIn.reason === "signed_out" ? "You were signed out" : "The agent needs you to sign in"}</span
        >
      </div>
      <div class="description">
        ${
          signIn.reason === "signed_out"
            ? "Sign in again to go on; the prompt that failed can be sent again after."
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
      if (!this.#controller?.state.signIn) this._signInStep = null;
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
    return html`<div class="retry">
      ${icon("refresh", 12)}
      <span class="first">Signed in. Send again: ${firstLine(textOf(retry.prompt))}</span>
      <button class="ask-answer primary" @click=${() => this.#controller?.retrySignedOut()}>
        Retry
      </button>
      <button class="ask-answer reject" @click=${() => this.#controller?.dismissRetry()}>
        Dismiss
      </button>
    </div>`;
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
        <span class="hint">${this.#askHint(entry)}</span>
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
    const rejects = request.options.some((o) => o.kind.startsWith("reject"));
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
            <kbd>${n + 1}</kbd>${option.name}
          </button>`,
        )}
      </div>
      ${
        rejects
          ? html`<input
              class="ask-reason"
              type="text"
              placeholder="Or tell the agent what to do instead, and Enter to reject"
              @keydown=${(e: KeyboardEvent) => {
                if (e.key === "Escape") {
                  // Escape leaves the field for the options, whose keys answer.
                  this.renderRoot.querySelector<HTMLElement>(".asking")?.focus();
                  return;
                }
                if (e.key !== "Enter" || e.isComposing || !reason().trim()) return;
                e.preventDefault();
                const reject = request.options.find((o) => o.kind.startsWith("reject"));
                if (reject) choose(reject);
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
    return html`<div class="ask-head">
        ${icon("alertTriangle", 13)}<span class="what">Asks</span>${pager}
      </div>
      <div class="description">${request.message}</div>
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

  /** Focus is in the Chat: in its shadow root, or on an element the host slotted. */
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
        <button class="ask-answer primary" type="submit">Submit</button>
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
    return html`<div class="part notice ${entry.severity}">
      ${icon(name, 13)}<span class="what">${entry.title}</span>
      ${entry.description ? html`<span class="description">${entry.description}</span>` : nothing}
    </div>`;
  }

  #compaction(entry: CompactionEntry): TemplateResult {
    const label =
      entry.status === "in_progress"
        ? "Compacting the context…"
        : entry.status === "failed"
          ? `Compaction failed${entry.error ? `: ${entry.error}` : ""}`
          : "Context compacted";
    return html`<details class="part compaction">
      <summary>${icon("fold", 12)} ${label}</summary>
      ${entry.summary.length > 0 ? html`<div class="summary">${this.#markdown(textOf(entry.summary))}</div>` : nothing}
    </details>`;
  }

  #subagent(state: ChatState, sessionId: string, at: Entry): TemplateResult {
    const subagent: Subagent | undefined = state.subagents[sessionId];
    const starter = at.kind === "tool" ? at : undefined;
    const running = subagent
      ? isWorking(subagent)
      : starter
        ? toolState(starter.status) === "running"
        : false;
    const failed =
      starter?.status === "failed" || (subagent && lastTurn(subagent)?.outcome === "failed");
    const status = running ? "running" : failed ? "failed" : "done";
    const steps = (subagent?.entries ?? []).filter((e): e is ToolEntry => e.kind === "tool");
    const opened = this.#cards.has(sessionId);
    const shown = opened ? steps : running ? steps.slice(-LATEST_STEPS) : [];
    const task = subagent?.entries.find((e) => e.kind === "session-message");
    const description =
      subagent?.description ?? (task ? firstLine(textOf(task.content)) : (starter?.title ?? ""));
    const result =
      !running && subagent
        ? lastMessage(subagent.entries.filter((e) => e.kind === "agent"))
        : undefined;
    return html`<div class="part subagent ${status} ${opened ? "opened" : ""}">
      <button
        class="subagent-head"
        tabindex="-1"
        title=${opened ? "Show only its latest steps" : "Show every step"}
        @click=${() => this.#toggle(this.#cards, sessionId)}
      >
        <span class="status"
          >${
            running
              ? html`<span class="dots"><span></span><span></span><span></span></span>`
              : icon(failed ? "x" : "check", 12)
          }</span
        >
        <span class="name">${subagent?.title ?? starter?.title ?? "Subagent"}</span>
        <span class="description">${description}</span>
        <span class="count">${steps.length === 1 ? "1 step" : `${steps.length} steps`}</span>
        <span class="chevron">${icon("chevronRight", 12)}</span>
      </button>
      <div class="subagent-steps">${
        shown.length > 0
          ? html`${
              steps.length > shown.length
                ? html`<div class="subagent-more">${steps.length - shown.length} earlier</div>`
                : nothing
            }${shown.map((s) => this.#tool(s, subagent ?? state))}`
          : nothing
      }</div>
      ${
        result && result.kind === "agent"
          ? html`<div class="subagent-result">${this.#markdown(textOf(result.content))}</div>`
          : nothing
      }
    </div>`;
  }

  #foot(state: ChatState): unknown {
    const plans = Object.values(state.plans);
    const plan = plans[plans.length - 1];
    const listed = state.pending.some((p) => !p.sending);
    if (!plan && !listed) return nothing;
    return html`<div class="foot">
      ${plan ? this.#plan(plan) : nothing} ${listed ? this.#pending(state) : nothing}
    </div>`;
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

  #pending(state: ChatState): TemplateResult {
    const waiting = state.pending.filter((p) => p.error === null && !p.sending);
    const failed = state.pending.filter((p) => p.error !== null);
    return html`<div class="queued-list">
      ${
        waiting.length > 0
          ? html`<div class="queued-head">${icon("progress", 12)} Waiting for the agent to read · ${waiting.length}</div>`
          : nothing
      }
      ${waiting.map((p) => this.#submission(p))}
      ${
        failed.length > 0
          ? html`<div class="queued-head">${icon("alertCircle", 12)} Not taken in · ${failed.length}</div>`
          : nothing
      }
      ${failed.map((p) => this.#submission(p))}
    </div>`;
  }

  #submission(p: Submission): TemplateResult {
    const text = textOf(p.prompt);
    return html`<details class="queued ${p.error ? "failed" : ""}">
      <summary>
        <span class="chevron">${icon("chevronRight", 11)}</span>
        <span class="first" title=${p.error?.summary ?? ""}>${firstLine(text)}</span>
        ${
          p.error
            ? html`<span class="actions">
                <button @click=${(e: Event) => {
                  e.preventDefault();
                  this.#controller?.retry(p.id);
                }}>
                  ${icon("refresh", 11)} Send again
                </button>
                <button @click=${(e: Event) => {
                  e.preventDefault();
                  this.#controller?.dismiss(p.id);
                }}>
                  ${icon("x", 11)} Dismiss
                </button>
              </span>`
            : html`<span class="actions">
                ${
                  this.#controller?.abilities.steer && this.#controller.abilities.withdraw
                    ? html`<button
                        title="Stop the work running and take this first"
                        @click=${(e: Event) => {
                          e.preventDefault();
                          this.#controller?.steer(p.id);
                        }}
                      >
                        ${icon("arrowUp", 11)} Send now
                      </button>`
                    : nothing
                }
                ${
                  this.#controller?.abilities.withdraw
                    ? html`<button
                        title="Take it back before the agent does"
                        @click=${(e: Event) => {
                          e.preventDefault();
                          this.#controller?.withdraw(p.id);
                        }}
                      >
                        ${icon("x", 11)} Remove
                      </button>`
                    : nothing
                }
              </span>`
        }
      </summary>
      <div class="queued-whole">${p.error ? html`<strong>${p.error.summary}</strong>\n\n` : nothing}${text}</div>
      ${p.error ? this.#errorBox(`pending:${p.id}`, p.error) : nothing}
    </details>`;
  }

  #composer(state: ChatState | null): TemplateResult {
    const working = state ? isWorking(state) : false;
    const completion = this._completion;
    const empty = this._draft.trim() === "";
    const steerable = working && this.canSteer;
    const delivery = deliveryOf(this._delivery, { working, canSteer: this.canSteer });
    const triggers = this.#providers.map((p) => p.trigger);
    const hint = argumentHint(this._draft, this._state?.commands ?? []);
    return html`<form class="composer" @submit=${(e: Event) => {
      e.preventDefault();
      void this.#submit();
    }}>
      ${completion ? this.#completionList(completion) : nothing}
      <div class="composer-top">${this.#composerTop()}</div>
      <div class="draft">
      ${this.#tokenLayer()}
      <textarea
        rows="1"
        .value=${this._draft}
        ?disabled=${!state}
        ?readonly=${this._resolving}
        placeholder=${placeholderOf(working, triggers)}
        aria-controls=${completion ? "completion-list" : nothing}
        aria-expanded=${completion ? "true" : "false"}
        aria-activedescendant=${
          completion && completion.items.length > 0 ? `completion-${completion.selected}` : nothing
        }
        @input=${(e: Event) => this.#input(e.target as HTMLTextAreaElement)}
        @scroll=${(e: Event) => this.#followScroll(e.target as HTMLTextAreaElement)}
        @keydown=${(e: KeyboardEvent) => this.#composerKey(e)}
        @paste=${(e: ClipboardEvent) => {
          const files = filesOf(e.clipboardData).filter((f) => f.type.startsWith("image/"));
          if (files.length === 0) return;
          e.preventDefault();
          void this.attach(files);
        }}
        @click=${(e: Event) => this.#complete(e.target as HTMLTextAreaElement)}
      ></textarea>
      ${
        hint
          ? html`<div class="ghost" aria-hidden="true"><span class="typed">${this._draft}</span><span class="hint">${hint}</span></div>`
          : nothing
      }
      </div>
      <div class="composer-foot">
        <span class="tools">${this.#composerTools(state)}</span>
        ${
          steerable
            ? html`<span class="delivery" role="radiogroup" aria-label="When the next prompt is sent">
                <button
                  type="button"
                  role="radio"
                  aria-checked=${delivery === "after" ? "true" : "false"}
                  title="The agent takes it in when this turn allows"
                  @click=${() => {
                    this._delivery = "after";
                  }}
                >After this turn</button>
                <button
                  type="button"
                  role="radio"
                  aria-checked=${delivery === "steer" ? "true" : "false"}
                  title="Stop the work running and send it first${this.#chordHint("steer")}"
                  @click=${() => {
                    this._delivery = "steer";
                  }}
                >Steer now</button>
              </span>`
            : nothing
        }
        <span class="spacer"></span>
        <span class="keys-hint" aria-hidden="true">${this.#keysHint(working || this._resolving, steerable)}</span>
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
        <button
          type="submit"
          class="composer-button send"
          title="Send${delivery === "steer" ? " now" : ""}${this.#chordHint("send")}"
          aria-label="Send"
          ?disabled=${!this.#canSend(empty) || !state || this._resolving}
        >
          ${icon("arrowUp", 14)}
        </button>
      </div>
    </form>`;
  }

  /**
   * The accepted mentions drawn as tokens under the text area: the draft
   * laid out in its metrics, the text itself left to the text area.
   */
  #tokenLayer(): unknown {
    const tokens = this.#accepted.tokens(this._draft);
    if (tokens.length === 0) return nothing;
    const parts: unknown[] = [];
    let at = 0;
    for (const { start, end } of tokens) {
      parts.push(this._draft.slice(at, start));
      parts.push(html`<span class="token">${this._draft.slice(start, end)}</span>`);
      at = end;
    }
    parts.push(this._draft.slice(at));
    return html`<div class="tokens" aria-hidden="true">${parts}</div>`;
  }

  /** Keeps the tokens under the text they mark as the text area scrolls. */
  #followScroll(area: HTMLTextAreaElement): void {
    const layer = this.renderRoot.querySelector<HTMLElement>(".tokens");
    if (layer) layer.scrollTop = area.scrollTop;
  }

  /** What sits above the text area: nothing yet; attachments when there are. */
  #composerTop(): unknown {
    return html`${this.#sending()}${this.#attachmentStrip()}`;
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
        (r) => html`<span class="refused" role="listitem">
          ${icon("alertCircle", 12)}<span>${r.text}</span>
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
      ${this._attachments.map(
        (a) => html`<span class="thumb" role="listitem">
          <button
            type="button"
            class="thumb-image"
            title="${a.name}, ${formatBytes(a.size)}"
            aria-label="Show ${a.name}"
            @click=${() =>
              this.#showImage({
                data: a.data,
                mimeType: a.mimeType,
                name: a.name,
                source: "attachment",
              })}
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
      )}
    </div>`;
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
      />`;
  }

  /** Whether there is something to send. */
  #canSend(empty: boolean): boolean {
    return !empty || this._attachments.length > 0;
  }

  /** ` (Cmd+Enter)`: the first key of `action`, spelled out, for a tooltip. */
  #chordHint(action: "send" | "newline" | "steer" | "stop"): string {
    const chord = this.#chord(action);
    return chord ? ` (${chord})` : "";
  }

  /** The composer's keys that apply now, spelled out: steer and stop only while work runs. */
  #keysHint(working: boolean, steerable: boolean): string {
    const part = (action: "send" | "newline" | "steer" | "stop", what: string) => {
      const chord = this.#chord(action);
      return chord ? `${chord} ${what}` : null;
    };
    return [
      part("send", "sends"),
      steerable ? part("steer", "sends now") : null,
      part("newline", "new line"),
      working ? part("stop", "stops") : null,
    ]
      .filter((p) => p !== null)
      .join(" · ");
  }

  /** The completion list over the composer: its items, or that none came yet. */
  #completionList(completion: NonNullable<AdroitChat["_completion"]>): TemplateResult {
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
                @click=${() => this.#accept(item)}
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

  #input(area: HTMLTextAreaElement): void {
    this.#resetRecall();
    this.#changeDraft(area.value);
    this.#sizeInput(area);
    this.#complete(area);
  }

  #sizeInput(area: HTMLTextAreaElement): void {
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
    // Only text taller than the field may be, at its cap, scrolls.
    area.style.overflowY = area.scrollHeight > area.clientHeight ? "auto" : "";
  }

  /** Opens, follows or closes the completion the caret is in. */
  #complete(area: HTMLTextAreaElement): void {
    const found = findTrigger(area.value, area.selectionStart, this.#providers);
    if (!found) {
      this.#closeCompletion();
      return;
    }
    // Until the provider answers, what it gave before stays only where it still fits.
    const typed = area.value.slice(found.start, area.selectionStart).toLowerCase();
    this._completion = {
      range: { start: found.start, end: area.selectionStart },
      items: (this._completion?.items ?? []).filter((i) =>
        i.insertText.toLowerCase().startsWith(typed),
      ),
      selected: 0,
      loading: true,
      commands: found.provider === this.#commandProvider,
      kinds: found.asks.length > 1,
    };
    this.#completer.update(found.asks);
  }

  #closeCompletion(): void {
    this.#completer.close();
    this._completion = null;
  }

  #accept(item: CompletionItem): void {
    const completion = this._completion;
    const area = this.renderRoot.querySelector("textarea");
    if (!completion || !area) return;
    const done = accept(this._draft, completion.range, item);
    this.#accepted.accept(item, this.#completer.sourceOf(item));
    this.#resetRecall();
    this.#changeDraft(done.text);
    area.value = done.text;
    area.setSelectionRange(done.caret, done.caret);
    area.focus();
    if (done.again) this.#complete(area);
    else this.#closeCompletion();
  }

  /** Backspace or Delete that reaches into a token takes the whole token out. */
  #tokenKey(e: KeyboardEvent, area: HTMLTextAreaElement): boolean {
    if (e.key !== "Backspace" && e.key !== "Delete") return false;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
    const edit = tokenEdit(
      area.value,
      area.selectionStart,
      area.selectionEnd,
      e.key,
      this.#accepted.tokens(area.value),
    );
    if (!edit) return false;
    e.preventDefault();
    area.value = edit.text;
    area.setSelectionRange(edit.caret, edit.caret);
    this.#input(area);
    return true;
  }

  /** The keys of an open completion list: moving, accepting, closing. */
  #completionKey(e: KeyboardEvent): boolean {
    const completion = this._completion;
    if (!completion) return false;
    const count = completion.items.length;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.#closeCompletion();
      return true;
    }
    if (count === 0) {
      if (
        e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        ["p", "n"].includes(e.key.toLowerCase())
      ) {
        e.preventDefault();
        return true;
      }
      return false;
    }
    const moved = movedSelection(completion.selected, count, e);
    if (moved !== null) {
      e.preventDefault();
      this._completion = { ...completion, selected: moved };
      return true;
    }
    const plainEnter = e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.key === "Tab" || plainEnter) {
      e.preventDefault();
      const item = completion.items[completion.selected] ?? completion.items[0];
      if (item) this.#accept(item);
      return true;
    }
    return false;
  }

  #composerKey(e: KeyboardEvent): void {
    const area = e.target as HTMLTextAreaElement;
    // Backspace in an empty text area takes the last image off, as it would a character.
    if (e.key === "Backspace" && area.value === "" && this._attachments.length > 0) {
      e.preventDefault();
      const last = this._attachments[this._attachments.length - 1];
      if (last) this.removeAttachment(last.id);
      return;
    }
    if (e.isComposing) return;
    if (this.#tokenKey(e, area)) return;
    if (this.#completionKey(e)) return;
    switch (actionOf(e, this.effectiveKeymap)) {
      case "previousPrompt":
      case "nextPrompt": {
        e.preventDefault();
        const recalling = this.#recall.active;
        const text =
          actionOf(e, this.effectiveKeymap) === "previousPrompt"
            ? this.#recall.previous(this._draft, promptTexts(this._state?.entries ?? []))
            : this.#recall.next();
        if (text !== undefined) {
          this.#cancelDraftResolution();
          if (!recalling) this.#unrecalledMentions = this.#accepted;
          if (this.#recall.active) this.#accepted = new Mentions();
          else {
            this.#accepted = this.#unrecalledMentions ?? new Mentions();
            this.#unrecalledMentions = null;
          }
          this.#closeCompletion();
          this.#changeDraft(text);
          void this.updateComplete.then(() => {
            if (this._draft === text) area.setSelectionRange(text.length, text.length);
          });
        }
        return;
      }
      case "send":
      case "steer":
        e.preventDefault();
        // The steer key steers whatever is chosen; the send key sends as chosen.
        void this.#submit(actionOf(e, this.effectiveKeymap) === "steer" ? "steer" : undefined);
        return;
      case "newline": {
        // The textarea writes Enter's new line itself; other keys bound to one need it written.
        if (e.key === "Enter") return;
        e.preventDefault();
        const area = e.target as HTMLTextAreaElement;
        area.setRangeText("\n", area.selectionStart, area.selectionEnd, "end");
        this.#input(area);
        return;
      }
    }
  }

  /** How the first key of `action` is written. */
  #chord(action: "send" | "newline" | "steer" | "stop"): string {
    const chord = this.effectiveKeymap[action][0];
    return chord ? chordLabel(chord) : "";
  }

  /**
   * Sends the draft, its mentions read first when a provider resolves them:
   * a read that fails, runs too long or brings too much keeps the draft, and
   * says why; one stopped keeps it as well.
   */
  async #submit(delivery?: Delivery): Promise<void> {
    if (this._resolving) return;
    const text = this._draft;
    if (!text.trim() && this._attachments.length === 0) return;
    const chosen =
      delivery ?? deliveryOf(this._delivery, { working: this.working, canSteer: this.canSteer });
    this._unsent = [];
    this.#closeCompletion();
    if (!this.#accepted.needsResolving(text)) {
      this.#sendDraft(text, chosen, this.#accepted.links(text));
      return;
    }
    this._resolving = true;
    const epoch = ++this.#resolveEpoch;
    const resolved = await this.#accepted.resolve(
      text,
      this.#controller?.closed ?? new AbortController().signal,
    );
    if (epoch !== this.#resolveEpoch) return;
    this._resolving = false;
    if (resolved.type === "refused") this._unsent = resolved.reasons;
    if (resolved.type === "resolved") this.#sendDraft(text, chosen, resolved.blocks);
  }

  #sendDraft(text: string, delivery: Delivery, resources: ContentBlock[]): void {
    this.send(text, {
      delivery,
      ...(resources.length > 0 ? { resources } : {}),
    });
    this._delivery = "after";
    this.#accepted.clear();
    this.#resetRecall();
    this.#changeDraft("");
    const area = this.renderRoot.querySelector("textarea");
    if (area) {
      area.style.height = "auto";
      area.style.overflowY = "";
    }
    this.#follower?.toEnd();
  }

  /** Text is selected in the Chat, or in the field the key was pressed in. */
  #hasSelection(e: KeyboardEvent): boolean {
    const target = e.composedPath()[0];
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
      if (target.selectionStart !== target.selectionEnd) return true;
    }
    const root = this.renderRoot as ShadowRoot & { getSelection?: () => Selection | null };
    const inShadow = root.getSelection?.()?.toString() ?? "";
    return inShadow !== "" || (document.getSelection()?.toString() ?? "") !== "";
  }

  #onKey = (e: KeyboardEvent): void => {
    const state = this._state;
    if (!state || e.isComposing || this.#fromSlot(e)) return;
    if (actionOf(e, this.effectiveKeymap) === "stop" && this._resolving && !this.#hasSelection(e)) {
      e.preventDefault();
      this.#accepted.abort();
      return;
    }
    if (actionOf(e, this.effectiveKeymap) === "stop" && isWorking(state)) {
      // With text selected, the key copies it, as Ctrl+C does everywhere else.
      if (this.#hasSelection(e)) return;
      e.preventDefault();
      this.#controller?.cancel();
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

  /** The key comes from the host's input in the `composer` slot, which owns its keys. */
  #fromSlot(e: KeyboardEvent): boolean {
    return e
      .composedPath()
      .some(
        (node) =>
          node instanceof Element && node.slot === "composer" && node.parentElement === this,
      );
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
export interface OpenLocation extends Location {
  source: "tool" | "diff" | "mention" | "link" | "code";
  toolCallId?: string;
}

function keyOf(row: Row, entries: Entry[]): string {
  const entry = entries[row.index] as Entry;
  return `${row.type}:${entry.kind}:${entry.id}`;
}

function lastMessage(entries: Entry[]): Entry | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e?.kind === "agent" || e?.kind === "thought") return e;
    if (e?.kind === "tool" || e?.kind === "user") return undefined;
  }
  return undefined;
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
