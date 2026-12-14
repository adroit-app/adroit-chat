import {
  type AttachedImage,
  type ChatError,
  chatError,
  errorDetails,
  IMAGE_MAX_DIMENSION,
  imageRefusal,
} from "@adroit-app/chat-core";
import { chatTokens, dragsFiles, filesOf, readImage } from "@adroit-app/chat-ui";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import {
  asksToResume,
  type FolderChoice,
  type FolderOption,
  folderHeading,
  folderOptions,
  isPath,
  nextSuggestion,
  preselectedAgent,
  type SessionChoice,
  type SessionList,
  type StartAgent,
  type StartChoice,
  type StartFields,
  startChoice,
  startError,
} from "./model.ts";
import "./session-picker.ts";
import type { SessionPicked } from "./session-picker.ts";

/** How long a typed path rests before the folders that complete it are asked for. */
const COMPLETE_MS = 80;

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
 * The screen a session starts from: the agent, the folder it works in (the
 * scratch folder when none is chosen) and the first prompt. Sending the
 * prompt asks for the session; Mod+R lists the sessions in the folder, to
 * continue one instead. It starts nothing itself: a start is a `start`
 * event carrying the choice, for the host to start the session and say why
 * when it cannot.
 */
export class AdroitSessionStart extends LitElement {
  static override properties = {
    agents: { attribute: false },
    defaults: { attribute: false },
    defaultAgent: {},
    recentFolders: { attribute: false },
    completeFolder: { attribute: false },
    pickFolder: { attribute: false },
    listSessions: { attribute: false },
    showSession: { attribute: false },
    pickImages: { attribute: false },
    imageMaxDimension: { type: Number, attribute: "image-max-dimension" },
    home: {},
    scratch: {},
    problem: {},
    starting: { type: Boolean },
    theme: { reflect: true },
    _fields: { state: true },
    _shown: { state: true },
    _open: { state: true },
    _typed: { state: true },
    _active: { state: true },
    _completions: { state: true },
    _picking: { state: true },
    _images: { state: true },
    _refused: { state: true },
    _dropping: { state: true },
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
  /** The host's dialog for images to attach; none uses the page's file input. A file the host could not read is `{ refused }` with why. */
  declare pickImages: (() => Promise<Array<Blob | { refused: string }>>) | null;
  /** The long side, in pixels, an attached image is scaled down to. */
  declare imageMaxDimension: number;
  /** The home folder, which a folder may be written from as `~`. */
  declare home: string | null;
  /** The scratch folder, where a session with no folder chosen starts. */
  declare scratch: string | null;
  /** Why the session the host was asked for did not start. */
  declare problem: unknown;
  /** The host is starting the session. */
  declare starting: boolean;
  declare theme: "light" | "dark" | undefined;
  declare _fields: StartFields;
  /** What is missing, once a start was asked for without it, or why the folder chooser did not open. */
  declare _shown: string | null;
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
  /** The images attached to the first prompt, in the order attached. */
  declare _images: AttachedImage[];
  /** Why each file offered and not attached was refused. */
  declare _refused: string[];
  /** Files are dragged over the screen. */
  declare _dropping: boolean;
  #agentPicked = false;
  #asked: string | null = null;
  #completing = 0;
  #settle: ReturnType<typeof setTimeout> | undefined;
  /** The images offered and not yet read, which the prompt waits for. */
  #attaching: Promise<void> | null = null;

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
    this.pickImages = null;
    this.imageMaxDimension = IMAGE_MAX_DIMENSION;
    this.home = null;
    this.scratch = null;
    this.problem = null;
    this.starting = false;
    this.theme = undefined;
    this._fields = { agent: null, cwd: "", prompt: "" };
    this._shown = null;
    this._open = false;
    this._typed = "";
    this._active = -1;
    this._completions = [];
    this._picking = null;
    this._images = [];
    this._refused = [];
    this._dropping = false;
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
        ...this._fields,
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
    this.#askForCompletions();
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
    this.renderRoot.querySelector<HTMLTextAreaElement>("#prompt")?.focus();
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
    this._shown = null;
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
    if (this._picking || !mod(e) || e.isComposing) return;
    const key = e.key.toLowerCase();
    if (e.key === "Enter") {
      e.preventDefault();
      this.submit();
    } else if (key === "r" && this.listSessions) {
      e.preventDefault();
      this.openPicker();
    } else if (key === "o" && this.pickFolder) {
      e.preventDefault();
      void this.#choose();
    }
  };

