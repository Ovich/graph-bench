// One step of a dev-field feed (dev tooling, never shipped): a CLI call, what it is expected to exit with, and what it
// leaves for the verifier kit's env.json.

/** What a scenario's steps pass on to each other (a lab's folder, a work folder, a fixture's address). */
export type Context = Record<string, string>;

/** One CLI call; `expect` the exit codes it may end with when not 0; `after` reads its output. */
export type Step = {
	args: string[] | ((context: Context) => string[]);
	expect?: number[];
	before?: (context: Context) => void | Promise<void>;
	after?: (out: string, context: Context) => void;
	/** The name its address is kept under (env.json's fixtures), read from its output by `pattern`. */
	fixture?: string;
	/** The fixture's address when the output holds none (a refused line: what it was given). */
	address?: string;
	/** What the address looks like in the output: a run's (`<graph>/r<n>`, `<graph>/thread:<id>`) when not given. */
	pattern?: RegExp;
	/** Judged while it runs by the scripted judge (an experiment's `start` or `try`). */
	judged?: boolean;
	/** Runs the app itself (`gbench record -- <app>`): the stand-in's placeholder key in its environment. */
	appEnv?: boolean;
};

/** A run's address as the CLI prints it first: `dev_agent_py/r1`, `intake_js/thread:6f1c…`. */
export const RUN_ADDRESS = /\b[\w-]+\/(?:r\d+|thread:[\w-]+)\b/;
