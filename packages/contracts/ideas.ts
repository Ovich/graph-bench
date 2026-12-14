// An experiment's ideas (ideas-and-judge#1265): the rounds sent with one `why`, tried on one or several cases, with the
// one verdict that covers them, and when that verdict waits for the person. Pure, so the gate, the CLI and the page
// read the same rule; `ideasOf` reads the detail its reader may already see, so a peer read `--by` stays blind.
import type {
	ExperimentDetail,
	ExperimentEvent,
	ExperimentRound,
	ExperimentVerdict,
	InvolveMode,
	LabFileChange,
	Mandate,
	MatchVerdict,
	RoundGrades,
	TryKind,
	VerdictKind,
} from ".";

/** What grouping reads of a round. */
export interface IdeaRound {
	variant: string;
	/** Absent for none, and for the `why` a re-import writes by itself. */
	why?: string;
	/** `editOf` its variant's changes. */
	edit?: string;
	/** A lab's recorded call, sent unchanged: it never opens or joins an idea, whatever its `why`. */
	baseline?: boolean;
	kind: TryKind;
	at: string;
}

/** The rounds of one idea, oldest first, and the main agent's newest verdict on any of its cases. */
export interface IdeaGroup<Round extends IdeaRound = IdeaRound> {
	key: string;
	why?: string;
	baseline: boolean;
	rounds: Round[];
	verdict?: ExperimentVerdict;
}

/** A variant's changes as one key, for the rounds and for the gate alike; undefined with no change, or when one has no `edit`. */
export function editOf(changes: LabFileChange[]): string | undefined {
	const edits = changes.flatMap((change) => change.edit ?? []).sort();
	return edits.length > 0 && edits.length === changes.length
		? edits.join(" ")
		: undefined;
}

/** A reply this short is an answer, not a text: its words are counted, its length says nothing. */
export const ONE_WORD_TOKENS = 5;

/** What a round's tries came to, as a list of ideas shows it: no reply is in it but one-word ones. */
export interface RoundFigures {
	/** Tries that got no reply. */
	failed?: number;
	/** Each reply's length, in output tokens. */
	out?: number[];
	/** Each answer and how often it came, when every reply is one word. */
	words?: [word: string, count: number][];
	/** Tries a grader did not pass, per check; an overall grade is the check "passed". Absent when no try has a mark. */
	notPassed?: [check: string, count: number][];
}

const countsOf = (names: string[]): [string, number][] =>
	[...Map.groupBy(names, (name) => name)].map(([name, held]) => [
		name,
		held.length,
	]);

export function figuresOfTries(
	tries: {
		status: string;
		output?: number;
		/** May be left out when it is longer than `ONE_WORD_TOKENS`. */
		reply?: string;
		grades?: { check?: string; pass: boolean }[];
	}[],
): RoundFigures {
	const failed = tries.filter((each) => each.status === "failed").length;
	const out = tries.flatMap((each) => each.output ?? []);
	const replies = tries.flatMap((each) =>
		each.status === "answered" && each.reply ? [each.reply.trim()] : [],
	);
	const notPassed = countsOf(
		tries.flatMap((each) => [
			...new Set(
				(each.grades ?? [])
					.filter((grade) => !grade.pass)
					.map((grade) => grade.check ?? "passed"),
			),
		]),
	);
	return {
		...(failed ? { failed } : {}),
		...(out.length ? { out } : {}),
		...(replies.length > 0 &&
		Math.max(...out) <= ONE_WORD_TOKENS &&
		replies.every((reply) => !/\s/.test(reply))
			? { words: countsOf(replies) }
			: {}),
		...(tries.some((each) => each.grades?.length) ? { notPassed } : {}),
	};
}

/** What two sends share when they are one idea: their `why`; with none, their edit; with neither known, the variant alone. */
export function ideaKeyOf(
	send: Pick<IdeaRound, "variant" | "why" | "baseline" | "edit">,
): string {
	if (send.baseline) return `baseline:${send.variant}`;
	const why = send.why?.trim();
	if (why) return `why:${why}`;
	return send.edit ? `edit:${send.edit}` : `v:${send.variant}`;
}

