import {
  type ChatError,
  type ContentBlock,
  chatError,
  errorDetails,
  type SessionConfigOption,
} from "@adroit-app/chat-core";
import {
  type AdroitChat,
  chatTokens,
  chordLabel,
  isMac,
  RevealedScrollbars,
  scrollbarStyles,
} from "@adroit-app/chat-ui";
import { css, html, LitElement, nothing, render, type TemplateResult } from "lit";
import { type DraftConnection, draftConnection } from "./draft-connection.ts";
import type { KnownOptions } from "./known-options.ts";
import {
  ago,
  continuesLabel,
  type FolderChoice,
  type FolderOption,
  folderHeading,
  folderOptions,
  isPath,
  nextSuggestion,
  picksLost,
  preselectedAgent,
  type SessionChoice,
  type SessionList,
  type StartAgent,
  type StartChoice,
  type StartFields,
  type StartWith,
  sessionActions,
  sessionList,
  startChoice,
  startError,
} from "./model.ts";
import "./session-picker.ts";
import type { SessionPicked } from "./session-picker.ts";

/** How long a typed path rests before the folders that complete it are asked for. */
const COMPLETE_MS = 80;

const MOD = isMac ? "Meta" : "Ctrl";

/** What the form starts with, as far as the host knows. */
export interface StartDefaults {
  agent?: string | null;
  /** The folder; none for the scratch folder. */
  cwd?: string | null;
  /** A session to offer first in the picker, which opens at once. */
  resume?: string | null;
  /** Open the picker of the sessions in the folder at once. */
  pick?: boolean;
}

/** The picker open: the session it offers first, and its sessions, asked for once. */
interface Picking {
  named: string | null;
  /** The agent and the folder the sessions are listed for, which a pick continues in. */
  agent: string | null;
  cwd: string;
  list: (() => Promise<SessionChoice[] | SessionList>) | null;
}

/** The key Mac users press for Control elsewhere is pressed. */
function mod(e: KeyboardEvent): boolean {
  return e.metaKey || e.ctrlKey;
}

/**
 * The screen a session starts from: the Chat itself, before its session.
 * Where its messages will be stands the form (the folder the session works
 * in, the scratch folder when none is chosen; the agent; the session it
 * continues, if any), and the prompt sent from the Chat's composer, with the
 * images attached and the settings picked there, starts the session. Mod+R
 * lists the sessions in the folder to search and continue one at once. It
 * starts nothing itself: `startSession` does, and a prompt it refuses stays,
 * with why, to be sent again.
 */
export class AdroitSessionStart extends LitElement {
  static {
    AdroitSessionStart.addInitializer((element) => new RevealedScrollbars(element));
  }

  static override properties = {
    agents: { attribute: false },
    defaults: { attribute: false },
    defaultAgent: {},
    recentFolders: { attribute: false },
    completeFolder: { attribute: false },
    pickFolder: { attribute: false },
    listSessions: { attribute: false },
    showSession: { attribute: false },
    readOptions: { attribute: false },
    knownOptions: { attribute: false },
    startSession: { attribute: false },
    home: {},
    scratch: {},
    problem: { attribute: false },
    theme: { reflect: true },
    _fields: { state: true },
    _open: { state: true },
    _typed: { state: true },
    _active: { state: true },
    _completions: { state: true },
    _picking: { state: true },
    _sessions: { state: true },
    _continues: { state: true },
    _copy: { state: true },
    _reading: { state: true },
    _unread: { state: true },
    _starting: { state: true },
  };

