import { css, html, nothing, type TemplateResult } from "lit";
import { type Problem, problemsAt, type Settings } from "./model.ts";
import {
  type AgentDraft,
  type AgentsLoaded,
  addedAgent,
  agentLabel,
  agentList,
  agentSubtitle,
  type DraftProblem,
  draftOf,
  draftProblems,
  type FolderCommand,
  type FolderSources,
  type FoundProgram,
  foldersOf,
  followed,
  isAgent,
  joinCommand,
  type KindValue,
  kindChoices,
  kindOf,
  movedTo,
  newDraft,
  placeOf,
  removedAgent,
  type Runs,
  runsOf,
  type SignInState,
  type StartChange,
  savedAgent,
  settingsWith,
  signInOf,
  splitCommand,
  startFileOf,
  startProblemsOf,
  takenIds,
  withDefaultAgent,
  withFolders,
} from "./start.ts";

/** What the sections need of the element that shows them. */
export interface StartHost {
  requestUpdate(): void;
  readonly updateComplete: Promise<boolean>;
  readonly renderRoot: HTMLElement | DocumentFragment;
  agents: AgentsLoaded | null;
  updateAgents: ((agents: unknown[]) => Promise<AgentsLoaded>) | null;
  /** The settings as the file holds them, and what does not hold in them. */
  readonly settings: Settings;
  readonly problems: Problem[];
  /** The settings file could be read; one that could not is never written over. */
  readonly readable: boolean;
  /** Has the host save `settings`, the whole settings. */
  changeSettings(settings: Settings): void;
  /** Has the host start a session with the agent `agent` (its id), from its start form. */
  startSession(agent: string): void;
  /** The system's folder chooser, from the folder written; refused with why when it could not open. */
  pickFolder: ((from: string) => Promise<string | null>) | null;
  /** Where the program each of `agents` runs is found; without it the page says nothing of it. */
  findPrograms: ((agents: Runs[]) => Promise<FoundProgram[]>) | null;
  /** Whether `agent` is signed in, in its own account; without it the page says nothing of it. */
  signInState: ((agent: Record<string, unknown>) => Promise<SignInState | null>) | null;
  /** Runs the sign-in of the agent `id`, added in agents.toml, in its own account; refused with why. Without it there is no Sign in…. */
  signIn: ((id: string) => Promise<void>) | null;
}

/** The agent open in the editor. */
interface Open {
  /** Its place in the list; none for a draft, which is not in the file yet. */
  at: number | null;
  draft: AgentDraft;
  /** A draft is added as the default agent. */
  asDefault: boolean;
  /** Its account is one of its own, a folder of its own, rather than the kind's default. */
  own: boolean;
  /** What keeps it from being saved, as it is shown. */
  shown: DraftProblem[];
  /** A draft was asked to be added, from when its problems are shown. */
  tried: boolean;
}

/** The folder lists the Folders section edits, each a list of strings. */
type ListKey = "pinned" | "patterns";

/** How long typing pauses before an agent already added is saved. */
const SAVE_AFTER_MS = 400;

/**
 * The Agents and Folders sections: the agents of `agents.toml`, shared with
 * Adroit, edited through the host, and the folder sources and the default
 * agent of the settings, edited as the other settings are.
 */
export class StartSections {
  #host: StartHost;
  /** The Add menu, of the kinds an agent can be added of, is open. */
  choosingKind = false;
  /** The Add menu opens from the right edge of its button. */
  kindsAtEnd = false;
  /** The place in the list of the agent selected; none while a draft is open, or none is listed. */
  selected: number | null = 0;
  open: Open | null = null;
  /** The agent selected before a draft was opened, to go back to once it is discarded. */
  #back: number | null = null;
  /** The pending save of the agent open, while typing pauses. */
  #timer: ReturnType<typeof setTimeout> | null = null;
  /** The row dragged, and the row it is over. */
  #dragging: number | null = null;
  #dropAt: number | null = null;
  /** What is typed in the fields that add to a list, by the list. */
  #adding: Record<string, string> = {};
  saving = false;
  /** Where the host found the program of what runs, by it as JSON; undefined while it is asked. */
  #found = new Map<string, FoundProgram | undefined>();
  /** The sign-in each account read, by what it signs in with as JSON; undefined while it is read. */
  #signIns = new Map<string, SignInState | null | undefined>();
  /** The account whose sign-in is read once typing pauses. */
  #reading: { key: string; timer: ReturnType<typeof setTimeout> } | null = null;
  /** The sign-in last run, of the account it was run in. */
  #signingIn: { key: string; state: "running" | "started" | "failed"; why?: string } | null = null;
  /** Why the folder chooser last asked from the field `at` did not open. */
  #unopened: { at: string; why: string } | null = null;

  constructor(host: StartHost) {
    this.#host = host;
  }

  /** Closes the Add menu at a press outside it and its button. */
  #outside = (e: PointerEvent): void => {
    const inside = e
      .composedPath()
      .some((t) => t instanceof Element && t.classList.contains("add-menu"));
    if (inside && this.choosingKind) return;
    document.removeEventListener("pointerdown", this.#outside, true);
    if (!this.choosingKind) return;
    this.choosingKind = false;
    this.#update();
  };