interface PersonAnswer {
	at: string;
	/** They answer a question the agent recorded with them. */
	asked: boolean;
}

/** The person's recorded words, oldest first. */
export const answersOf = (
	events: Pick<ExperimentEvent, "kind" | "at">[],
): PersonAnswer[] =>
	events.flatMap((event, index) =>
		event.kind === "answered"
			? [{ at: event.at, asked: events[index - 1]?.kind === "asked" }]
			: [],
	);

/** In the order their first round was sent. An answered `ask` is over: the idea's verdict is again the one before it. */
export function ideaGroupsOf<Round extends IdeaRound>(
	rounds: readonly Round[],
	verdicts: ExperimentVerdict[],
	answers: PersonAnswer[],
): IdeaGroup<Round>[] {
	const groups = new Map<string, IdeaGroup<Round>>();
	const keyOfVariant = new Map<string, string>();
	for (const round of rounds) {
		const key = ideaKeyOf(round);
		keyOfVariant.set(round.variant, key);
		const group = groups.get(key);
		if (group) group.rounds.push(round);
		else
			groups.set(key, {
				key,
				...(key.startsWith("why:") ? { why: round.why?.trim() } : {}),
				baseline: round.baseline === true,
				rounds: [round],
			});
	}
	for (const verdict of verdicts) {
		const group = groups.get(keyOfVariant.get(verdict.variant) ?? "");
		const over =
			verdict.kind === "ask" &&
			answers.some((answer) => answer.at >= verdict.at);
		if (group && verdict.by === "agent" && !over) group.verdict = verdict;
	}
	return [...groups.values()];
}

const lastTryAt = (group: IdeaGroup): string =>
	group.rounds.reduce(
		(at, round) => (round.kind === "try" && round.at > at ? round.at : at),
		"",
	);

/** The idea of the newest changed try round: the one `together` decides on. */
export const newestIdeaOf = <Round extends IdeaRound>(
	groups: readonly IdeaGroup<Round>[],
): IdeaGroup<Round> | undefined =>
	groups
		.filter((group) => !group.baseline && lastTryAt(group))
		.reduce<IdeaGroup<Round> | undefined>(
			(newest, group) =>
				newest && lastTryAt(newest) > lastTryAt(group) ? newest : group,
			undefined,
		);

/** Whether the idea's decision holds: a case sent after it opens the idea again. */
export const isDecided = (group: IdeaGroup): boolean =>
	group.verdict?.state === "held" && group.verdict.at >= lastTryAt(group);

export interface WaitFacts {
	mode: InvolveMode;
	answers: PersonAnswer[];
	/** The newest changed try round of the experiment. */
	changedAt: string;
	ended?: string;
}

export function waitFactsOf(
	mode: InvolveMode,
	answers: PersonAnswer[],
	groups: readonly IdeaGroup[],
	ended: string | undefined,
): WaitFacts {
	const newest = newestIdeaOf(groups);
	return {
		mode,
		answers,
		changedAt: newest ? lastTryAt(newest) : "",
		...(ended ? { ended } : {}),
	};
}

/** Whether a verdict filed without the person's words waits for them, by its kind and the mandate's involvement. */
export const waitsForPerson = (kind: VerdictKind, mode: InvolveMode): boolean =>
	kind === "ask" || kind === "keep" || mode.mode === "together";

/**
 * The idea's verdict while it waits on the person; undefined once settled (decided, overruled, answered, ended) or with
 * none. `stops`: no send goes until then, unless a changed round was sent after it; a keep under `at-end` never stops.
 */
export function waitingOf(
	group: IdeaGroup,
	facts: WaitFacts,
): { verdict: ExperimentVerdict; stops: boolean } | undefined {
	const { verdict } = group;
	if (verdict?.state !== "waiting" || facts.ended) return undefined;
	const together = facts.mode.mode === "together";
	const answered =
		verdict.kind === "keep" &&
		!together &&
		facts.answers.some((answer) => answer.asked && answer.at >= verdict.at);
	if (answered) return undefined;
	return {
		verdict,
		stops:
			(verdict.kind !== "keep" || facts.mode.mode !== "at-end") &&
			facts.changedAt <= verdict.at,
	};
}