  /** The agents the host can start, in the order offered. */
  declare agents: StartAgent[];
  /** What the form starts with. */
  declare defaults: StartDefaults | null;
  /** The agent to start on when the host chose none and no session started lately with one offered. */
  declare defaultAgent: string | null;
  /** The folders sessions started in lately, latest first; the agent the latest started with is the one the form starts on. */
  declare recentFolders: FolderChoice[];
  /** The folders that complete the last segment of `typed`, each a path ending in `/`. */
  declare completeFolder: ((typed: string) => Promise<string[]>) | null;
  /** The system's folder chooser, from the folder chosen; refused with why when it could not open. */
  declare pickFolder: ((from: string) => Promise<string | null>) | null;
  /** The sessions `agent` has in `cwd`, none for the scratch folder, and whether it can continue a copy of one. */
  declare listSessions:
    | ((agent: string, cwd: string | null) => Promise<SessionChoice[] | SessionList>)
    | null;
  /** Brings forward the window that holds the session `id` of `agent`. */
  declare showSession: ((agent: string, id: string) => void) | null;
  /**
   * The settings (ACP's config options) a session of `agent` would start
   * with in `cwd`, or `resume` continued there, with `picked` chosen among
   * them by option id; none when the agent does not tell them before a
   * session.
   */
  declare readOptions:
    | ((
        agent: string,
        cwd: string | null,
        resume: string | null,
        picked: Record<string, string>,
      ) => Promise<SessionConfigOption[] | null>)
    | null;
  /** What each agent last offered, shown while `readOptions` reads it anew. */
  declare knownOptions: KnownOptions | null;
  /** Starts the session chosen; rejects with why when it did not start. */
  declare startSession: ((choice: StartChoice) => Promise<void>) | null;
  /** The home folder, which a folder may be written from as `~`. */
  declare home: string | null;
  /** The scratch folder, where a session with no folder chosen starts. */
  declare scratch: string | null;
  /** Why what the form last asked the host for failed, or what the window was opened for. */
  declare problem: unknown;
  declare theme: "light" | "dark" | undefined;
  declare _fields: StartFields;
  /** The folders are listed under the folder field. */
  declare _open: boolean;
  /** What is typed in the folder field. */
  declare _typed: string;
  /** The folder listed that Enter takes; -1 for none. */
  declare _active: number;
  /** The folders that complete the typed path, as last listed. */
  declare _completions: string[];
  /** The picker of the sessions in the folder is open, offering `named` first, listing what `list` gives. */
  declare _picking: Picking | null;
  /** The sessions the form offers to continue. */
  declare _sessions: SessionList;
  /** The session chosen to continue; empty for a new conversation. */
  declare _continues: string;
  /** Continue a copy of it, leaving it as it is. */
  declare _copy: boolean;
  /** The agent's settings are being read. */
  declare _reading: boolean;
  /** Why the agent's settings could not be read. */
  declare _unread: string | null;
  /** The host is starting the session. */
  declare _starting: boolean;

