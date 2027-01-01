// A note an agent left about graph-bench itself, as the page and `gbench feedback list` have it.

export const FEEDBACK_KINDS = ["bug", "friction", "idea"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** What is taken out of a note before it is kept, and the words that stand for it there, in angle brackets. */
export const LEFT_OUT = {
	project: "the project",
	graph: "a graph",
	step: "a step",
	case: "a case",
	experiment: "an experiment",
	lab: "a lab",
	run: "a run",
	path: "a path",
	key: "a key",
	email: "an email",
	address: "an address",
} as const;
export type LeftOutKind = keyof typeof LEFT_OUT;

/** Any of them as written in a note: `<a path>`, its words captured. */
export const LEFT_OUT_MARK = new RegExp(
	`<(${Object.values(LEFT_OUT).join("|")})>`,
	"g",
);

export interface FeedbackNote {
	/** Its number: the notes of the machine, in the order they were left. */
	n: number;
	/** ISO. */
	at: string;
	kind: FeedbackKind;
	/** The verb it is about, where known. */
	verb?: string;
	/** The bench's version, and the system it ran on. */
	version: string;
	os: string;
	text: string;
	/** How many of each kind were left out of the text. */
	left: Partial<Record<LeftOutKind, number>>;
	closed?: { at: string; why: string };
}

/** `GET /api/feedback`: every note, the newest first. */
export interface FeedbackNotes {
	notes: FeedbackNote[];
}