export type IdeaStanding =
	| "baseline"
	| "next"
	| "dropped"
	| "kept"
	| "to confirm"
	| "your call";

/** Whether the idea, or the original, has a verdict the person has yet to settle: it comes first, on the page and in the CLI. */
export const awaitsPerson = (idea: Pick<ExperimentIdea, "standing">): boolean =>
	idea.standing === "your call" || idea.standing === "to confirm";

/** One variant of an idea, its rounds newest first. */
export interface IdeaCase {
	variant: string;
	lab: string;
	match?: MatchVerdict;
	rounds: ExperimentRound[];
}

/** A case's grades over all its rounds, added up per grader and check. */
export function caseCountsOf(held: Pick<IdeaCase, "rounds">): RoundGrades[] {
	const grades = held.rounds.flatMap((round) => round.grades ?? []);
	const sums = new Map<string, RoundGrades>();
	for (const grade of grades) {
		const key = `${grade.by}\u0000${grade.check ?? ""}`;
		const sum = sums.get(key);
		if (!sum) {
			sums.set(key, { ...grade });
			continue;
		}
		sum.pass += grade.pass;
		sum.graded += grade.graded;
		if (grade.independent) sum.independent = true;
		if (grade.regraded) sum.regraded = (sum.regraded ?? 0) + grade.regraded;
	}
	return [...sums.values()];
}

/** One idea as the Overview reads it. */
export interface ExperimentIdea {
	why?: string;
	/** When its newest round was sent. */
	at: string;
	/** Absent with no verdict that stands: `status` says where it is. */
	standing?: IdeaStanding;
	/** The main agent's reason, or the question of an `ask`. */
	found?: string;
	/** When it was filed. */
	foundAt?: string;
	/** The next move it proposed. */
	nextMove?: string;
	/** The person's words on it. */
	words?: { words: string; at: string };
	/** The agent's questions on it that the person answered, oldest first. */
	asked?: { question: string; words: string; at: string }[];
	/** What the agent proposes while it is the person's call, or had proposed when they decided otherwise. */
	proposed?: VerdictKind;
	/** No independent grade backs the agent's verdict; absent when one does, and to a peer read `--by`. */
	judged?: "self-judged" | "not judged blind";
	status?: string;
	/** Newest first. */
	cases: IdeaCase[];
}

/** No independent grade on the checks a judge marks (every check, with a plain `good`) of every case: which of the two it is. */
function judgedOf(
	mandate: Mandate,
	cases: IdeaCase[],
): ExperimentIdea["judged"] {
	const marks = cases
		.filter((each) => each.rounds.some((round) => round.kind === "try"))
		.map((each) => caseJudgedOf(mandate, each.rounds));
	return marks.find((mark) => mark === "self-judged") ?? marks.find(Boolean);
}

function caseJudgedOf(
	mandate: Mandate,
	rounds: ExperimentRound[],
): ExperimentIdea["judged"] {
	const grades = rounds.flatMap((round) => round.grades ?? []);
	const independent = grades.filter((grade) => grade.independent);
	const byJudge = mandate.checks?.filter((check) => check.by === "judge");
	const needed = byJudge?.length ? byJudge : (mandate.checks ?? []);
	const backed = needed.length
		? needed.every((check) =>
				independent.some((grade) => grade.check === check.name),
			)
		: independent.length > 0;
	if (backed) return undefined;
	return !independent.length && grades.some((grade) => grade.by !== "agent")
		? "not judged blind"
		: "self-judged";
}

function statusOf(detail: ExperimentDetail, group: IdeaGroup<ExperimentRound>) {
	if (group.rounds.some((round) => round.sending)) return "sending";
	if (detail.ended)
		return group.verdict?.state === "waiting"
			? "ended before you decided"
			: "no verdict";
	const filed = detail.mandate.peers.filter((peer) =>
		group.rounds.some((round) =>
			round.peersFiled?.some((each) => each.name === peer.name && each.filed),
		),
	).length;
	const named = detail.mandate.peers.length;
	if (!named || detail.reader) return "no verdict yet";
	return filed < named ? `peers ${filed} of ${named}` : "agent reading";
}

