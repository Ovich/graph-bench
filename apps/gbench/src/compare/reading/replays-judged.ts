// How far a comparison's judging is, told in replays (runs-cases-waves#D39): one is judged once every question asked of it
// is answered. And the sum that leads from the replays judged to the judgments that took, each line worked out from the
// judge files: a factor is never bent to fit, what falls short of it has a line of its own.

import type { SumLine } from "@graph-bench/contracts";
import { plural } from "../../lib/plural";
import type {
	ComparisonRecord,
	ComparisonSetup,
	DrawnPair,
	JudgeFileRecord,
	RecordsReader,
} from "../../records/reader";
import { withItself } from "./drawn-pairs";
import { handedIn } from "./judge-turns";
import { answersNameOf } from "./judges-answers";
import { oncePerAnswers } from "./once-per-answers";

/** A replay judged, and the pair it is read in: the version's own of each pair; both of one that is judged against itself. */
interface ReplayRead {
	sample: string;
	pair: DrawnPair;
	/** Left over in its case, read by itself (runs-cases-waves#D29). */
	isAlone?: true;
}

const replaysRead = ({
	selfCheck,
	pairs,
	alone = [],
	criteria,
}: Pick<
	ComparisonSetup,
	"selfCheck" | "pairs" | "alone" | "criteria"
>): ReplayRead[] => [
	...pairs.flatMap((pair) =>
		(selfCheck ? [pair.a, pair.b] : [pair.b]).map((sample) => ({
			sample,
			pair,
		})),
	),
	// where judges read two side by side and no output by itself, none is given it
	...(criteria.every(({ grader }) => grader === "programmatic") ||
	criteria.some(
		({ grader }) => grader !== "pairwise" && grader !== "programmatic",
	)
		? alone
		: []
	).map((each) => ({
		sample: each.sample,
		pair: withItself(each),
		isAlone: true as const,
	})),
];

/** One thing asked of a judge: its name in the records, its file. */
interface Asked {
	key: string;
	file: JudgeFileRecord;
}

const answerKey = (from: string, item: string) => `${from}\n${item}`;

/** What is asked of judges, all of it, and by the pair or the output it is on. */
function askedIn({ files }: Pick<ComparisonSetup, "files">) {
	const all: Asked[] = [];
	const by = new Map<string, Asked[]>();
	for (const file of files) {
		const from = answersNameOf(file);
		for (const item of file.items) {
			const asked = { key: answerKey(from, item.id), file };
			all.push(asked);
			for (const on of "pair" in item ? [item.pair] : item.samples) {
				const held = by.get(on);
				if (held) held.push(asked);
				else by.set(on, [asked]);
			}
		}
	}
	return { all, on: (id: string): readonly Asked[] => by.get(id) ?? [] };
}

/** All asked of a replay: on its pair, on its own output, and, on a version's, on the output beside it. */
const askedOfReplay = (
	{ on }: ReturnType<typeof askedIn>,
	{ selfCheck }: Pick<ComparisonSetup, "selfCheck">,
	{ sample, pair }: ReplayRead,
): Asked[] => [
	...on(pair.id),
	...(selfCheck ? on(sample) : [...on(pair.a), ...on(pair.b)]),
];

/** All a comparison asks its judges, and the answers in, by name. */
const askedAndAnswered = oncePerAnswers((setup, judgements) => ({
	asked: askedIn(setup),
	answered: new Set<string>(
		judgements.map(({ from, item }) => answerKey(from, item)),
	),
}));

/** Each replay a comparison judges, by its pair, and whether every question asked of it is answered; those a check answers
 * are from the start. */
export function replaysJudged(
	records: RecordsReader,
	comparison: ComparisonRecord,
): { pair: string; sample: string; isJudged: boolean }[] {
	const { setup } = comparison;
	const { asked, answered } = askedAndAnswered(records, comparison);
	return replaysRead(setup).map((replay) => ({
		pair: replay.pair.id,
		sample: replay.sample,
		isJudged: askedOfReplay(asked, setup, replay).every(({ key }) =>
			answered.has(key),
		),
	}));
}

interface JudgmentsIn {
	done: number;
	of: number;
}

/** What a comparison asks its judges, in answers, those taken over at the draw too: how the time left is told; `asked`, those
 * alone it asked for itself. */
export function judgmentsIn(
	records: RecordsReader,
	comparison: ComparisonRecord,
): JudgmentsIn & { asked: JudgmentsIn } {
	const {
		asked: { all },
		answered,
	} = askedAndAnswered(records, comparison);
	const inOf = (its: readonly Asked[]): JudgmentsIn => ({
		done: its.filter(({ key }) => answered.has(key)).length,
		of: its.length,
	});
	return { ...inOf(all), asked: inOf(all.filter(({ file }) => !file.reused)) };
}

/** The replays of a comparison drawn, and those of them with something to ask a judge that none was asked before. */
export function replaysAskedAgain(setup: ComparisonSetup): {
	asked: string[];
	of: string[];
} {
	const asked = askedIn(setup);
	const read = replaysRead(setup);
	return {
		asked: read
			.filter((replay) =>
				askedOfReplay(asked, setup, replay).some(({ file }) => !file.reused),
			)
			.map(({ sample }) => sample),
		of: read.map(({ sample }) => sample),
	};
}

