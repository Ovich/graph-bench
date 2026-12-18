// The project's golden set (node-replay §3 compare: golden set in the sample shape): outputs whose grade on some criteria
// the person agreed to, graded blind by fresh judges as real samples are, to see how near each criterion's judges come.

export interface GoldenSample {
	/** Words, letters, digits or `-`. */
	id: string;
	/** The case it stands for, when it is one of the project's. */
	case?: string;
	nodes: { node: string; output: unknown }[];
	sources?: unknown;
	/** The grade, 1 to 5, it earns on each criterion named. */
	expect: Record<string, number>;
	why: string;
}

/** One golden sample on one criterion, as one of its judges graded it. */
export interface GoldenGrade {
	id: string;
	criterion: string;
	/** Which of the criterion's judges, from 1. */
	judge: number;
	expected: number;
	graded?: number;
	/** Graded within one point of what it earns. */
	passes?: boolean;
}

export const GOLDEN_FORM =
	'[{ "id": "split3", "case"?: "<case>", "nodes": [{ "node": "write", "output": <as the node returns it> }], "sources"?: <what the node was given>, "expect": { "<criterion>": 1-5 }, "why": "<one line>" }]';
