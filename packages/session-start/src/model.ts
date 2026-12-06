/** An agent the host can start, as the start form offers it. */
export interface StartAgent {
  id: string;
  label: string;
  description?: string;
  /** What the agent calls a session to continue, when it can continue one. */
  resume?: string;
  /** The agent is a command the user writes. */
  command?: boolean;
}

/** What the form holds, as the user left it. */
export interface StartFields {
  agent: string | null;
  cwd: string;
  resume: string;
  command: string;
}

/** What the user chose: the `start` event's detail. */
export interface StartChoice {
  agent: string;
  cwd: string;
  /** A session to continue; none starts a new one. */
  resume: string | null;
  /** The command of an agent that is one. */
  command: string | null;
}

/** The choice `fields` make among `agents`, or what is missing for one. */
export function startChoice(
  agents: readonly StartAgent[],
  fields: StartFields,
): { choice: StartChoice; problem: null } | { choice: null; problem: string } {
  const agent = agents.find((a) => a.id === fields.agent);
  if (!agent) return { choice: null, problem: "Choose an agent" };
  const cwd = fields.cwd.trim();
  if (!cwd) return { choice: null, problem: "Choose the folder the agent works in" };
  const command = agent.command ? fields.command.trim() : "";
  if (agent.command && !command) {
    return { choice: null, problem: "Write the command that starts the agent" };
  }
  const resume = agent.resume ? fields.resume.trim() : "";
  return {
    choice: { agent: agent.id, cwd, resume: resume || null, command: command || null },
    problem: null,
  };
}
