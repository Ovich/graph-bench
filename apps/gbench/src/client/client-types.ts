// What `readClient` answers (one-design#D3, #D14): a run's input, its custom stream events, its output.

/** What the run was given, as the records hold it. */
export interface ClientIn {
	kind: "input" | "resume";
	value: unknown;
}

/** The state write a `change` event points at: its channel and the step it was written at (one-design#D15). */
export interface ClientMatch {
	channel: string;
	step: number;
}

/** One custom stream event, or the consecutive `text` events of one node and step joined into one row. */
export interface ClientOut {
	/** 1-based position among the run's out rows: the address `show <run>/client/out/<n>`. */
	n: number;
	node: string;
	step: number;
	namespace: string;
	/** ISO time of the row's first event; absent when it was replayed, not received live. */
	at?: string;
	/** `payload.kind` when the payload names one, else `custom`. */
	kind: string;
	summary: string;
	/** Only a joined `text` row: how many events it holds. */
	fragments?: number;
	/** The whole payload; a joined `text` row's is `{kind: "text", text}`. */
	payload: unknown;
	/** Only a `change` row: its matched state write; null when none (then `mismatch` is set). */
	match: ClientMatch | null;
	mismatch?: "no state write";
}

export interface ClientReading {
	in: ClientIn[];
	out: ClientOut[];
	/** The run's final values on the output schema's channels (all of them when the schema is unknown). */
	output: Record<string, unknown> | null;
}