  /** Lists the sessions the chosen agent has in the chosen folder, to continue one. */
  openPicker(): void {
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

  #picked(picked: SessionPicked): void {
    const picking = this._picking;
    if (!picking) return;
    if (picked.action === "show") {
      if (picking.agent) this.showSession?.(picking.agent, picked.id);
      return;
    }
    // The fields behind the picker may have changed since it listed the sessions.
    const fields = { ...this._fields, agent: picking.agent, cwd: picking.cwd };
    this.#start({ id: picked.id, fork: picked.action === "fork" }, fields);
  }

  #start(session: { id: string; fork: boolean } | null, fields = this._fields): void {
    if (this.starting) return;
    const { choice, problem } = startChoice(
      this.agents,
      { ...fields, images: this._images },
      session,
    );
    this._shown = problem;
    if (!choice) return;
    this._picking = null;
    this.dispatchEvent(
      new CustomEvent<StartChoice>("start", { detail: choice, bubbles: true, composed: true }),
    );
  }

  /**
   * Starts a new session as the form is filled in, or says what is missing;
   * `/resume` written as the prompt lists the sessions instead.
   */
  submit(): void {
    if (this.listSessions && asksToResume(this._fields.prompt)) {
      this.#set({ prompt: "" });
      this.openPicker();
      return;
    }
    this.#takeTyped();
    this.#closeFolders();
    // An image still being read goes with the prompt: the start waits for it.
    if (this.#attaching) void this.#attaching.then(() => this.#start(null));
    else this.#start(null);
  }

  /**
   * Attaches `files` to the first prompt, each image scaled down to
   * `imageMaxDimension`, after those attached before; a file that is no image
   * an agent takes is listed as refused instead.
   */
  attach(files: Iterable<Blob | { refused: string }>): Promise<void> {
    const offered = [...files];
    const attaching = (this.#attaching ?? Promise.resolve()).then(() => this.#read(offered));
    this.#attaching = attaching;
    void attaching.then(() => {
      if (this.#attaching === attaching) this.#attaching = null;
    });
    return attaching;
  }

  async #read(files: Array<Blob | { refused: string }>): Promise<void> {
    for (const file of files) {
      if (!(file instanceof Blob)) {
        this._refused = [...this._refused, file.refused];
        continue;
      }
      const name = file instanceof File ? file.name : "image";
      const refusal = imageRefusal({ name, type: file.type, size: file.size });
      if (refusal) {
        this._refused = [...this._refused, refusal];
        continue;
      }
      try {
        const read = await readImage(file, this.imageMaxDimension);
        this._images = [...this._images, { id: crypto.randomUUID(), name, ...read }];
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        this._refused = [...this._refused, `${name}: ${why}`];
      }
    }
  }

  #removeImage(id: string): void {
    this._images = this._images.filter((image) => image.id !== id);
  }

  async #pickImages(): Promise<void> {
    if (!this.pickImages) {
      this.renderRoot.querySelector<HTMLInputElement>("input.pick")?.click();
      return;
    }
    try {
      await this.attach(await this.pickImages());
    } catch (refused) {
      this._refused = [...this._refused, chatError(refused).summary];
    }
  }

  #onPaste = (e: ClipboardEvent): void => {
    const files = filesOf(e.clipboardData);
    if (files.length === 0) return;
    e.preventDefault();
    void this.attach(files);
  };

  #onDrag = (e: DragEvent): void => {
    if (!dragsFiles(e.dataTransfer)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    this._dropping = true;
  };

  #onDrop = (e: DragEvent): void => {
    if (!dragsFiles(e.dataTransfer)) return;
    e.preventDefault();
    this._dropping = false;
    void this.attach(filesOf(e.dataTransfer));
  };

  #attached(): TemplateResult | typeof nothing {
    if (this._images.length === 0 && this._refused.length === 0) return nothing;
    return html`<div class="attached">
      ${this._images.map(
        (image) => html`<span class="image">
          <img alt="" src="data:${image.mimeType};base64,${image.data}" />
          <span class="name">${image.name}</span>
          <button
            type="button"
            class="remove"
            aria-label="Remove ${image.name}"
            title="Remove ${image.name}"
            @click=${() => this.#removeImage(image.id)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </span>`,
      )}
      ${this._refused.map((why) => html`<p class="refused" role="alert">${why}</p>`)}
    </div>`;
  }

  async #choose(): Promise<void> {
    let folder: string | null | undefined;
    try {
      folder = await this.pickFolder?.(this._fields.cwd || this.scratch || "");
    } catch (refused) {
      this._shown = chatError(refused).summary;
      return;
    }
    if (folder) {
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
            ${
              option.kind === "scratch"
                ? html`<svg class="star" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z" />
                  </svg>`
                : nothing
            }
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

  #card(where: { name: string; path: string; scratch: boolean }): TemplateResult {
    if (this.agents.length === 0) {
      return html`<p class="no-agent">No agent to start: set one up in Settings, under Agents.</p>`;
    }
    const options = this._open ? this.#options : [];
    const active = options[this._active];
    return html`<div class="card">
      <label for="agent">Agent</label>
      <select
        id="agent"
        .value=${this._fields.agent ?? ""}
        @change=${(e: Event) => {
          this.#agentPicked = true;
          this.#set({ agent: (e.target as HTMLSelectElement).value });
        }}
      >
        ${this.agents.map(
          (a) =>
            html`<option value=${a.id} ?selected=${a.id === this._fields.agent}>${a.label}</option>`,
        )}
      </select>
      <label for="folder">Starts in</label>
      <div class="where">
        <div class="combo">
          ${
            !this._open && where.scratch
              ? html`<svg class="star" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 3l2.5 5.5L20 9l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-.5z" />
                </svg>`
              : nothing
          }
          <input
            id="folder"
            role="combobox"
            spellcheck="false"
            autocomplete="off"
            aria-autocomplete="list"
            aria-expanded=${this._open ? "true" : "false"}
            aria-controls="folders"
            aria-activedescendant=${active ? `folder-${this._active}` : nothing}
            placeholder="Scratch, a folder used lately, or a path"
            .value=${this._open ? this._typed : where.scratch ? where.name : where.path}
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
            ? html`<button type="button" class="choose" @click=${() => void this.#choose()}>
                Choose…
              </button>`
            : nothing
        }
      </div>
    </div>`;
  }

  protected override render(): TemplateResult {
    const where = folderHeading(this._fields.cwd, this.home, this.scratch);
    const problem = this._shown ?? this.problem;
    const error = problem ? startError(problem) : null;
    const agent = this.#agentLabel(this._fields.agent);
    return html`<div
      class="screen ${this._dropping ? "dropping" : ""}"
      @dragenter=${this.#onDrag}
      @dragover=${this.#onDrag}
      @dragleave=${(e: DragEvent) => {
        if (!e.relatedTarget) this._dropping = false;
      }}
      @drop=${this.#onDrop}
    >
      <div class="center">
        <svg class="mark" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 9h8M8 13h4" />
          <path d="M12 20l-3-3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v4" />
          <path d="M16 19h6M19 16v6" />
        </svg>
        <h1>New session</h1>
        <p class="path">${where.path}</p>
        ${this.#card(where)}
        ${error ? html`<p class="problem" role="alert">${error.summary}</p>` : nothing}
        ${error ? this.#errorDetails(error) : nothing}
        <dl class="keys">
          <dt>Send the prompt written below</dt>
          <dd><kbd>Mod</kbd><kbd>↵</kbd></dd>
          ${
            this.pickFolder
              ? html`<dt>Choose a folder</dt>
                  <dd><kbd>Mod</kbd><kbd>O</kbd></dd>`
              : nothing
          }
          ${
            this.listSessions
              ? html`<dt>
                    <button type="button" class="link" @click=${() => this.openPicker()}>
                      Resume a session here…
                    </button>
                  </dt>
                  <dd><kbd>Mod</kbd><kbd>R</kbd></dd>`
              : nothing
          }
        </dl>
      </div>
      <form
        class="composer"
        @submit=${(e: Event) => {
          e.preventDefault();
          this.submit();
        }}
      >
        ${this.#attached()}
        <label for="prompt" class="hidden">First prompt</label>
        <textarea
          id="prompt"
          rows="3"
          spellcheck="false"
          placeholder="Write the first prompt"
          .value=${this._fields.prompt}
          ?disabled=${this.starting}
          @input=${(e: Event) => this.#set({ prompt: (e.target as HTMLTextAreaElement).value })}
          @paste=${this.#onPaste}
        ></textarea>
        <div class="foot">
          <span class="target">→ new session${agent ? ` · ${agent}` : ""} · ${where.name}</span>
          <span class="spacer"></span>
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
          />
          <button
            type="button"
            class="attach"
            aria-label="Attach images"
            title="Attach images"
            ?disabled=${this.starting}
            @click=${() => void this.#pickImages()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M21 12.5l-8.5 8.5a5 5 0 0 1-7-7L14 5.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15.5 8.5" />
            </svg>
          </button>
          <span><kbd>Mod</kbd><kbd>↵</kbd> ${this.starting ? "starting…" : "send"}</span>
          <button type="submit" class="send" aria-label="Start the session" ?disabled=${this.starting}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </button>
        </div>
      </form>
      ${
        this._picking
          ? html`<adroit-session-picker
              .agent=${agent}
              .folder=${where.path || where.name}
              .named=${this._picking.named}
              .theme=${this.theme}
              ?can-show=${Boolean(this.showSession)}
              .listSessions=${this._picking.list}
              @pick=${(e: CustomEvent<SessionPicked>) => this.#picked(e.detail)}
              @close=${() => this.#closePicker()}
            ></adroit-session-picker>`
          : nothing
      }
    </div>`;
  }

  static override styles = [
    chatTokens,
    css`
      :host {
        display: block;
        height: 100%;
        background: var(--ground);
        color: var(--text);
        font: calc(13 * var(--px)) / 1.5 var(--sans);
      }
      .screen {
        position: relative;
        display: flex;
        flex-direction: column;
        height: 100%;
      }
      .center {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: safe center;
        gap: calc(10 * var(--px));
        padding: calc(24 * var(--px)) calc(32 * var(--px));
        text-align: center;
      }
      .mark {
        width: calc(28 * var(--px));
        height: calc(28 * var(--px));
        margin-bottom: calc(2 * var(--px));
        fill: none;
        stroke: var(--text-3);
        stroke-width: 1.6;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      h1 {
        margin: 0;
        font-size: calc(15 * var(--px));
        font-weight: 500;
      }
      .path {
        min-height: 1.4em;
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
        width: 100%;
        max-width: calc(440 * var(--px));
        margin-top: calc(8 * var(--px));
        padding: calc(14 * var(--px)) calc(16 * var(--px));
        border: 1px solid var(--line);
        border-radius: calc(10 * var(--px));
        background: var(--panel);
        text-align: left;
        box-sizing: border-box;
      }
      .card > label {
        color: var(--text-2);
        font-size: calc(12 * var(--px));
      }
      select,
      input,
      .choose {
        box-sizing: border-box;
        height: calc(28 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(6 * var(--px));
        background: var(--raised);
        color: var(--text);
        font: inherit;
        outline: none;
      }
      select {
        padding: 0 calc(8 * var(--px));
      }
      select:focus,
      input:focus {
        border-color: var(--run);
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
      .combo > .star {
        position: absolute;
        top: 50%;
        left: calc(8 * var(--px));
        transform: translateY(-50%);
      }
      .combo:has(> .star) input {
        padding-left: calc(26 * var(--px));
      }
      input {
        width: 100%;
        padding: 0 calc(8 * var(--px));
      }
      input::placeholder,
      textarea::placeholder {
        color: var(--text-3);
      }
      .star {
        flex: none;
        width: calc(13 * var(--px));
        height: calc(13 * var(--px));
        fill: none;
        stroke: var(--wait);
        stroke-width: 2;
        stroke-linejoin: round;
      }
      .choose,
      .link {
        cursor: pointer;
      }
      .choose {
        flex: none;
        padding: 0 calc(12 * var(--px));
        border: 0;
        background: var(--select);
      }
      .folders {
        position: absolute;
        z-index: 2;
        top: calc(100% + calc(4 * var(--px)));
        left: 0;
        right: 0;
        max-height: calc(260 * var(--px));
        overflow-y: auto;
        margin: 0;
        padding: calc(6 * var(--px));
        list-style: none;
        border: 1px solid var(--line-strong);
        border-radius: calc(8 * var(--px));
        background: var(--panel);
        box-shadow: 0 calc(10 * var(--px)) calc(30 * var(--px)) var(--shadow);
        font-size: calc(12.5 * var(--px));
      }
      .group {
        padding: calc(6 * var(--px)) calc(8 * var(--px)) calc(2 * var(--px));
        color: var(--text-2);
        font-size: calc(11 * var(--px));
      }
      .folder {
        display: flex;
        align-items: center;
        gap: calc(8 * var(--px));
        padding: calc(5 * var(--px)) calc(8 * var(--px));
        border-radius: calc(5 * var(--px));
        cursor: pointer;
        white-space: nowrap;
      }
      .folder:hover,
      .folder.active {
        background: var(--select);
      }
      .folder .name {
        flex: none;
        max-width: 55%;
        overflow: hidden;
        text-overflow: ellipsis;
        font-weight: 600;
      }
      .folder.scratch .name {
        font-weight: 400;
      }
      .folder.completion .name {
        font-family: var(--mono);
        font-weight: 400;
      }
      .folder .parent {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        color: var(--text-2);
      }
      .folder .by {
        flex: none;
        color: var(--text-3);
        font-size: calc(11 * var(--px));
      }
      .none {
        padding: calc(8 * var(--px));
        color: var(--text-2);
      }
      .no-agent {
        margin: calc(8 * var(--px)) 0 0;
        padding: calc(10 * var(--px)) calc(12 * var(--px));
        border: 1px dashed var(--line-strong);
        border-radius: calc(8 * var(--px));
        color: var(--text-2);
      }
      .problem {
        max-width: calc(440 * var(--px));
        margin: 0;
        color: var(--fail);
      }
      .error-details {
        max-width: calc(440 * var(--px));
        color: var(--fail);
        text-align: left;
      }
      .error-details pre {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        user-select: text;
      }
      .keys {
        display: grid;
        grid-template-columns: auto auto;
        gap: calc(6 * var(--px)) calc(14 * var(--px));
        align-items: center;
        margin: calc(6 * var(--px)) 0 0;
        color: var(--text-2);
        font-size: calc(12 * var(--px));
        text-align: left;
      }
      .keys dt,
      .keys dd {
        margin: 0;
      }
      .keys dd {
        justify-self: end;
      }
      .link {
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        text-decoration: underline dotted;
      }
      .link:hover {
        color: var(--text);
      }
      kbd {
        margin-left: calc(2 * var(--px));
        padding: 0 calc(4 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(4 * var(--px));
        background: var(--raised);
        font: calc(11 * var(--px)) var(--mono);
      }
      .composer {
        flex: none;
        margin: 0 calc(14 * var(--px)) calc(14 * var(--px));
        border: 1px solid var(--line-strong);
        border-radius: calc(10 * var(--px));
        background: var(--raised);
        box-shadow: 0 calc(-6 * var(--px)) calc(30 * var(--px)) var(--shadow);
      }
      .composer:focus-within {
        border-color: var(--focus-border);
      }
      textarea {
        display: block;
        box-sizing: border-box;
        width: 100%;
        padding: calc(12 * var(--px)) calc(14 * var(--px)) calc(4 * var(--px));
        border: 0;
        outline: none;
        resize: none;
        background: transparent;
        color: var(--text);
        font: calc(13 * var(--px)) / calc(17 * var(--px)) var(--mono);
      }
      .foot {
        display: flex;
        align-items: center;
        gap: calc(6 * var(--px));
        padding: calc(2 * var(--px)) calc(12 * var(--px)) calc(8 * var(--px));
        color: var(--text-2);
        font-size: calc(11.5 * var(--px));
      }
      .target {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .spacer {
        flex: 1;
      }
      .send {
        display: grid;
        place-items: center;
        width: calc(26 * var(--px));
        height: calc(26 * var(--px));
        margin-left: calc(4 * var(--px));
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: var(--run);
        color: var(--ground);
        cursor: pointer;
      }
      .send svg {
        width: calc(14 * var(--px));
        height: calc(14 * var(--px));
        fill: none;
        stroke: currentColor;
        stroke-width: 2.4;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      .send:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .attach,
      .remove {
        display: grid;
        place-items: center;
        padding: 0;
        border: 0;
        background: none;
        color: var(--text-2);
        cursor: pointer;
      }
      .attach {
        width: calc(24 * var(--px));
        height: calc(24 * var(--px));
        border-radius: calc(6 * var(--px));
      }
      .attach:hover {
        color: var(--text);
      }
      .attach svg,
      .remove svg {
        width: calc(15 * var(--px));
        height: calc(15 * var(--px));
        fill: none;
        stroke: currentColor;
        stroke-width: 1.8;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      .remove svg {
        width: calc(11 * var(--px));
        height: calc(11 * var(--px));
      }
      .attached {
        display: flex;
        flex-wrap: wrap;
        gap: calc(6 * var(--px));
        padding: calc(10 * var(--px)) calc(12 * var(--px)) 0;
      }
      .image {
        display: flex;
        align-items: center;
        gap: calc(6 * var(--px));
        max-width: calc(220 * var(--px));
        padding: calc(3 * var(--px)) calc(4 * var(--px)) calc(3 * var(--px)) calc(3 * var(--px));
        border: 1px solid var(--line);
        border-radius: calc(6 * var(--px));
        font-size: calc(11.5 * var(--px));
      }
      .image img {
        flex: none;
        width: calc(28 * var(--px));
        height: calc(28 * var(--px));
        border-radius: calc(4 * var(--px));
        object-fit: cover;
      }
      .image .name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .refused {
        flex-basis: 100%;
        margin: 0;
        color: var(--fail);
        font-size: calc(11.5 * var(--px));
      }
      .screen.dropping .composer {
        border-color: var(--run);
        border-style: dashed;
      }
      button:focus-visible,
      select:focus-visible {
        outline: 2px solid var(--run);
        outline-offset: 1px;
      }
      .hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
      }
    `,
  ];
}

if (!customElements.get("adroit-session-start")) {
  customElements.define("adroit-session-start", AdroitSessionStart);
}

declare global {
  interface HTMLElementTagNameMap {
    "adroit-session-start": AdroitSessionStart;
  }
}