/** Why a replay takes fewer than two judgments on a question, as its line says it. */
const SHORT = {
	same: "same output twice, judged once",
	together: "side by side, two of its replays read together",
	once: "left over in its case, read once",
	noOther: "left over in its case, no other beside it",
	failed: "on replays that failed, no judge asked",
	unread: "not read whole by any judge",
	nothing: "nothing to read, no judge asked",
} as const;
type Short = keyof typeof SHORT;

/** Two on each question: side by side, both ways round; a yes or no or a grade, one for each side. */
const EACH_TAKES = 2;

/**
 * The judging so far as one sum that adds up: replays judged × questions × 2, less what no judge was asked, more what is in
 * on replays not judged whole yet, is the judgments in: those carried over and the new ones. None where no judge is asked.
 */
export function judgingSumOf(
	records: RecordsReader,
	comparison: ComparisonRecord,
): SumLine[] | undefined {
	const { n, setup } = comparison;
	const questions = setup.criteria.filter(
		({ name, grader }) =>
			grader !== "programmatic" &&
			!setup.silent?.some(({ reading }) => reading === name),
	);
	if (!questions.length) return undefined;
	const judgements = records.comparisons.judgements(n);
	const { asked, answered } = askedAndAnswered(records, comparison);
	const judged = replaysRead(setup).filter((replay) =>
		askedOfReplay(asked, setup, replay).every(({ key }) => answered.has(key)),
	);
	const atDraw = (from: "settled" | "failed") =>
		new Set(
			judgements
				.filter((each) => each.from === from)
				.map(({ reading, item }) => answerKey(reading, item)),
		);
	const [settled, failed] = [atDraw("settled"), atDraw("failed")];
	const leftOut = new Set(
		setup.leftOut.map(({ reading, sample }) => answerKey(reading, sample)),
	);
	const short: Record<Short, number> = {
		same: 0,
		together: 0,
		once: 0,
		noOther: 0,
		failed: 0,
		unread: 0,
		nothing: 0,
	};
	const seen = new Set<string>();
	/** Two judgments, `on` a pair or one each on its sides: those asked, and why any is not. */
	const take = (
		reading: string,
		ons: string[],
		{ pair, isAlone }: ReplayRead,
	) => {
		const its = ons.flatMap((on) =>
			asked.on(on).filter(({ file }) => file.reading === reading),
		);
		for (const { key, file } of its) {
			if (seen.has(key))
				short[
					setup.selfCheck && file.grader === "pairwise" ? "together" : "same"
				]++;
			seen.add(key);
		}
		const lacks = EACH_TAKES - its.length;
		if (lacks <= 0) return;
		const isIn = (which: ReadonlySet<string>) =>
			[pair.id, ...ons].some((on) => which.has(answerKey(reading, on)));
		const leftOver = its.length ? "once" : "noOther";
		const isSideBySide = questions.some(
			({ name, grader }) => name === reading && grader === "pairwise",
		);
		const why = isIn(settled)
			? "same"
			: isIn(failed)
				? "failed"
				: isAlone && (its.length || isSideBySide)
					? leftOver
					: !isIn(leftOut) &&
							setup.unreadWhole?.some(
								(each) => each.reading === reading && each.case === pair.case,
							)
						? "unread"
						: "nothing";
		short[why] += lacks;
	};
	for (const replay of judged)
		for (const { name, grader } of questions)
			take(
				name,
				grader === "pairwise"
					? [replay.pair.id]
					: setup.selfCheck
						? [replay.sample]
						: [replay.pair.a, replay.pair.b],
				replay,
			);
	const isIn = asked.all.filter(({ key }) => answered.has(key));
	const early = isIn.filter(({ key }) => !seen.has(key)).length;
	const carried = isIn.filter(({ file }) => file.reused).length;
	const judges = judgesOf(records, setup, isIn);
	return [
		{ says: "replays judged", count: judged.length },
		{
			says: "criteria a judge answers",
			count: questions.length,
			by: "times",
		},
		{
			says: setup.selfCheck
				? "each read twice"
				: "each better, worse or same takes 2",
			count: EACH_TAKES,
			by: "times",
		},
		...(Object.keys(SHORT) as Short[])
			.filter((why) => short[why])
			.map((why) => ({
				says: SHORT[why],
				count: short[why],
				by: "less" as const,
			})),
		...(early
			? [
					{
						says: "on replays not judged whole yet",
						count: early,
						by: "more" as const,
					},
				]
			: []),
		{ says: "judgments", count: isIn.length, by: "is" },
		{ says: "carried over", count: carried, by: "part" },
		{
			says: judges ? `new, by ${plural(judges, "judge")}` : "new",
			count: isIn.length - carried,
			by: "part",
		},
	];
}

/** The judges launched for the answers in: one a file, and one more each time a file came back with nothing and was handed
 * to another, or was read partly and left all it held to a smaller one. */
function judgesOf(
	records: RecordsReader,
	{ files }: ComparisonSetup,
	isIn: readonly Asked[],
): number {
	const withAnswers = new Set(isIn.map(({ file }) => file));
	const handed = handedIn(records);
	return files
		.filter(
			(file) => !file.reused && (withAnswers.has(file) || !file.items.length),
		)
		.reduce((sum, { path }) => sum + (handed.get(path)?.times ?? 1), 0);
}
