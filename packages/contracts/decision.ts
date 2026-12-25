// What `finish` found of a version, looked at on what confirms it.
export interface Decision {
	n: number;
	version: string;
	/** By the criteria it was better on alone; one that must not get worse is named in the reason. */
	kind: "confirmed" | "not confirmed" | "can't tell";
	reason: string;
	/** The comparison it rests on (`compare:<n>`); none where there were too few conversations to look. */
	comparison?: number;
	at: string;
}

/** As it stands beside a version's own result: `can't tell` alone would be read as that one's. */
export const decisionWords = (kind: Decision["kind"]): string =>
	kind === "can't tell" ? "confirmation: can't tell" : kind;