/** Each `ask` on the idea with the first words the person gave after it: any answer answers it. */
const askedOf = (detail: ExperimentDetail, cases: IdeaCase[]) =>
	detail.verdicts.flatMap((verdict) => {
		if (
			verdict.kind !== "ask" ||
			!cases.some((each) => each.variant === verdict.variant)
		)
			return [];
		const answer = detail.personWords.find(
			(each) => each.on === "answer" && each.at >= verdict.at,
		);
		return answer
			? [{ question: verdict.what, words: answer.words, at: answer.at }]
			: [];
	});

const HELD = { keep: "kept", drop: "dropped", next: "next" } as const;

function ideaOf(
	detail: ExperimentDetail,
	group: IdeaGroup<ExperimentRound>,
	facts: WaitFacts,
): ExperimentIdea {
	const { verdict } = group;
	const waits = waitingOf(group, facts);
	const standing: IdeaStanding | undefined = !verdict
		? group.baseline
			? "baseline"
			: undefined
		: verdict.state === "held"
			? verdict.kind === "ask"
				? undefined
				: HELD[verdict.kind]
			: waits?.stops
				? "your call"
				: verdict.kind === "keep" && !detail.ended
					? "to confirm"
					: undefined;
	// an answered or passed question leaves the idea as it was before it: no verdict yet
	const shown = verdict?.kind === "ask" && !standing ? undefined : verdict;
	const newestFirst = [...group.rounds].sort((a, b) =>
		a.at < b.at ? 1 : a.at > b.at ? -1 : 0,
	);
	const cases = [...new Set(newestFirst.map((round) => round.variant))].map(
		(variant): IdeaCase => {
			const rounds = newestFirst.filter((each) => each.variant === variant);
			const { lab = variant, match } = rounds[0] ?? {};
			return { variant, lab, ...(match ? { match } : {}), rounds };
		},
	);
	const asked = askedOf(detail, cases);
	const judged =
		shown && shown.kind !== "ask" && !group.baseline && !detail.reader
			? judgedOf(detail.mandate, cases)
			: undefined;
	return {
		...(group.why ? { why: group.why } : {}),
		at: newestFirst[0]?.at ?? "",
		...(standing ? { standing } : { status: statusOf(detail, group) }),
		...(shown ? { found: shown.what, foundAt: shown.at } : {}),
		...(shown?.nextMove ? { nextMove: shown.nextMove } : {}),
		...(shown?.agreedWords
			? { words: { words: shown.agreedWords, at: shown.at } }
			: {}),
		...(asked.length ? { asked } : {}),
		...(standing === "your call" && shown && shown.kind !== "ask"
			? { proposed: shown.kind }
			: shown?.proposed
				? { proposed: shown.proposed }
				: {}),
		...(judged ? { judged } : {}),
		cases,
	};
}

/** An experiment's ideas, newest first. No original among them. */
export const ideasOf = (detail: ExperimentDetail): ExperimentIdea[] =>
	sentOf(detail, (group) => !group.baseline);

/** Each recorded call sent unchanged, with its verdict when it has one. */
export const originalsOf = (detail: ExperimentDetail): ExperimentIdea[] =>
	sentOf(detail, (group) => group.baseline);

function sentOf(
	detail: ExperimentDetail,
	wanted: (group: IdeaGroup<ExperimentRound>) => boolean,
): ExperimentIdea[] {
	const rounds = detail.calls
		.flatMap((call) => call.rounds)
		.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
	const answers = answersOf(detail.events);
	const groups = ideaGroupsOf(rounds, detail.verdicts, answers);
	const facts = waitFactsOf(
		detail.mandate.involve,
		answers,
		groups,
		detail.ended,
	);
	return groups
		.filter(wanted)
		.map((group) => ideaOf(detail, group, facts))
		.reverse()
		.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
