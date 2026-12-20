// What `finish` found of a version, looked at on what confirms it.
export interface Decision {
	n: number;
	version: string;
	kind: "confirmed" | "not confirmed";
	reason: string;
	/** The comparison it rests on (`compare:<n>`); none where there were too few conversations to look. */
	comparison?: number;
	at: string;
}