  #update(): void {
    this.#host.requestUpdate();
  }

  get #file(): Record<string, unknown> {
    return startFileOf(this.#host.agents, this.#host.settings);
  }

  get #problems(): Problem[] {
    return startProblemsOf(this.#host.agents, this.#host.problems);
  }

  get #writable(): boolean {
    return Boolean(this.#host.updateAgents && this.#host.agents?.readable);
  }

  get #foldersWritable(): boolean {
    return this.#host.readable;
  }

  /** Has the host apply `change`; true once it did. */
  async #save(change: StartChange): Promise<boolean> {
    const settings = settingsWith(this.#host.settings, change);
    if (settings) this.#host.changeSettings(settings);
    if (change.agents === undefined) return true;
    const update = this.#host.updateAgents;
    const agents = this.#host.agents;
    if (!update || !agents) return false;
    this.saving = true;
    this.#update();
    try {
      this.#host.agents = await update(change.agents ?? []);
      return true;
    } catch (refused) {
      const problems = Array.isArray(refused)
        ? (refused as Problem[])
        : [{ path: "", message: String(refused) }];
      this.#host.agents = { ...agents, problems };
      return false;
    } finally {
      this.saving = false;
      this.#update();
    }
  }

  /** The problems that no row or field of `keys` shows, under the file each is in. */
  #banner(
    keys: string[],
    shownElsewhere: (p: Problem) => boolean,
  ): TemplateResult | typeof nothing {
    const agents = this.#host.agents;
    const unreadable =
      keys.includes("agents") && agents && !agents.readable
        ? html`<div class="banner" role="alert">
            <strong>agents.toml is not TOML, so nothing here applies and it is not written over.</strong>
          </div>`
        : nothing;
    const shown = (p: Problem) =>
      (p.path === "" || keys.some((k) => problemsAt([p], [k]).length > 0)) && !shownElsewhere(p);
    const ofAgents = keys.includes("agents") ? (agents?.problems ?? []).filter(shown) : [];
    const ofSettings = startProblemsOf(null, this.#host.problems).filter(shown);
    const banner = (file: string, problems: Problem[]) =>
      problems.length > 0
        ? html`<div class="banner" role="alert">
            <strong>${file} has problems; what they are in does not apply.</strong>
            <ul>
              ${problems.map((p) => html`<li><code>${p.path || "(the file)"}</code> ${p.message}</li>`)}
            </ul>
          </div>`
        : nothing;
    if (unreadable !== nothing) return html`${unreadable}${banner("settings.toml", ofSettings)}`;
    return html`${banner("agents.toml", ofAgents)}${banner("settings.toml", ofSettings)}`;
  }

  /** Asks the host where the programs of `list` are, those not asked before. */
  #find(list: Runs[]): void {
    const find = this.#host.findPrograms;
    const asked = list.filter((runs) => !this.#found.has(JSON.stringify(runs)));
    if (!find || asked.length === 0) return;
    for (const runs of asked) this.#found.set(JSON.stringify(runs), undefined);
    find(asked).then(
      (found) => {
        asked.forEach((runs, n) => {
          this.#found.set(JSON.stringify(runs), found[n] ?? { program: null, path: null });
        });
        this.#update();
      },
      // Not said is how a page without the host's answer shows it.
      () => {},
    );
  }

  /** Where the host found the program `runs` runs, asking it once. */
  #foundFor(runs: Runs): FoundProgram | undefined {
    this.#find([runs]);
    return this.#found.get(JSON.stringify(runs));
  }

  /** Found or Missing, for a program the host looked for. */
  #foundTag(found: FoundProgram | undefined): TemplateResult | typeof nothing {
    if (!found?.program) return nothing;
    return found.path
      ? html`<span class="found">Found</span>`
      : html`<span class="found missing">Missing</span>`;
  }

  /** Whether `account` is signed in, read once typing pauses; undefined until it is. */
  #signInState(account: Record<string, unknown>): SignInState | null | undefined {
    const key = JSON.stringify(account);
    if (this.#signIns.has(key)) return this.#signIns.get(key);
    if (this.#reading?.key !== key) {
      if (this.#reading) clearTimeout(this.#reading.timer);
      this.#reading = { key, timer: setTimeout(() => this.#read(key, account), SAVE_AFTER_MS) };
    }
    return undefined;
  }

  /** Asks the host whether `account` is signed in. */
  #read(key: string, account: Record<string, unknown>): void {
    const read = this.#host.signInState;
    if (!read) return;
    this.#signIns.set(key, undefined);
    this.#update();
    const done = (state: SignInState | null) => {
      this.#signIns.set(key, state);
      this.#update();
    };
    read(account).then(done, () => done("unknown"));
  }

  /**
   * Runs the sign-in of the agent at `at`, its account `key`, in a terminal
   * of the host's, as it is saved: the host reads it from agents.toml by its id.
   */
  async #signIn(key: string, at: number): Promise<void> {
    const signIn = this.#host.signIn;
    if (!signIn) return;
    this.#signingIn = { key, state: "running" };
    this.#update();
    try {
      await this.#flush();
      const agent = agentList(this.#file)[at];
      if (!isAgent(agent) || typeof agent.id !== "string")
        throw "This agent has no id to sign in by";
      await signIn(agent.id);
      this.#signingIn = { key, state: "started" };
    } catch (refused) {
      this.#signingIn = { key, state: "failed", why: String(refused) };
    }
    this.#update();
  }

  /** The folder the host's chooser gives, asked from the field `at`; none when it could not open, which `at` then says. */
  async #choose(at: string, from: string): Promise<string | null> {
    this.#unopened = null;
    try {
      return (await this.#host.pickFolder?.(from)) ?? null;
    } catch (refused) {
      this.#unopened = { at, why: String(refused) };
      return null;
    } finally {
      this.#update();
    }
  }

  #unopenedAt(at: string): TemplateResult | typeof nothing {
    return this.#unopened?.at === at ? html`<p class="problem">${this.#unopened.why}</p>` : nothing;
  }

  /** `selector` in the page once it is drawn, focused. */
  /**
   * Opens the Add menu from the button's left edge, or from its right edge
   * when that would run past the area that scrolls, which clips it.
   */
  async #placeKinds(): Promise<void> {
    await this.#host.updateComplete;
    const root = this.#host.renderRoot;
    const menu = root.querySelector<HTMLElement>(".kinds");
    const area = root.querySelector<HTMLElement>("main");
    if (!menu || !area) return;
    const end = area.getBoundingClientRect().left + area.clientWidth;
    if (menu.getBoundingClientRect().right <= end) return;
    this.kindsAtEnd = true;
    this.#update();
  }

  async #focus(selector: string): Promise<void> {
    await this.#host.updateComplete;
    this.#host.renderRoot.querySelector<HTMLElement>(selector)?.focus();
  }

  /** The agent at `at` as the editor opens it. */
  #opened(at: number): Open | null {
    const agent = agentList(this.#file)[at];
    if (!isAgent(agent) || !kindOf(agent.kind)) return null;
    const draft = draftOf(agent);
    const own = Object.entries(draft.values).some(
      ([key, value]) =>
        value.trim() !== "" &&
        kindOf(draft.kind)?.values.some((v) => v.key === key && placeOf(v) === "account"),
    );
    return { at, draft, asDefault: false, own, shown: [], tried: false };
  }

  /** The agent open, the one selected unless a draft is. */
  #current(list: unknown[]): Open | null {
    if (this.open?.at === null) return this.open;
    if (this.selected === null || this.selected >= list.length) {
      this.selected = list.length > 0 ? Math.min(this.selected ?? 0, list.length - 1) : null;
    }
    if (this.selected === null) {
      this.open = null;
    } else if (this.open?.at !== this.selected) {
      this.open = this.#opened(this.selected);
    }
    return this.open;
  }

  /** Saves the agent open now, rather than once typing pauses. */
  async #flush(): Promise<void> {
    if (this.#timer === null) return;
    clearTimeout(this.#timer);
    this.#timer = null;
    const open = this.open;
    if (!open || open.at === null || open.shown.length > 0) return;
    await this.#save(savedAgent(this.#file, open.at, open.draft));
  }

  #cancelSave(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  /**
   * Changes the agent open: a draft only in the editor, an agent added
   * saved once typing pauses, unless something keeps it from being saved.
   */
  #edit(open: Open, next: Partial<AgentDraft>, own: boolean = open.own): void {
    const draft = { ...open.draft, ...next };
    const problems = draftProblems(draft, takenIds(this.#file, open.at));
    const shown = open.at !== null || open.tried ? problems : [];
    this.open = { ...open, draft, own, shown };
    this.#update();
    this.#cancelSave();
    if (open.at !== null && problems.length === 0) {
      this.#timer = setTimeout(() => void this.#flush(), SAVE_AFTER_MS);
    }
  }

  async #select(at: number): Promise<void> {
    await this.#flush();
    this.choosingKind = false;
    this.selected = at;
    if (this.open?.at !== at) this.open = this.#opened(at);
    this.#update();
  }

  #addDraft(kind: string): void {
    void this.#flush();
    this.#back = this.open?.at === null ? this.#back : this.selected;
    this.choosingKind = false;
    this.selected = null;
    this.open = {
      at: null,
      draft: newDraft(kind, takenIds(this.#file, null)),
      asDefault: false,
      own: false,
      shown: [],
      tried: false,
    };
    this.#update();
    void this.#focus("#agent-name");
  }

  #discard(): void {
    this.open = null;
    this.selected = this.#back ?? 0;
    this.#update();
  }

  async #add(open: Open): Promise<void> {
    const problems = draftProblems(open.draft, takenIds(this.#file, null));
    if (problems.length > 0) {
      this.open = { ...open, shown: problems, tried: true };
      this.#update();
      return;
    }
    const at = agentList(this.#file).length;
    if (await this.#save(addedAgent(this.#file, open.draft, open.asDefault))) {
      this.selected = at;
      this.open = this.#opened(at);
      this.#update();
    }
  }

  async #move(from: number, to: number): Promise<void> {
    const list = agentList(this.#file);
    if (from === to || to < 0 || to >= list.length) return;
    await this.#flush();
    const selected = this.selected;
    if (await this.#save({ agents: movedTo(agentList(this.#file), from, to) })) {
      if (selected !== null) this.selected = followed(selected, from, to);
      if (this.open && this.open.at !== null) {
        this.open = { ...this.open, at: followed(this.open.at, from, to) };
      }
      this.#update();
    }
  }

  async #remove(at: number): Promise<void> {
    this.#cancelSave();
    if (await this.#save(removedAgent(this.#file, at))) {
      const left = agentList(this.#file).length;
      this.selected = left > 0 ? Math.min(at, left - 1) : null;
      this.open = null;
      this.#update();
    }
  }

  agents(): TemplateResult {
    const list = agentList(this.#file);
    const open = this.#current(list);
    const shownElsewhere = (p: Problem) => /^\/agents\/\d+(\/|$)/.test(p.path);
    return html`${this.#banner(["agents", "defaultAgent"], shownElsewhere)}
      <div class="agents">
        ${this.#agentList(list, open)}
        <section class="agent-pane" aria-label=${open ? this.#title(open) : "Agent"}>
          ${this.#pane(list, open)}
        </section>
      </div>`;
  }

  #title(open: Open): string {
    return open.draft.name.trim() || kindOf(open.draft.kind)?.label || open.draft.kind;
  }

  #agentList(list: unknown[], open: Open | null): TemplateResult {
    const writable = this.#writable;
    const draft = open?.at === null ? open : null;
    const defaultAgent = this.#file.defaultAgent;
    const keys = (at: number) => (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown") || !writable) return;
      e.preventDefault();
      const to = at + (e.key === "ArrowUp" ? -1 : 1);
      void this.#select(at)
        .then(() => this.#move(at, to))
        .then(() => this.#focus(`.agent[data-at="${this.selected}"] .pick`));
    };
    const row = (agent: unknown, at: number) => {
      const problems = problemsAt(this.#problems, ["agents", String(at)]);
      const label = isAgent(agent) ? agentLabel(agent) : "Not an agent";
      const selected = !draft && at === this.selected;
      return html`<li
        class="agent ${selected ? "selected" : ""} ${problems.length > 0 ? "invalid" : ""} ${
          this.#dropAt === at && this.#dragging !== at ? "drop" : ""
        }"
        data-at=${at}
        draggable=${writable ? "true" : "false"}
        @dragstart=${(e: DragEvent) => {
          this.#dragging = at;
          e.dataTransfer?.setData("text/plain", String(at));
          if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
        }}
        @dragover=${(e: DragEvent) => {
          if (this.#dragging === null) return;
          e.preventDefault();
          if (this.#dropAt !== at) {
            this.#dropAt = at;
            this.#update();
          }
        }}
        @drop=${(e: DragEvent) => {
          e.preventDefault();
          const from = this.#dragging;
          this.#dragging = null;
          this.#dropAt = null;
          if (from !== null) void this.#move(from, at);
          this.#update();
        }}
        @dragend=${() => {
          this.#dragging = null;
          this.#dropAt = null;
          this.#update();
        }}
      >
        <button
          class="pick"
          aria-current=${selected ? "true" : "false"}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          @click=${() => void this.#select(at)}
          @keydown=${keys(at)}
        >
          <span class="name">${label}</span>
          <span class="sub">${isAgent(agent) ? agentSubtitle(agent, defaultAgent) : "Fix it in agents.toml"}</span>
          ${problems.map((p) => html`<span class="problem">${p.message}</span>`)}
        </button>
        ${
          selected && list.length > 1
            ? html`<span class="tools">
                <button
                  class="icon"
                  title="Move up"
                  aria-label="Move ${label} up"
                  ?disabled=${!writable || at === 0}
                  @click=${() => void this.#move(at, at - 1)}
                >
                  ↑
                </button>
                <button
                  class="icon"
                  title="Move down"
                  aria-label="Move ${label} down"
                  ?disabled=${!writable || at === list.length - 1}
                  @click=${() => void this.#move(at, at + 1)}
                >
                  ↓
                </button>
              </span>`
            : nothing
        }
      </li>`;
    };
    return html`<section class="agent-list" aria-labelledby="agents-title">
      <div class="list-head">
        <h1 id="agents-title">Agents</h1>
        <span class="add-menu">
          <button
            class="add"
            aria-label="Add an agent"
            aria-haspopup="true"
            aria-expanded=${this.choosingKind ? "true" : "false"}
            ?disabled=${!writable}
            @click=${() => {
              this.choosingKind = !this.choosingKind;
              this.kindsAtEnd = false;
              this.#update();
              if (this.choosingKind) {
                document.addEventListener("pointerdown", this.#outside, true);
                void this.#placeKinds();
                void this.#focus(".kinds button");
              }
            }}
          >
            + Add
          </button>
          ${this.choosingKind ? this.#kinds() : nothing}
        </span>
      </div>
      ${
        list.length > 0 || draft
          ? html`<ul class="agent-rows" aria-label="Agents">
              ${list.map(row)}
              ${
                draft
                  ? html`<li class="agent selected draft">
                      <button class="pick" aria-current="true">
                        <span class="name">${this.#title(draft)}</span>
                        <span class="sub">${kindOf(draft.draft.kind)?.label} · not added yet</span>
                      </button>
                    </li>`
                  : nothing
              }
            </ul>`
          : html`<p class="none">No agent yet.</p>`
      }
      ${
        list.length > 1
          ? html`<p class="hint">
              Drag to reorder, or Alt+↑ and Alt+↓: the start form offers them in this order.
            </p>`
          : nothing
      }
    </section>`;
  }

  #kinds(): TemplateResult {
    const close = () => {
      this.choosingKind = false;
      this.#update();
      void this.#focus(".add");
    };
    this.#find(kindChoices().map((k) => ({ kind: k.kind })));
    return html`<div
      class=${this.kindsAtEnd ? "kinds end" : "kinds"}
      role="group"
      aria-labelledby="kinds-title"
      @keydown=${(e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
      }}
    >
      <p class="kinds-title" id="kinds-title">What does it run?</p>
      ${kindChoices().map(
        (k) => html`<button class="kind-choice" @click=${() => this.#addDraft(k.kind)}>
          <span class="choice-head">
            <span class="name">${k.label}</span>
            ${this.#foundTag(this.#found.get(JSON.stringify({ kind: k.kind })))}
          </span>
          <span class="description">${k.description}</span>
        </button>`,
      )}
    </div>`;
  }

  #pane(list: unknown[], open: Open | null): TemplateResult {
    if (open) return this.#editor(open);
    const at = this.selected;
    if (at === null) {
      return html`<p class="empty">
        No agent is set up. The start form offers each agent found on the PATH that needs nothing
        set; Pi and other ACP agents are offered once set up here, with + Add.
      </p>`;
    }
    const agent = list[at];
    const problems = problemsAt(this.#problems, ["agents", String(at)]);
    return html`<div class="pane-head">
        <h2>${isAgent(agent) ? agentLabel(agent) : "Not an agent"}</h2>
        ${this.#removeButton(at, isAgent(agent) ? agentLabel(agent) : "Not an agent")}
      </div>
      ${problems.map((p) => html`<p class="problem">${p.message}</p>`)}
      <p class="empty">
        ${
          isAgent(agent)
            ? html`agents.toml names a kind this page does not know,
                <code>${String(agent.kind)}</code>; change it there by hand.`
            : "This entry of agents.toml is not an agent; change it there by hand, or remove it."
        }
      </p>`;
  }

  /** Start a session, with the agent at `at` as it is saved. */
  #startButton(at: number, label: string): TemplateResult {
    return html`<button
      type="button"
      aria-label="Start a session with ${label}"
      @click=${async () => {
        await this.#flush();
        const agent = agentList(this.#file)[at];
        if (isAgent(agent) && typeof agent.id === "string") this.#host.startSession(agent.id);
      }}
    >
      Start a session
    </button>`;
  }

  #removeButton(at: number, label: string): TemplateResult {
    return html`<button
      type="button"
      class="danger"
      aria-label="Remove ${label}"
      ?disabled=${!this.#writable}
      @click=${() => void this.#remove(at)}
    >
      Remove
    </button>`;
  }

  #editor(open: Open): TemplateResult {
    const { draft, at } = open;
    const kind = kindOf(draft.kind);
    const values = kind?.values ?? [];
    const writable = this.#writable;
    const saved = (key: string) =>
      at === null ? [] : problemsAt(this.#problems, ["agents", String(at), key]);
    const said = (field: string) => [
      ...open.shown.filter((p) => p.field === field).map((p) => p.message),
      ...saved(field).map((p) => p.message),
    ];
    const problemsOf = (field: string) =>
      said(field).map((message) => html`<p class="problem">${message}</p>`);
    const fields = new Set([
      "name",
      "id",
      "defaults",
      "program",
      "args",
      "env",
      ...values.map((v) => v.key),
    ]);
    const elsewhere =
      at === null
        ? []
        : problemsAt(this.#problems, ["agents", String(at)]).filter(
            (p) =>
              !/^\/agents\/\d+\/([^/]+)/.test(p.path) || !fields.has(p.path.split("/")[3] ?? ""),
          );
    const input = (
      id: string,
      value: string,
      placeholder: string,
      change: (value: string) => void,
      label?: string,
    ) => html`<input
      id=${id}
      type="text"
      spellcheck="false"
      autocomplete="off"
      aria-label=${label ?? nothing}
      aria-invalid=${said(id.replace(/^agent-/, "")).length > 0 ? "true" : "false"}
      placeholder=${placeholder}
      ?disabled=${!writable}
      .value=${value}
      @input=${(e: Event) => change((e.target as HTMLInputElement).value)}
    />`;
    const setValue = (key: string) => (typed: string) =>
      this.#edit(open, { values: { ...draft.values, [key]: typed } });
    const runs = values.filter((v) => placeOf(v) === "runs");
    const account = values.find((v) => placeOf(v) === "account");
    const commands = values.filter((v) => placeOf(v) === "advanced");
    const advancedKeys = ["id", "program", "args", "env", ...commands.map((v) => v.key)];
    const advancedOpen =
      advancedKeys.some((k) => said(k).length > 0) ||
      commands.some((v) => v.required && !(draft.values[v.key] ?? "").trim());
    const isDefault =
      at === null
        ? open.asDefault
        : (() => {
            const agent = agentList(this.#file)[at];
            return isAgent(agent) && agent.id === this.#file.defaultAgent;
          })();
    const submit = (e: Event) => {
      e.preventDefault();
      if (at === null) void this.#add(open);
      else void this.#flush();
    };
    return html`<form
      class="editor"
      aria-label=${this.#title(open)}
      @submit=${submit}
      @focusout=${() => void this.#flush()}
    >
      <div class="pane-head">
        <h2>${this.#title(open)}</h2>
        ${
          at === null
            ? html`<span class="badge">Not added yet</span>`
            : html`${this.#startButton(at, this.#title(open))}${this.#removeButton(at, this.#title(open))}`
        }
      </div>
      ${elsewhere.map((p) => html`<p class="problem">${p.message}</p>`)}
      <div class="grid">
        <label for="agent-name">Name</label>
        <div class="cell">
          ${input("agent-name", draft.name, kind?.label ?? "", (name) => this.#edit(open, { name }))}
          <p class="hint">From a terminal: <code>adroit-chat ${draft.id.trim() || "<id>"}</code></p>
          ${problemsOf("name")}
        </div>
        <span class="key">Runs</span>
        <div class="cell">${this.#runs(open)}</div>
        ${runs.map(
          (value) => html`<label for="agent-${value.key}">${value.label}</label>
            <div class="cell">
              ${input(`agent-${value.key}`, draft.values[value.key] ?? "", value.placeholder, setValue(value.key))}
              ${value.description ? html`<p class="hint">${value.description}</p>` : nothing}
              ${value.required ? nothing : html`<p class="hint">Optional.</p>`}
              ${problemsOf(value.key)}
            </div>`,
        )}
        ${account ? this.#account(open, account, input, problemsOf) : nothing}
        <span class="key" id="defaults-label">Starts with</span>
        <div class="cell">
          ${this.#pairs(
            open,
            "defaults",
            ["Option", "model"],
            ["Value of", "opus"],
            "Add a default",
            "defaults-label",
          )}
          <p class="hint">
            What a session starts with and can change once it runs, by the option the agent reports,
            such as <code>model</code>, <code>mode</code> or <code>effort</code>.
          </p>
          ${problemsOf("defaults")}
        </div>
        <span class="key">Default agent</span>
        <div class="cell">
          <label class="check">
            <input
              id="agent-default"
              type="checkbox"
              ?disabled=${!writable}
              .checked=${isDefault}
              @change=${(e: Event) => {
                const on = (e.target as HTMLInputElement).checked;
                if (at === null) {
                  this.open = { ...open, asDefault: on };
                  this.#update();
                  return;
                }
                const agent = agentList(this.#file)[at];
                if (isAgent(agent) && typeof agent.id === "string") {
                  void this.#save(withDefaultAgent(this.#file, agent.id, on));
                }
              }}
            />
            Start this one when no agent is named
          </label>
        </div>
      </div>
      <details class="advanced" ?open=${advancedOpen}>
        <summary>
          Advanced: ${commands.length > 0 ? `${commands.map((v) => v.label.toLowerCase()).join(", ")}, ` : ""}id,
          program, arguments, environment
        </summary>
        <div class="grid">
          ${commands.map(
            (value) => html`<label for="agent-${value.key}">${value.label}</label>
              <div class="cell">
                ${input(`agent-${value.key}`, draft.values[value.key] ?? "", value.placeholder, setValue(value.key))}
                ${value.description ? html`<p class="hint">${value.description}</p>` : nothing}
                ${problemsOf(value.key)}
              </div>`,
          )}
          <label for="agent-id">Id</label>
          <div class="cell">
            ${input("agent-id", draft.id, draft.kind, (id) => this.#edit(open, { id }))}
            <p class="hint">How the command line and the default agent name it.</p>
            ${problemsOf("id")}
          </div>
          <label for="agent-program">Program</label>
          <div class="cell">
            ${input("agent-program", draft.program, "The kind's own, on the PATH", (program) =>
              this.#edit(open, { program }),
            )}
            ${problemsOf("program")}
          </div>
          <label for="agent-args">Arguments</label>
          <div class="cell">
            ${input("agent-args", draft.args, "--verbose", (args) => this.#edit(open, { args }))}
            <p class="hint">Added to those it is started with, as a shell would split them.</p>
            ${problemsOf("args")}
          </div>
          <span class="key" id="env-label">Environment</span>
          <div class="cell">
            ${this.#pairs(open, "env", ["Name", "NAME"], ["Value of", "value"], "Add a variable", "env-label")}
            ${problemsOf("env")}
          </div>
        </div>
      </details>
      <div class="editor-foot">
        ${
          at === null
            ? html`<button type="button" @click=${() => this.#discard()}>Discard</button>
                <button type="submit" class="primary" ?disabled=${this.saving || !writable}>
                  Add agent
                </button>`
            : html`<p class="hint">
                ${this.saving ? "Saving…" : "Saved as you type to agents.toml, shared with Adroit."}
              </p>`
        }
      </div>
    </form>`;
  }

  /** What the agent runs, and whether its program is found. */
  #runs(open: Open): TemplateResult {
    const { draft } = open;
    const found = this.#foundFor(runsOf(draft));
    const said = (): TemplateResult | typeof nothing => {
      if (!found?.program) return nothing;
      if (found.path) return html`<p class="hint where">Found at <code>${found.path}</code>.</p>`;
      return draft.program.trim()
        ? html`<p class="hint where"><code>${found.program}</code> is not found; change its program under Advanced.</p>`
        : html`<p class="hint where"><code>${found.program}</code> is not on the PATH; set its program under Advanced.</p>`;
    };
    return html`<span class="runs">${kindOf(draft.kind)?.label ?? draft.kind}</span>
      ${this.#foundTag(found)} ${said()}`;
  }

  /** The account of an agent whose kind keeps its sign-in in a folder: the kind's default, or one of its own. */
  #account(
    open: Open,
    value: KindValue,
    input: (
      id: string,
      value: string,
      placeholder: string,
      change: (value: string) => void,
      label?: string,
    ) => TemplateResult,
    problemsOf: (field: string) => TemplateResult[],
  ): TemplateResult {
    const { draft } = open;
    const writable = this.#writable;
    const typed = draft.values[value.key] ?? "";
    const set = (folder: string, own: boolean) =>
      this.#edit(open, { values: { ...draft.values, [value.key]: folder } }, own);
    return html`<span class="key" id="account-label">Account</span>
      <div class="cell">
        <div class="segment" role="radiogroup" aria-labelledby="account-label">
          <label>
            <input
              type="radio"
              name="account"
              ?disabled=${!writable}
              .checked=${!open.own}
              @change=${() => set("", false)}
            />
            Same as default
          </label>
          <label>
            <input
              type="radio"
              name="account"
              ?disabled=${!writable}
              .checked=${open.own}
              @change=${() => {
                set(typed, true);
                void this.#focus(`#agent-${value.key}`);
              }}
            />
            One of its own
          </label>
        </div>
        ${
          open.own
            ? html`<div class="row-of">
                ${input(
                  `agent-${value.key}`,
                  typed,
                  value.placeholder,
                  (folder) => set(folder, true),
                  value.label,
                )}
                ${
                  this.#host.pickFolder
                    ? html`<button
                        type="button"
                        ?disabled=${!writable}
                        @click=${async () => {
                          const folder = await this.#choose(value.key, typed);
                          if (folder) set(folder, true);
                        }}
                      >
                        Choose…
                      </button>`
                    : nothing
                }
              </div>`
            : nothing
        }
        <p class="hint">
          ${
            open.own
              ? value.description
              : html`Uses the folder ${kindOf(draft.kind)?.label} uses by itself, <code>${value.placeholder}</code>.`
          }
        </p>
        ${this.#unopenedAt(value.key)}
        ${this.#signInRow(signInOf(draft), open.at)}
        ${problemsOf(value.key)}
      </div>`;
  }

  /**
   * Whether the account is signed in, and Sign in…, which signs in the agent
   * at `at` as it is saved; a draft, not saved, is only said to be.
   */
  #signInRow(account: Record<string, unknown>, at: number | null): TemplateResult | typeof nothing {
    if (!this.#host.signInState && !this.#host.signIn) return nothing;
    const key = JSON.stringify(account);
    const state = this.#host.signInState ? this.#signInState(account) : null;
    const run = this.#signingIn?.key === key ? this.#signingIn : null;
    const said = {
      signedIn: "Signed in",
      signedOut: "Not signed in",
      unknown: "Not known to be signed in",
    };
    const label = state === undefined ? "Checking…" : state ? said[state] : null;
    return html`<div class="sign-in">
        ${label ? html`<span class="state ${state ?? "checking"}">${label}</span>` : nothing}
        ${
          this.#host.signIn && at !== null
            ? html`<button
                type="button"
                ?disabled=${run?.state === "running"}
                @click=${() => void this.#signIn(key, at)}
              >
                Sign in…
              </button>`
            : nothing
        }
        ${
          run?.state === "started" && this.#host.signInState
            ? html`<button type="button" @click=${() => this.#read(key, account)}>Check again</button>`
            : nothing
        }
      </div>
      ${
        run?.state === "started"
          ? html`<p class="hint">Finish signing in in the terminal, then check again.</p>`
          : nothing
      }
      ${
        this.#host.signIn && at === null
          ? html`<p class="hint">Add the agent to sign it in.</p>`
          : nothing
      }
      ${run?.state === "failed" ? html`<p class="problem">${run.why}</p>` : nothing}`;
  }

  /** A list of names and their values, such as the defaults or the environment. */
  #pairs(
    open: Open,
    key: "defaults" | "env",
    [nameLabel, namePlaceholder]: [string, string],
    [valueLabel, valuePlaceholder]: [string, string],
    addLabel: string,
    labelledBy: string,
  ): TemplateResult {
    const pairs = open.draft[key];
    const writable = this.#writable;
    const set = (next: Array<[string, string]>) => this.#edit(open, { [key]: next });
    const at = (n: number, side: 0 | 1) => (e: Event) =>
      set(
        pairs.map((pair, i): [string, string] => {
          if (i !== n) return pair;
          const typed = (e.target as HTMLInputElement).value;
          return side === 0 ? [typed, pair[1]] : [pair[0], typed];
        }),
      );
    return html`<div class="pairs" role="group" aria-labelledby=${labelledBy}>
      ${pairs.map(
        ([name, value], n) => html`<div class="pair">
          <input
            type="text"
            spellcheck="false"
            aria-label=${nameLabel}
            placeholder=${namePlaceholder}
            ?disabled=${!writable}
            .value=${name}
            @input=${at(n, 0)}
          />
          <input
            type="text"
            spellcheck="false"
            aria-label="${valueLabel} ${name || "it"}"
            placeholder=${valuePlaceholder}
            ?disabled=${!writable}
            .value=${value}
            @input=${at(n, 1)}
          />
          <button
            type="button"
            class="icon"
            title="Remove"
            aria-label="Remove ${name || "this one"}"
            ?disabled=${!writable}
            @click=${() => set(pairs.filter((_, i) => i !== n))}
          >
            ×
          </button>
        </div>`,
      )}
      <button type="button" class="dashed" ?disabled=${!writable} @click=${() => set([...pairs, ["", ""]])}>
        ${addLabel}
      </button>
    </div>`;
  }

  folders(): TemplateResult {
    const sources = foldersOf(this.#file);
    const recentProblems = problemsAt(this.#problems, ["folders", "recent"]);
    const known = ["recent", "pinned", "patterns", "commands"];
    return html`<h1>Folders</h1>
      <p class="lead">
        Where the start form offers folders from, a group each.
      </p>
      ${this.#banner(["folders"], (p) =>
        known.some((k) => problemsAt([p], ["folders", k]).length > 0),
      )}
      <div class="field ${recentProblems.length > 0 ? "invalid" : ""}">
        <div class="what">
          <label for="folders-recent">Recent folders</label>
          <p>How many of the folders sessions started in are kept; 0 for none.</p>
          ${recentProblems.map((p) => html`<p class="problem">${p.message}</p>`)}
        </div>
        <div class="control">
          <input
            id="folders-recent"
            class="count"
            type="number"
            min="0"
            step="1"
            ?disabled=${!this.#foldersWritable}
            .value=${String(sources.recent)}
            @change=${(e: Event) => {
              const n = Number((e.target as HTMLInputElement).value);
              if (Number.isInteger(n) && n >= 0)
                void this.#save(withFolders(this.#file, "recent", n));
            }}
          />
        </div>
      </div>
      ${this.#stringList(sources, "pinned", "Pinned folders", "Offered as they are listed.", "~/notebook")}
      ${this.#stringList(
        sources,
        "patterns",
        "Patterns",
        "The folders they match: * and ? match within one part of a path.",
        "~/ghq/*/*/*",
      )}
      ${this.#commands(sources)}`;
  }

  #stringList(
    sources: FolderSources,
    key: ListKey,
    label: string,
    description: string,
    placeholder: string,
  ): TemplateResult {
    const items = sources[key];
    const problems = problemsAt(this.#problems, ["folders", key]);
    const writable = this.#foldersWritable;
    const typed = this.#adding[key] ?? "";
    const add = (e: Event) => {
      e.preventDefault();
      const value = (this.#adding[key] ?? "").trim();
      if (!value || items.includes(value)) return;
      this.#adding = { ...this.#adding, [key]: "" };
      void this.#save(withFolders(this.#file, key, [...items, value]));
    };
    return html`<section class="list ${problems.length > 0 ? "invalid" : ""}" aria-labelledby="${key}-label">
      <div class="what">
        <span class="label" id="${key}-label">${label}</span>
        <p>${description}</p>
        ${problems.map((p) => html`<p class="problem">${p.message}</p>`)}
        ${this.#unopenedAt(key)}
      </div>
      ${
        items.length > 0
          ? html`<ul class="rows" aria-label=${label}>
              ${items.map(
                (item, n) => html`<li class="row">
                  <code class="value">${item}</code>
                  <div class="tools">
                    <button
                      class="danger"
                      aria-label="Remove ${item}"
                      ?disabled=${!writable}
                      @click=${() =>
                        void this.#save(
                          withFolders(
                            this.#file,
                            key,
                            items.filter((_, i) => i !== n),
                          ),
                        )}
                    >
                      Remove
                    </button>
                  </div>
                </li>`,
              )}
            </ul>`
          : nothing
      }
      <form class="adding" @submit=${add}>
        <input
          type="text"
          spellcheck="false"
          autocomplete="off"
          aria-label="Add to ${label}"
          placeholder=${placeholder}
          ?disabled=${!writable}
          .value=${typed}
          @input=${(e: Event) => {
            this.#adding = { ...this.#adding, [key]: (e.target as HTMLInputElement).value };
            this.#update();
          }}
        />
        ${
          key === "pinned" && this.#host.pickFolder
            ? html`<button
                type="button"
                ?disabled=${!writable}
                @click=${async () => {
                  const folder = await this.#choose(key, typed);
                  if (folder && !items.includes(folder)) {
                    void this.#save(withFolders(this.#file, key, [...items, folder]));
                  }
                }}
              >
                Choose…
              </button>`
            : nothing
        }
        <button type="submit" ?disabled=${!writable || !typed.trim()}>Add</button>
      </form>
    </section>`;
  }

  #commands(sources: FolderSources): TemplateResult {
    const commands = sources.commands;
    const problems = problemsAt(this.#problems, ["folders", "commands"]);
    const writable = this.#foldersWritable;
    const name = this.#adding["command-name"] ?? "";
    const run = this.#adding["command-run"] ?? "";
    const typing = (field: string) => (e: Event) => {
      this.#adding = { ...this.#adding, [field]: (e.target as HTMLInputElement).value };
      this.#update();
    };
    const save = (next: FolderCommand[]) =>
      void this.#save(withFolders(this.#file, "commands", next));
    const add = (e: Event) => {
      e.preventDefault();
      const words = splitCommand(run);
      if (!name.trim() || words.length === 0) return;
      this.#adding = { ...this.#adding, "command-name": "", "command-run": "" };
      save([...commands, { name: name.trim(), run: words }]);
    };
    return html`<section class="list ${problems.length > 0 ? "invalid" : ""}" aria-labelledby="commands-label">
      <div class="what">
        <span class="label" id="commands-label">Commands</span>
        <p>
          The folders each command prints, one per line, under its name. Run in the home folder each
          time the start form opens; one that fails or takes over 5 seconds offers none.
        </p>
        ${problems.map((p) => html`<p class="problem">${p.message}</p>`)}
      </div>
      ${
        commands.length > 0
          ? html`<ul class="rows" aria-label="Commands">
              ${commands.map(
                (command, n) => html`<li class="row">
                  <span class="label">${command.name}</span>
                  <code class="value">${joinCommand(command.run)}</code>
                  <div class="tools">
                    <button
                      class="danger"
                      aria-label="Remove ${command.name}"
                      ?disabled=${!writable}
                      @click=${() => save(commands.filter((_, i) => i !== n))}
                    >
                      Remove
                    </button>
                  </div>
                </li>`,
              )}
            </ul>`
          : nothing
      }
      <form class="adding" @submit=${add}>
        <input
          class="name"
          type="text"
          spellcheck="false"
          autocomplete="off"
          aria-label="Name of the command"
          placeholder="ghq"
          ?disabled=${!writable}
          .value=${name}
          @input=${typing("command-name")}
        />
        <input
          type="text"
          spellcheck="false"
          autocomplete="off"
          aria-label="Command"
          placeholder="ghq list --full-path"
          ?disabled=${!writable}
          .value=${run}
          @input=${typing("command-run")}
        />
        <button type="submit" ?disabled=${!writable || !name.trim() || splitCommand(run).length === 0}>
          Add
        </button>
      </form>
    </section>`;
  }

  static styles = css`
    .start button {
      padding: calc(4 * var(--px)) calc(12 * var(--px));
      border: 1px solid var(--line-strong);
      border-radius: calc(6 * var(--px));
      background: var(--raised);
      color: var(--text);
      font: inherit;
      cursor: pointer;
    }
    .start button:focus-visible,
    .segment label:has(input:focus-visible),
    .advanced summary:focus-visible {
      outline: 2px solid var(--run);
      outline-offset: 1px;
    }
    .lead {
      margin: 0 0 calc(8 * var(--px));
      color: var(--text-3);
      font-size: calc(12 * var(--px));
    }
    h2 {
      margin: 0;
      font-size: calc(16 * var(--px));
      font-weight: 600;
    }
    .problem {
      margin: calc(2 * var(--px)) 0 0;
      color: var(--fail);
      font-size: calc(12 * var(--px));
    }
    .hint {
      margin: calc(4 * var(--px)) 0 0;
      color: var(--text-3);
      font-size: calc(12 * var(--px));
    }
    code {
      color: var(--text-2);
      font: calc(12 * var(--px)) var(--mono);
    }

    .agents {
      display: grid;
      grid-template-columns: calc(240 * var(--px)) minmax(0, 1fr);
      gap: calc(24 * var(--px));
      align-items: start;
      margin-top: calc(16 * var(--px));
    }
    @container (max-width: 600px) {
      .agents {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .agent-list {
      position: relative;
    }
    .list-head {
      position: relative;
      display: flex;
      align-items: center;
      gap: calc(8 * var(--px));
      margin-bottom: calc(8 * var(--px));
    }
    .list-head h1 {
      flex: 1;
      margin: 0;
    }
    .add-menu {
      position: relative;
    }
    .start .add {
      padding: calc(3 * var(--px)) calc(10 * var(--px));
    }
    .agent-rows {
      display: flex;
      flex-direction: column;
      gap: calc(2 * var(--px));
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .agent {
      position: relative;
      display: flex;
      align-items: center;
      border: 1px solid transparent;
      border-radius: calc(7 * var(--px));
    }
    .agent:hover {
      background: var(--raised);
    }
    .agent.selected {
      border-color: var(--run);
      background: var(--run-tint-soft);
    }
    .agent.draft {
      border: 1px dashed var(--wait);
      background: var(--wait-tint-soft);
    }
    /* The whole outline, never a bar down one side, which would bend round the corners. */
    .agent.invalid {
      border-color: var(--fail);
    }
    /* Where a dragged agent would land: a line of its own above the card, clear of its corners. */
    .agent.drop::before {
      content: "";
      position: absolute;
      top: calc(-3 * var(--px));
      left: calc(7 * var(--px));
      right: calc(7 * var(--px));
      height: calc(2 * var(--px));
      border-radius: 1px;
      background: var(--run);
    }
    .agent[draggable="true"] {
      cursor: grab;
    }
    .start .agent .pick {
      display: flex;
      flex: 1;
      flex-direction: column;
      align-items: flex-start;
      min-width: 0;
      padding: calc(7 * var(--px)) calc(10 * var(--px));
      border: none;
      background: transparent;
      text-align: left;
      cursor: inherit;
    }
    .pick .name {
      font-weight: 500;
    }
    .pick .sub {
      color: var(--text-3);
      font-size: calc(11 * var(--px));
    }
    .pick .problem {
      font-size: calc(11 * var(--px));
    }
    .agent .tools {
      display: none;
      padding-right: calc(6 * var(--px));
    }
    .agent:hover .tools,
    .agent:focus-within .tools {
      display: flex;
    }
    .start .agent .pick:focus-visible {
      outline: none;
    }
    /* Over the card's border, so a selected or failing card still shows a single outline. */
    .agent:has(.pick:focus-visible) {
      outline: 2px solid var(--run);
      outline-offset: -1px;
    }
    .none {
      margin: 0;
      padding: calc(8 * var(--px)) calc(10 * var(--px));
      color: var(--text-3);
    }
    .agent-list > .hint {
      padding: calc(6 * var(--px)) calc(10 * var(--px));
      color: var(--text-4);
      font-size: calc(11 * var(--px));
    }
    .kinds {
      position: absolute;
      top: calc(100% + 4 * var(--px));
      left: 0;
      z-index: 2;
      display: flex;
      flex-direction: column;
      gap: calc(2 * var(--px));
      width: calc(300 * var(--px));
      max-width: calc(100vw - 32 * var(--px));
      padding: calc(6 * var(--px));
      border: 1px solid var(--line-strong);
      border-radius: calc(10 * var(--px));
      background: var(--panel);
      box-shadow: var(--shadow);
    }
    .kinds.end {
      right: 0;
      left: auto;
    }
    .kinds-title {
      margin: 0;
      padding: calc(4 * var(--px)) calc(8 * var(--px));
      color: var(--text-3);
      font-size: calc(11 * var(--px));
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .start .kind-choice {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      padding: calc(6 * var(--px)) calc(8 * var(--px));
      border: none;
      background: transparent;
      text-align: left;
    }
    .start .kind-choice:hover {
      background: var(--run-tint-soft);
    }
    .choice-head {
      display: flex;
      align-items: baseline;
      gap: calc(8 * var(--px));
    }
    .found {
      padding: 0 calc(6 * var(--px));
      border: 1px solid var(--done);
      border-radius: 999px;
      color: var(--done);
      font-size: calc(10 * var(--px));
      font-weight: 500;
    }
    .found.missing {
      border-color: var(--fail);
      color: var(--fail);
    }
    .sign-in {
      display: flex;
      align-items: center;
      gap: calc(8 * var(--px));
      margin-top: calc(8 * var(--px));
    }
    .sign-in .state {
      padding: 0 calc(8 * var(--px));
      border: 1px solid var(--line-strong);
      border-radius: 999px;
      color: var(--text-3);
      font-size: calc(11 * var(--px));
    }
    .sign-in .state.signedIn {
      border-color: var(--done);
      color: var(--done);
    }
    .sign-in .state.signedOut {
      border-color: var(--wait);
      color: var(--wait);
    }
    .runs + .found {
      margin-left: calc(6 * var(--px));
    }
    .kind-choice .name {
      font-weight: 500;
    }
    .kind-choice .description {
      color: var(--text-3);
      font-size: calc(11 * var(--px));
    }

    .agent-pane {
      min-width: 0;
    }
    .pane-head {
      display: flex;
      align-items: center;
      gap: calc(10 * var(--px));
      margin-bottom: calc(12 * var(--px));
    }
    .pane-head h2 {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .badge {
      padding: calc(1 * var(--px)) calc(8 * var(--px));
      border: 1px solid var(--wait);
      border-radius: 999px;
      color: var(--wait);
      font-size: calc(11 * var(--px));
    }
    .grid {
      display: grid;
      grid-template-columns: calc(110 * var(--px)) minmax(0, 1fr);
      gap: calc(14 * var(--px)) calc(14 * var(--px));
      align-items: baseline;
    }
    .grid > label,
    .grid > .key {
      color: var(--text-2);
    }
    .cell {
      min-width: 0;
    }
    .start .cell input[type="text"] {
      box-sizing: border-box;
      width: 100%;
      min-width: 0;
    }
    .start input[aria-invalid="true"] {
      border-color: var(--fail);
    }
    .runs {
      font-weight: 500;
    }
    .segment {
      display: inline-flex;
      gap: calc(6 * var(--px));
      margin-bottom: calc(8 * var(--px));
    }
    .segment label {
      padding: calc(4 * var(--px)) calc(12 * var(--px));
      border: 1px solid var(--line-strong);
      border-radius: calc(6 * var(--px));
      color: var(--text-2);
      cursor: pointer;
    }
    .segment label:has(input:checked) {
      border-color: var(--run);
      background: var(--run-tint);
      color: var(--text);
    }
    .segment input {
      position: absolute;
      opacity: 0;
      pointer-events: none;
    }
    .row-of {
      display: flex;
      gap: calc(6 * var(--px));
    }
    .row-of input {
      flex: 1;
    }
    .check {
      display: inline-flex;
      align-items: center;
      gap: calc(8 * var(--px));
      cursor: pointer;
    }
    .pairs {
      display: flex;
      flex-direction: column;
      gap: calc(6 * var(--px));
    }
    .pair {
      display: flex;
      gap: calc(6 * var(--px));
    }
    .start .pair input[type="text"] {
      flex: 1;
      min-width: 0;
      width: auto;
    }
    .advanced {
      margin-top: calc(18 * var(--px));
      padding-top: calc(12 * var(--px));
      border-top: 1px solid var(--line);
    }
    .advanced summary {
      margin-bottom: calc(4 * var(--px));
      color: var(--text-2);
      cursor: pointer;
    }
    .advanced[open] summary {
      margin-bottom: calc(14 * var(--px));
    }
    .editor-foot {
      display: flex;
      justify-content: flex-end;
      gap: calc(8 * var(--px));
      margin-top: calc(20 * var(--px));
    }
    .editor-foot .hint {
      flex: 1;
      margin: 0;
      color: var(--text-4);
    }

    .rows {
      margin: calc(8 * var(--px)) 0 0;
      padding: 0;
      list-style: none;
      border: 1px solid var(--line);
      border-radius: calc(8 * var(--px));
      background: var(--panel);
    }
    .row {
      display: flex;
      align-items: center;
      gap: calc(10 * var(--px));
      padding: calc(8 * var(--px)) calc(10 * var(--px));
    }
    .row + .row {
      border-top: 1px solid var(--line);
    }
    .row .label {
      font-weight: 600;
    }
    .row .value {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      color: var(--text-2);
      font: calc(12 * var(--px)) var(--mono);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tools {
      display: flex;
      flex: none;
      gap: calc(4 * var(--px));
    }
    .empty {
      margin: 0;
      padding: calc(12 * var(--px));
      border: 1px dashed var(--line-strong);
      border-radius: calc(8 * var(--px));
      color: var(--text-3);
    }
    .what .label {
      font-weight: 500;
    }
    .list {
      padding: calc(12 * var(--px)) 0;
      border-bottom: 1px solid var(--line);
    }
    .list.invalid .rows {
      border-color: var(--fail);
    }
    .adding {
      display: flex;
      gap: calc(6 * var(--px));
      margin-top: calc(8 * var(--px));
    }
    .adding input {
      flex: 1;
      min-width: 0;
    }
    .adding input.name {
      flex: none;
      width: calc(110 * var(--px));
      min-width: 0;
    }
    input.count {
      width: calc(70 * var(--px));
      padding: calc(5 * var(--px)) calc(8 * var(--px));
      border: 1px solid var(--line-strong);
      border-radius: calc(6 * var(--px));
      background: var(--panel);
      color: var(--text);
      font: inherit;
    }
    .start button.primary {
      border-color: var(--run);
      background: var(--run);
      color: white;
      font-weight: 600;
    }
    .start .pane-head button.danger {
      background: transparent;
      color: var(--fail);
    }
    .start button.danger:hover:not(:disabled) {
      border-color: var(--fail);
    }
    .start button.icon {
      min-width: calc(24 * var(--px));
      padding: calc(1 * var(--px)) calc(5 * var(--px));
    }
    .start button.dashed {
      align-self: flex-start;
      border-style: dashed;
    }
    .start button:disabled {
      opacity: 0.5;
      cursor: default;
    }
  `;
}
