// A decision on a version of an experiment (node-replay §3 experiment/, decide/keep/confirm): the agent's continue, keep
// or drop with its reason, and what a confirmation on fresh test samples found of a keep. A keep stands only once confirmed.

export type DecisionKind = "continue" | "keep" | "drop";

/** What a confirmation on the test set found of a keep. */
export type ConfirmationFound = "confirmed" | "not confirmed";

export interface Decision {
	n: number;
	version: string;
	kind: DecisionKind | ConfirmationFound;
	reason: string;
	/** The comparison it rests on (`compare:<n>`), or that confirmed it. */
	comparison?: number;
	/** The person's own words, on a keep of a version that read worse somewhere. */
	words?: string;
	/** A confirmation on fresh samples of the tuning cases, the experiment having no test cases: it proves less. */
	onTuning?: true;
	at: string;
}

/** Where a version's keep stands: waiting for its confirmation, borne out, or not. */
export type KeepState = "to confirm" | ConfirmationFound;

export interface VersionKeep {
	version: string;
	state: KeepState;
	/** The keep's reason. */
	reason: string;
	words?: string;
	/** Why it was not confirmed, or what confirmed it. */
	found?: string;
	onTuning?: true;
}

/** Each version's keep as its decisions leave it, oldest first: a later continue or drop on it withdraws it. */
export function keepsOf(decisions: readonly Decision[]): VersionKeep[] {
	const keeps = new Map<string, VersionKeep>();
	for (const each of decisions) {
		const held = keeps.get(each.version);
		if (each.kind === "keep")
			keeps.set(each.version, {
				version: each.version,
				state: "to confirm",
				reason: each.reason,
				...(each.words ? { words: each.words } : {}),
			});
		else if (each.kind === "continue" || each.kind === "drop")
			keeps.delete(each.version);
		else if (held)
			keeps.set(each.version, {
				...held,
				state: each.kind,
				found: each.reason,
				...(each.onTuning ? { onTuning: true as const } : {}),
			});
	}
	return [...keeps.values()];
}