  /**
   * The Chat the first prompt is written in, for the host to set up as it
   * sets up a session's: its settings, its input, its image dialog.
   */
  readonly chat: AdroitChat;
  readonly #form = document.createElement("div");
  readonly #draft: DraftConnection = draftConnection(
    (prompt) => this.#startWith(prompt),
    (option) => {
      this.requestUpdate();
      // The settings beside the model, as its efforts, are the model's own.
      if (option.category === "model") this.#optionsRead = this.#readOptions();
    },
  );
  #agentPicked = false;
  #asked: string | null = null;
  #completing = 0;
  #settle: ReturnType<typeof setTimeout> | undefined;
  #place: string | null = null;
  #listing = 0;
  #optionsFor: string | null = null;
  #optionsEpoch = 0;
  #optionsRead: Promise<void> = Promise.resolve();

  constructor() {
    super();
    this.agents = [];
    this.defaults = null;
    this.defaultAgent = null;
    this.recentFolders = [];
    this.completeFolder = null;
    this.pickFolder = null;
    this.listSessions = null;
    this.showSession = null;
    this.readOptions = null;
    this.knownOptions = null;
    this.startSession = null;
    this.home = null;
    this.scratch = null;
    this.problem = null;
    this.theme = undefined;
    this._fields = { agent: null, cwd: "" };
    this._open = false;
    this._typed = "";
    this._active = -1;
    this._completions = [];
    this._picking = null;
    this._sessions = { sessions: [], forks: false };
    this._continues = "";
    this._copy = false;
    this._reading = false;
    this._unread = null;
    this._starting = false;
    this.#form.slot = "empty";
    this.#form.className = "start";
    this.chat = document.createElement("adroit-chat");
    this.chat.append(this.#form);
    this.chat.connection = this.#draft;
    this.chat.addEventListener("host-command", (e) => {
      if ((e as CustomEvent<{ name: string }>).detail.name === "resume") this.openPicker();
    });
  }

  /** The folder the session will start in, the scratch folder when none is chosen. */
  get folder(): string | null {
    const cwd = this._fields.cwd.trim();
    if (!cwd) return this.scratch;
    return this.home && /^~(?=\/|$)/.test(cwd) ? `${this.home}${cwd.slice(1)}` : cwd;
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (
      changed.has("defaults") ||
      changed.has("agents") ||
      changed.has("recentFolders") ||
      changed.has("defaultAgent")
    ) {
      const d = this.defaults ?? {};
      this._fields = {
        agent: preselectedAgent(this.agents, {
          chosen: (this.#agentPicked ? this._fields.agent : null) ?? d.agent,
          recent: this.recentFolders,
          defaultAgent: this.defaultAgent,
        }),
        cwd: changed.has("defaults") ? (d.cwd ?? "") : this._fields.cwd,
      };
      if (changed.has("defaults") && (d.pick || d.resume?.trim())) {
        this._picking = this.#picking(d.resume?.trim() || null);
      }
    }
    if (changed.has("listSessions")) {
      this.chat.hostCommands = this.listSessions
        ? [{ type: "command", name: "resume", description: "Continue a session in this folder" }]
        : [];
    }
    this.chat.inert = this._starting;
    if (changed.has("theme")) this.chat.theme = this.theme;
    this.chat.cwd = this.folder;
    const place = JSON.stringify([this._fields.agent, this._fields.cwd.trim()]);
    if (place !== this.#place || changed.has("listSessions")) {
      this.#place = place;
      void this.#listSessions();
    }
    const optionsFor = JSON.stringify([place, this._continues]);
    if (optionsFor !== this.#optionsFor || changed.has("readOptions")) {
      this.#optionsFor = optionsFor;
      this.#loadOptions();
    }
    this.#askForCompletions();
  }

  protected override update(changed: Map<string, unknown>): void {
    super.update(changed);
    render(this.#card(), this.#form);
  }

  protected override firstUpdated(): void {
    if (!this._picking) this.focusPrompt();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // On the document, so the keys work with nothing in the screen focused.
    this.ownerDocument.addEventListener("keydown", this.#onKeydown);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.ownerDocument.removeEventListener("keydown", this.#onKeydown);
    clearTimeout(this.#settle);
  }

  /** Puts the caret in the first prompt. */
  focusPrompt(): void {
    void this.chat.updateComplete.then(() => this.chat.focusInput());
  }

  async #listSessions(): Promise<void> {
    const listing = ++this.#listing;
    const { agent, cwd } = this._fields;
    this._continues = "";
    this._copy = false;
    this._sessions = { sessions: [], forks: false };
    if (!this.listSessions || !agent) return;
    try {
      const listed = sessionList(await this.listSessions(agent, cwd.trim() || null));
      if (listing === this.#listing) this._sessions = listed;
    } catch (error) {
      // The picker lists them again, and says why they could not be listed.
      console.debug("The sessions to continue could not be listed", error);
    }
  }

  /** Offers the settings for what the form is filled in with, forgetting those picked. */
  #loadOptions(): void {
    const { agent, cwd } = this._fields;
    const known =
      this._continues || !agent || !this.readOptions
        ? []
        : (this.knownOptions?.get(agent, cwd.trim()) ?? []);
    this.#draft.offer(known);
    this.#optionsRead = this.#readOptions();
  }

  async #readOptions(): Promise<void> {
    const epoch = ++this.#optionsEpoch;
    const { agent, cwd } = this._fields;
    const folder = cwd.trim();
    const resume = this._continues || null;
    const picked = this.#draft.picked();
    this._unread = null;
    this._reading = false;
    if (!this.readOptions || !agent) return;
    this._reading = true;
    try {
      const options = (await this.readOptions(agent, folder || null, resume, picked)) ?? [];
      if (epoch !== this.#optionsEpoch) return;
      this.#draft.refresh(options);
      if (!resume && Object.keys(picked).length === 0) {
        this.knownOptions?.put(agent, folder, options);
      }
    } catch (error) {
      if (epoch !== this.#optionsEpoch) return;
      this.#draft.refresh([]);
      this._unread = chatError(error).summary;
    }
    this._reading = false;
  }

  get #options(): FolderOption[] {
    return folderOptions({
      recent: this.recentFolders,
      completions: this._completions,
      typed: this._typed,
      home: this.home,
      scratch: this.scratch,
    });
  }

  #askForCompletions(): void {
    const typed = this._typed.trim();
    const complete = this.completeFolder;
    const wanted = this._open && complete && isPath(typed) ? typed : null;
    if (wanted === this.#asked) return;
    this.#asked = wanted;
    this.#completing += 1;
    clearTimeout(this.#settle);
    if (!complete || wanted === null) {
      this._completions = [];
      return;
    }
    const asking = this.#completing;
    this.#settle = setTimeout(() => {
      complete(wanted).then(
        (paths) => {
          if (asking === this.#completing) this._completions = paths;
        },
        () => {
          if (asking === this.#completing) this._completions = [];
        },
      );
    }, COMPLETE_MS);
  }

  #set(fields: Partial<StartFields>): void {
    this._fields = { ...this._fields, ...fields };
    this.problem = null;
  }

  #openFolders(): void {
    this._open = true;
    this._typed = "";
    this._active = -1;
  }

  #closeFolders(): void {
    this._open = false;
    this._typed = "";
    this._active = -1;
  }

  /** Takes a path typed and not yet chosen as the folder, as leaving the field or sending does. */
  #takeTyped(): void {
    if (this._open && isPath(this._typed)) this.#set({ cwd: this._typed.trim() });
  }

  /** Chooses the folder offered; one that completes a path goes on into it. */
  #takeFolder(option: FolderOption): void {
    if (option.kind === "completion") {
      this._typed = option.path;
      this._active = -1;
      return;
    }
    this.#set({ cwd: option.path });
    this.#closeFolders();
  }

  #folderKeydown(e: KeyboardEvent): void {
    if (mod(e)) return;
    const options = this.#options;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!this._open) this.#openFolders();
      this._active = nextSuggestion(this._active, e.key === "ArrowDown" ? 1 : -1, options.length);
    } else if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      const option = options[this._active];
      if (option) this.#takeFolder(option);
      else if (isPath(this._typed)) {
        this.#set({ cwd: this._typed.trim() });
        this.#closeFolders();
      } else if (options[0]) this.#takeFolder(options[0]);
    } else if (e.key === "Escape" && this._open) {
      e.preventDefault();
      e.stopPropagation();
      this.#closeFolders();
    }
  }

  #onKeydown = (e: KeyboardEvent): void => {
    // What the composer's input took, as Neovim takes Ctrl+R, is not the screen's.
    if (e.defaultPrevented || this._picking || this._starting || !mod(e) || e.isComposing) return;
    const key = e.key.toLowerCase();
    if (key === "r" && this.listSessions) {
      e.preventDefault();
      this.openPicker();
    } else if (key === "o" && this.pickFolder) {
      e.preventDefault();
      void this.#choose();
    }
  };

  /** Lists the sessions the chosen agent has in the chosen folder, to continue one. */
  openPicker(): void {
    if (this._starting) return;
    this.#takeTyped();
    this.#closeFolders();
    this._picking = this.#picking(null);
  }

  #picking(named: string | null): Picking {
    const agent = this._fields.agent;
    const cwd = this._fields.cwd.trim() || null;
    const listSessions = this.listSessions;
    return {
      named,
      agent,
      cwd: this._fields.cwd,
      list: listSessions && agent ? () => listSessions(agent, cwd) : null,
    };
  }

  #closePicker(): void {
    this._picking = null;
    void this.updateComplete.then(() => this.focusPrompt());
  }

  async #picked(picked: SessionPicked): Promise<void> {
    const picking = this._picking;
    if (!picking) return;
    if (picked.action === "show") {
      if (picking.agent) this.showSession?.(picking.agent, picked.id);
      return;
    }
    this._picking = null;
    const session = { id: picked.id, fork: picked.action === "fork" };
    try {
      // The fields behind the picker may have changed since it listed the sessions.
      await this.#starting(() => this.#start(picking, { session }));
    } catch (refused) {
      this.problem = refused;
    }
  }

  /** The session chosen to continue, as its agent listed it. */
  get #continued(): SessionChoice | null {
    return this._sessions.sessions.find((s) => s.id === this._continues) ?? null;
  }

  /** The session chosen is held by another window, which the host can show. */
  get #heldElsewhere(): boolean {
    const session = this.#continued;
    const options = { forks: this._sessions.forks, canShow: Boolean(this.showSession) };
    return session !== null && sessionActions(session, options)[0] === "show";
  }

  /** Starts the session as the form is filled in, with `prompt`. */
  #startWith(prompt: ContentBlock[]): Promise<void> {
    this.#takeTyped();
    this.#closeFolders();
    return this.#starting(async () => {
      await this.updateComplete;
      while (this._reading) await this.#optionsRead;
      const lost = this.#draft.lost();
      if (lost.length > 0) {
        // Once, since what is no longer offered at all cannot be picked again.
        this.#draft.letGo();
        throw new Error(`${picksLost(lost)} Pick again, or send again to start without it.`);
      }
      if (this.#heldElsewhere) {
        throw new Error("This session is open in another window: show it, or continue another.");
      }
      await this.#start(this._fields, {
        session: this._continues ? { id: this._continues, fork: this._copy } : null,
        prompt,
        options: this.#draft.shown(),
      });
    });
  }

  /**
   * Runs `start` with the screen held as it is: what it starts from cannot
   * change under it, and nothing can be written that would be lost as the
   * window leaves the page.
   */
  async #starting(start: () => Promise<void>): Promise<void> {
    if (this._starting) throw new Error("The session is already starting");
    this._starting = true;
    this.problem = null;
    try {
      await start();
    } catch (refused) {
      this._starting = false;
      void this.updateComplete.then(() => this.focusPrompt());
      throw explained(refused);
    }
  }

  async #start(fields: StartFields, start: StartWith): Promise<void> {
    const { choice, problem } = startChoice(this.agents, fields, start);
    if (!choice) throw new Error(problem);
    await this.startSession?.(choice);
  }

  async #choose(): Promise<void> {
    let folder: string | null | undefined;
    try {
      folder = await this.pickFolder?.(this._fields.cwd || this.scratch || "");
    } catch (refused) {
      this.problem = refused;
      return;
    }
    if (folder && !this._starting) {
      this.#set({ cwd: folder });
      this.#closeFolders();
    }
  }

  #errorDetails(error: ChatError): TemplateResult | typeof nothing {
    if (error.code === null && error.data === null) return nothing;
    return html`<details class="error-details">
      <summary>Error details</summary>
      <pre>${errorDetails(error)}</pre>
    </details>`;
  }

  #agentLabel(id: string | null): string {
    return (id && this.agents.find((a) => a.id === id)?.label) || "";
  }

  #folderList(options: FolderOption[]): TemplateResult {
    let heading: string | null = null;
    return html`<ul id="folders" class="folders" role="listbox" aria-label="Folders">
      ${options.map((option, i) => {
        const group =
          option.kind === "recent"
            ? "Recent"
            : option.kind === "completion"
              ? "Inside the typed folder"
              : null;
        const title = group && group !== heading ? group : null;
        heading = group;
        return html`${title ? html`<li class="group" role="presentation">${title}</li>` : nothing}
          <li
            id="folder-${i}"
            role="option"
            class="folder ${option.kind} ${i === this._active ? "active" : ""}"
            aria-selected=${i === this._active ? "true" : "false"}
            title=${option.path || (this.scratch ?? "")}
            @mousedown=${(e: Event) => e.preventDefault()}
            @click=${() => this.#takeFolder(option)}
          >
            <span class="name">${option.name}</span>
            <span class="parent">${option.kind === "scratch" ? "no project" : option.parent}</span>
            ${option.agent ? html`<span class="by">${this.#agentLabel(option.agent)}</span>` : nothing}
          </li>`;
      })}
      ${
        options.length === 0
          ? html`<li class="none" role="presentation">
              ${isPath(this._typed) ? "No folder inside it" : "No folder matches"}
            </li>`
          : nothing
      }
    </ul>`;
  }

  #folderField(): TemplateResult {
    const options = this._open ? this.#options : [];
    const active = options[this._active];
    const where = folderHeading(this._fields.cwd, this.home, this.scratch);
    return html`<label for="folder">Starts in</label>
      <div class="where">
        <div class="combo">
          <input
            id="folder"
            role="combobox"
            spellcheck="false"
            autocomplete="off"
            aria-autocomplete="list"
            aria-expanded=${this._open ? "true" : "false"}
            aria-controls="folders"
            aria-activedescendant=${active ? `folder-${this._active}` : nothing}
            placeholder=${this._open ? "Scratch, a folder used lately, or a path" : where.name}
            .value=${this._open ? this._typed : where.scratch ? "" : where.path}
            ?disabled=${this._starting}
            @focus=${() => this.#openFolders()}
            @click=${() => {
              if (!this._open) this.#openFolders();
            }}
            @blur=${() => {
              this.#takeTyped();
              this.#closeFolders();
            }}
            @input=${(e: Event) => {
              this._typed = (e.target as HTMLInputElement).value;
              this._active = -1;
            }}
            @keydown=${(e: KeyboardEvent) => this.#folderKeydown(e)}
          />
          ${this._open ? this.#folderList(options) : nothing}
        </div>
        ${
          this.pickFolder
            ? html`<button
                type="button"
                class="button choose"
                title="Choose a folder (${chordLabel(`${MOD}+o`)})"
                ?disabled=${this._starting}
                @click=${() => void this.#choose()}
              >
                Choose…
              </button>`
            : nothing
        }
      </div>`;
  }

  #agentField(): TemplateResult {
    return html`<label for="agent">Agent setup</label>
      <select
        id="agent"
        .value=${this._fields.agent ?? ""}
        ?disabled=${this._starting}
        @change=${(e: Event) => {
          this.#agentPicked = true;
          this.#set({ agent: (e.target as HTMLSelectElement).value });
        }}
      >
        ${this.agents.map(
          (a) =>
            html`<option value=${a.id} ?selected=${a.id === this._fields.agent}>${a.label}</option>`,
        )}
      </select>`;
  }

  #continuesField(): TemplateResult | typeof nothing {
    if (!this.listSessions) return nothing;
    const now = Date.now();
    return html`<label for="continues">Continues</label>
      <select
        id="continues"
        title="Search the sessions (${chordLabel(`${MOD}+r`)})"
        .value=${this._continues}
        ?disabled=${this._starting}
        @change=${(e: Event) => {
          this._continues = (e.target as HTMLSelectElement).value;
          this._copy = this._sessions.forks && this.#continued?.live === true;
          this.problem = null;
        }}
      >
        <option value="" ?selected=${!this._continues}>A new conversation</option>
        ${this._sessions.sessions.map(
          (s) =>
            html`<option value=${s.id} ?selected=${s.id === this._continues}>
              ${continuesLabel(s, now)}
            </option>`,
        )}
      </select>
      ${this.#continuing(now)}`;
  }

  /** What continuing the session chosen takes care of. */
  #continuing(now: number): TemplateResult | typeof nothing {
    const session = this.#continued;
    if (!session) return nothing;
    if (this.#heldElsewhere) {
      return html`<div class="note">
        <span>It is open in another window.</span>
        <button
          type="button"
          class="button show"
          @click=${() => {
            if (this._fields.agent) this.showSession?.(this._fields.agent, session.id);
          }}
        >
          Show it
        </button>
      </div>`;
    }
    return html`${
      session.live
        ? html`<p class="note warning">
            Changed ${ago(session.updatedAt, now) || "moments ago"}, may still be running elsewhere
          </p>`
        : nothing
    }${
      this._sessions.forks
        ? html`<label class="note copy">
            <input
              type="checkbox"
              .checked=${this._copy}
              ?disabled=${this._starting}
              @change=${(e: Event) => {
                this._copy = (e.target as HTMLInputElement).checked;
              }}
            />
            Continue a copy, leaving the session as it is
          </label>`
        : nothing
    }`;
  }

  #optionsStatus(): TemplateResult | typeof nothing {
    if (this._unread !== null) {
      return html`<div class="options" role="status">
          Could not read the agent's options.<span class="reason">${this._unread}</span>
        </div>
        <button
          type="button"
          class="button retry"
          ?disabled=${this._starting}
          @click=${() => this.#loadOptions()}
        >
          Retry
        </button>`;
    }
    const lost = this.#draft.lost();
    const reading = this._reading && !this.#draft.configOptions?.length;
    if (lost.length === 0 && !reading) return nothing;
    return html`<div class="options" role="status">
      ${lost.length > 0 ? picksLost(lost) : "Reading agent options…"}
    </div>`;
  }

  #card(): TemplateResult {
    const where = folderHeading(this._fields.cwd, this.home, this.scratch);
    const error = this.problem ? startError(this.problem) : null;
    const send = this.chat.effectiveKeymap.send[0];
    return html`<div class="head">
        <svg class="mark" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 9h8M8 13h4" />
          <path d="M12 20l-3-3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v4" />
          <path d="M16 19h6M19 16v6" />
        </svg>
        <h1>New session</h1>
        <p class="path" title=${where.path}>${where.scratch ? where.name : where.path}</p>
      </div>
      ${
        this.agents.length === 0
          ? html`<p class="no-agent">No agent to start: set one up in Settings, under Agents.</p>`
          : html`<div class="card">
              ${this.#folderField()} ${this.#agentField()} ${this.#continuesField()}
              ${this.#optionsStatus()}
            </div>`
      }
      ${error ? html`<p class="problem" role="alert">${error.summary}</p>` : nothing}
      ${error ? this.#errorDetails(error) : nothing}
      ${
        send
          ? html`<p class="legend">
              Send the prompt written below <kbd>${chordLabel(send)}</kbd>
            </p>`
          : nothing
      }`;
  }

  protected override render(): TemplateResult {
    const where = folderHeading(this._fields.cwd, this.home, this.scratch);
    const picking = this._picking;
    return html`${this.chat}
    ${
      picking
        ? html`<adroit-session-picker
            .agent=${this.#agentLabel(picking.agent)}
            .folder=${where.path || where.name}
            .named=${picking.named}
            .theme=${this.theme}
            ?can-show=${Boolean(this.showSession)}
            .listSessions=${picking.list}
            @pick=${(e: CustomEvent<SessionPicked>) => void this.#picked(e.detail)}
            @close=${() => this.#closePicker()}
          ></adroit-session-picker>`
        : nothing
    }`;
  }

  static override styles = [
    chatTokens,
    scrollbarStyles,
    css`
      :host {
        display: block;
        height: 100%;
        background: var(--ground);
        color: var(--text);
        font: calc(13 * var(--px)) / 1.5 var(--sans);
      }
      adroit-chat {
        height: 100%;
      }
      .start {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: calc(10 * var(--px));
        padding: calc(48 * var(--px)) calc(12 * var(--px)) calc(24 * var(--px));
        color: var(--text-2);
        font: calc(13 * var(--px)) / 1.5 var(--sans);
        text-align: center;
      }
      .head {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: calc(4 * var(--px));
      }
      .mark {
        width: calc(28 * var(--px));
        height: calc(28 * var(--px));
        margin-bottom: calc(6 * var(--px));
        fill: none;
        stroke: var(--text-3);
        stroke-width: 1.6;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      h1 {
        margin: 0;
        color: var(--text);
        font-size: calc(15 * var(--px));
        font-weight: 500;
      }
      .path {
        margin: 0;
        overflow-wrap: anywhere;
        color: var(--text-3);
        font: calc(12 * var(--px)) / 1.4 var(--mono);
      }
      .card {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: calc(8 * var(--px)) calc(16 * var(--px));
        align-items: center;
        box-sizing: border-box;
        width: 100%;
        max-width: calc(400 * var(--px));
        margin-top: calc(10 * var(--px));
        padding: calc(14 * var(--px)) calc(16 * var(--px));
        border: 1px solid var(--line);
        border-radius: calc(10 * var(--px));
        background: var(--panel);
        line-height: normal;
        text-align: left;
      }
      .card > label:not(.note) {
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      select,
      #folder {
        box-sizing: border-box;
        width: 100%;
        height: calc(28 * var(--px));
        padding: 0 calc(8 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: var(--raised);
        color: var(--text);
        font: inherit;
        outline: none;
      }
      select {
        -webkit-appearance: none;
        appearance: none;
        padding-right: calc(26 * var(--px));
        background: var(--raised)
          url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23868c96' stroke-width='1.5'/%3E%3C/svg%3E")
          no-repeat right calc(9 * var(--px)) center;
        text-overflow: ellipsis;
      }
      select:focus,
      #folder:focus {
        border-color: var(--run);
      }
      #folder::placeholder {
        color: var(--text-3);
      }
      .where {
        display: flex;
        gap: calc(8 * var(--px));
        min-width: 0;
      }
      .combo {
        position: relative;
        flex: 1;
        min-width: 0;
      }
      .button {
        flex: none;
        height: calc(28 * var(--px));
        padding: 0 calc(12 * var(--px));
        border: 0;
        border-radius: calc(7 * var(--px));
        background: var(--select);
        color: var(--text);
        font: inherit;
        cursor: pointer;
      }
      .button:hover {
        background: var(--line-strong);
      }
      .button:disabled,
      select:disabled,
      #folder:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .folders {
        position: absolute;
        z-index: 20;
        top: calc(100% + calc(4 * var(--px)));
        left: 0;
        right: 0;
        max-height: calc(260 * var(--px));
        overflow-y: auto;
        margin: 0;
        padding: calc(4 * var(--px));
        list-style: none;
        border: 1px solid var(--line-strong);
        border-radius: calc(8 * var(--px));
        background: var(--panel);
        box-shadow: 0 calc(10 * var(--px)) calc(28 * var(--px)) var(--shadow);
      }
      .group,
      .none {
        padding: calc(6 * var(--px)) calc(8 * var(--px)) calc(2 * var(--px));
        color: var(--text-3);
        font-size: calc(11 * var(--px));
      }
      .folder {
        display: grid;
        grid-template-columns: minmax(0, auto) minmax(0, 1fr) auto;
        align-items: baseline;
        gap: calc(8 * var(--px));
        padding: calc(5 * var(--px)) calc(8 * var(--px));
        border-radius: calc(5 * var(--px));
        cursor: pointer;
      }
      .folder:hover,
      .folder.active {
        background: var(--select);
      }
      .folder > span {
        overflow: hidden;
        color: var(--text-3);
        font-size: calc(11.5 * var(--px));
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .folder > .name {
        color: var(--text);
        font-size: calc(12.5 * var(--px));
      }
      .folder.scratch > .name {
        color: var(--run);
      }
      .folder > .parent {
        font-family: var(--mono);
      }
      .note {
        display: flex;
        grid-column: 2;
        align-items: center;
        gap: calc(8 * var(--px));
        margin: 0;
        color: var(--text-2);
        font-size: calc(12 * var(--px));
      }
      .note.warning {
        color: var(--wait);
      }
      .note input {
        margin: 0;
      }
      .options {
        grid-column: 1 / -1;
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      .reason {
        display: block;
        margin-top: calc(2 * var(--px));
        overflow-wrap: anywhere;
        font-size: calc(11.5 * var(--px));
      }
      .retry {
        grid-column: 1 / -1;
        justify-self: start;
      }
      .no-agent {
        margin: calc(8 * var(--px)) 0 0;
        padding: calc(10 * var(--px)) calc(12 * var(--px));
        border: 1px dashed var(--line-strong);
        border-radius: calc(8 * var(--px));
      }
      .problem {
        max-width: calc(400 * var(--px));
        margin: 0;
        color: var(--fail);
      }
      .error-details {
        max-width: calc(400 * var(--px));
        color: var(--fail);
        text-align: left;
      }
      .error-details pre {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        user-select: text;
      }
      .legend {
        margin: calc(6 * var(--px)) 0 0;
        color: var(--text-3);
        font-size: calc(12 * var(--px));
      }
      kbd {
        display: inline-block;
        margin-left: calc(8 * var(--px));
        padding: 0 calc(5 * var(--px));
        border: 1px solid var(--line-strong);
        border-bottom-width: 2px;
        border-radius: calc(4 * var(--px));
        background: var(--raised);
        color: var(--text-2);
        font: calc(10.5 * var(--px)) / calc(16 * var(--px)) var(--mono);
      }
      button:focus-visible,
      select:focus-visible {
        outline: 2px solid var(--run);
        outline-offset: 1px;
      }
    `,
  ];
}

/** `refused` as the Chat says it, with a way forward where there is one; whole, as it came. */
function explained(refused: unknown): unknown {
  const { summary, code, message, data } = startError(refused);
  return summary === chatError(refused).summary
    ? refused
    : { code, message, data: { reason: summary, error: data } };
}

if (!customElements.get("adroit-session-start")) {
  customElements.define("adroit-session-start", AdroitSessionStart);
}

declare global {
  interface HTMLElementTagNameMap {
    "adroit-session-start": AdroitSessionStart;
  }
}
