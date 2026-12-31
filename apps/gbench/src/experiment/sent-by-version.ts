// What changed in what the model calls were sent, once for a whole version (`gbench show <version> --sent`): the
// sentences that differ in every case are the change itself; what a case or an earlier answer made is counted, and read in its own
// `show`. First what the other side was always sent and this one never is: said before any judging too, as a date left out
// by mistake would be judged like any other version.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import {
	charsAsked,
	inWords,
	maxRefused,
	type Part,
	partsWithin,
	widerLine,
} from "./answer-parts";
import { originalIn, referenceOf, samplesOf } from "./reading/experiment-state";
import { asListed } from "./reading/waves";
import { plain, type SentPair, sentOf } from "./sent-changes";
import { caseOf } from "./show-case";

/** Said before a judging, no more than these: `--sent` has them all. */
const SAID_MOST = 3;
const SAID_LONG = 100;
/** Fewer words are found anywhere, or say nothing. */
const LEAST_GONE = 3;

interface StepSent {
	name: string;
	/** The cases both sides made this call in. */
	cases: number;
	/** Changed in every one of them, in the order they stand. */
	always: { mark: "-" | "+"; text: string }[];
	/** Changed in some of them only, or holding an earlier answer's words. */
	others: number;
}

export interface VersionSent {
	cases: number;
	/** Those whose every request was recorded on both sides: `gone` counts in these alone. */
	wholeCases: number;
	/** In most cases' requests of the other side, in none of this one's: its words in the first of them, in how many. */
	gone: { text: string; cases: number }[];
	steps: StepSent[];
	/** Calls one side alone made, by name, in how many cases. */
	alone: { name: string; only: string; cases: number }[];
}

const wordsIn = (text: string) =>
	new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** Said again in other words: most of its words are in one that came in its place. */
function isReworded(text: string, added: readonly string[]): boolean {
	const its = [...wordsIn(text)];
	return added.some((each) => {
		const there = wordsIn(each);
		return its.filter((word) => there.has(word)).length * 2 > its.length;
	});
}

/**
 * A request's line as its sentences and what stands before a colon, the key a message keeps it under and its quotes left out: a prompt often has
 * its rule and the case's own words on one line.
 */
const sentencesOf = (line: string): string[] =>
	plain(line)
		.replace(/^\s*(?:"(?:content|text|system)":\s*"|"(?!.*":))/, "")
		.replace(/",?\s*$/, "")
		.split(/(?<=[.!?:;])\s+|\\n/)
		.map((each) => each.trim())
		.filter(Boolean);

const stringsIn = (value: unknown): string[] =>
	typeof value === "string"
		? [value]
		: typeof value === "object" && value !== null
			? Object.values(value).flatMap(stringsIn)
			: [];

/** Where a request holds what is said to the model; its answer's format, its tools and its settings are the version's own to change. */
const SAID_UNDER = ["system", "messages", "contents", "input", "prompt"];

function saidIn(request: unknown): string[] {
	if (typeof request !== "object" || request === null || Array.isArray(request))
		return stringsIn(request);
	const said = Object.entries(request).filter(([key]) =>
		SAID_UNDER.includes(key),
	);
	return stringsIn(said.length ? said.map(([, value]) => value) : request);
}

/** Any number is a number: "ended 8 years ago" is the same words in a case that ended 3 years ago. */
const clauseKey = (text: string) =>
	text
		.toLowerCase()
		.replace(/\d+(?:[.,]\d+)*/g, "#")
		.trim();

/** What a side's requests say in one case, clause by clause, each under its key with its words: a line changed at one end hides what left at the other. */
function clausesOf(texts: readonly string[]): Map<string, string> {
	const said = new Map<string, string>();
	for (const text of texts)
		for (const each of plain(text).split(
			/\r?\n|(?<=[.!?:;])\s+|,\s+|[()[\]{}"·|]/,
		)) {
			const words = each.trim().replace(/[.!?:;,]+$/, "");
			if (wordsIn(words).size >= LEAST_GONE && !said.has(clauseKey(words)))
				said.set(clauseKey(words), words);
		}
	return said;
}

function goneOf(pairs: readonly SentPair[]): VersionSent["gone"] {
	const sides = pairs.map(({ against, sample }) => ({
		before: clausesOf(
			(against?.calls ?? []).flatMap(({ request }) => saidIn(request)),
		),
		// moved into the format, it is still sent
		now: clausesOf(sample.calls.flatMap(({ request }) => stringsIn(request))),
	}));
	const countIn = (side: "before" | "now") => {
		const counts = new Map<string, { text: string; cases: number }>();
		for (const each of sides)
			for (const [key, text] of each[side]) {
				const its = counts.get(key) ?? { text, cases: 0 };
				its.cases++;
				counts.set(key, its);
			}
		return counts;
	};
	const [before, now] = [countIn("before"), countIn("now")];
	const isMost = ({ cases }: { cases: number }) => cases * 2 > sides.length;
	const added = [...now].flatMap(([key, each]) =>
		!before.has(key) && isMost(each) ? [key] : [],
	);
	return [...before].flatMap(([key, each]) =>
		isMost(each) && !now.has(key) && !isReworded(key, added) ? [each] : [],
	);
}

/** Each line that left with the one that came in its place right under it; those with none keep their order. */
function besideOld(lines: StepSent["always"]): StepSent["always"] {
	const added = lines.filter(({ mark }) => mark === "+");
	const inPlace = lines
		.filter(({ mark }) => mark === "-")
		.flatMap((old) => {
			const at = added.findIndex(({ text }) => isReworded(old.text, [text]));
			return [old, ...(at < 0 ? [] : added.splice(at, 1))];
		});
	return [...inPlace, ...added];
}

/** Those whose every request was recorded, on both sides. */
const wholeOf = (pairs: readonly SentPair[]): SentPair[] =>
	pairs.filter(({ sample, against }) =>
		[...sample.calls, ...(against?.calls ?? [])].every(
			({ request }) => request !== undefined,
		),
	);

/** One pair a case is enough: a version's own words are the same in each replay. */
export function versionSentOf(pairs: readonly SentPair[]): VersionSent {
	const read = pairs.flatMap((pair) => {
		const sent = sentOf(pair);
		return sent ? [{ pair, sent }] : [];
	});
	const steps = new Map<
		string,
		{ in: Set<number>; lines: Map<string, Set<number>>; passedOn: Set<string> }
	>();
	const alone = new Map<string, VersionSent["alone"][number]>();
	for (const [at, { sent }] of read.entries()) {
		const seenAlone = new Set<string>();
		for (const { name, only, unrecorded, lines } of sent.calls) {
			if (only) {
				const key = `${only}\n${name}`;
				const its = alone.get(key) ?? { name, only, cases: 0 };
				if (!seenAlone.has(key)) its.cases++;
				seenAlone.add(key);
				alone.set(key, its);
				continue;
			}
			if (unrecorded) continue;
			const step = steps.get(name) ?? {
				in: new Set(),
				lines: new Map(),
				passedOn: new Set(),
			};
			steps.set(name, step);
			step.in.add(at);
			const its = { "-": new Set<string>(), "+": new Set<string>() };
			for (const { mark, text, from } of lines)
				if (from !== undefined) step.passedOn.add(`${mark}${text}`);
				else for (const each of sentencesOf(text)) its[mark].add(each);
			for (const mark of ["-", "+"] as const)
				for (const text of its[mark].difference(
					its[mark === "-" ? "+" : "-"],
				)) {
					const key = `${mark}${text}`;
					step.lines.set(key, (step.lines.get(key) ?? new Set()).add(at));
				}
		}
	}
	const byStep = [...steps].map(([name, step]): StepSent => {
		const always = [...step.lines].filter(
			([, cases]) => cases.size === step.in.size,
		);
		return {
			name,
			cases: step.in.size,
			always: besideOld(
				always.map(([key]) => ({
					mark: key[0] as "-" | "+",
					text: key.slice(1),
				})),
			),
			others: step.lines.size - always.length + step.passedOn.size,
		};
	});
	const whole = wholeOf(read.map(({ pair }) => pair));
	return {
		cases: read.length,
		wholeCases: whole.length,
		gone: goneOf(whole),
		steps: byStep,
		alone: [...alone.values()],
	};
}

const short = (text: string) =>
	text.length > SAID_LONG ? `${text.slice(0, SAID_LONG)}…` : text;

/** Said before the judges are asked, with the line that stops them, and on the version's page; undefined when nothing is gone. */
export function goneText(
	records: Records,
	{ setup }: ComparisonRecord,
	{ isJudged = false } = {},
): string | undefined {
	const { a, b } = setup;
	if (a === b) return undefined;
	const byCase = new Map(setup.pairs.map((pair) => [pair.case, pair]));
	const pairs = [...byCase.values()].flatMap((pair): SentPair[] => {
		const against = records.samples.get(pair.a);
		const sample = records.samples.get(pair.b);
		return against && sample && !against.failed && !sample.failed
			? [{ against, sample, reference: a, version: b }]
			: [];
	});
	const whole = wholeOf(pairs);
	const gone = goneOf(whole);
	if (!gone.length) return undefined;
	const more = gone.length - SAID_MOST;
	return `no longer said to the model: ${gone
		.slice(0, SAID_MOST)
		.map(
			(each) =>
				`"${short(each.text)}" (${inWords(records, a)} ${each.cases} of ${whole.length} cases, ${b} 0)`,
		)
		.join(
			", ",
		)}${more > 0 ? ` and ${more} more` : ""}${isJudged ? "" : `. Not meant? Stop it: ${gbenchLine("try", b, "--stop")}`}. All of it: ${gbenchLine("show", b, "--sent")}`;
}

export function sentAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	{ against, max }: { against?: string; max?: string | boolean },
): VerbAnswer {
	const { records } = context;
	const chars = charsAsked(max);
	if (chars === undefined)
		return maxRefused(context, max, ["show", version, "--sent"]);
	if (version === originalIn(records, experiment))
		return refused(
			context,
			"show",
			"the original is what the others are set beside: --sent reads a version",
			[gbenchLine("show", version)],
		);
	const names = asListed(experiment.setup, [
		...new Set(
			samplesOf(records, experiment.n, version).map(({ caseName }) => caseName),
		),
	]);
	const reference = against ?? referenceOf(records, experiment, version);
	const pairs = names.flatMap((name) => {
		const shown = caseOf(
			records,
			experiment,
			version,
			name,
			undefined,
			reference,
		);
		return shown?.against && !shown.sample.failed && !shown.against.failed
			? [shown]
			: [];
	});
	const sent = versionSentOf(pairs);
	const line = ["show", version, ...(against ? ["--against", against] : [])];
	const changed = sent.steps.filter(({ always }) => always.length);
	const parts: Part[] = [
		...(sent.gone.length
			? [
					{
						address: version,
						head: `no longer said to the model: in most cases of ${inWords(records, reference)}, in none of ${version}'s`,
						lines: sent.gone.map(
							({ text, cases }) =>
								`  - ${text} · ${cases} of ${sent.wholeCases}`,
						),
					},
				]
			: []),
		...changed.map(({ name, cases, always, others }) => ({
			address: version,
			head: [
				name,
				`changed in ${cases === 1 ? "its one case" : `all ${cases} cases`}`,
				...(others
					? [
							`${others} more of one case's own or from an earlier answer: its show --sent`,
						]
					: []),
			].join(" · "),
			lines: always.map(({ mark, text }) => `  ${mark} ${text}`),
		})),
		...[
			{
				its: sent.steps.filter((each) => !each.always.length && each.others),
				says: "changed only by the case's own words or an earlier answer's",
			},
			{
				its: sent.steps.filter((each) => !each.always.length && !each.others),
				says: "unchanged",
			},
		].flatMap(({ its, says }) =>
			its.length
				? [
						{
							address: version,
							head: `${says}: ${its.map(({ name }) => name).join(", ")}`,
							lines: [],
						},
					]
				: [],
		),
		...sent.alone.map(({ name, only, cases }) => ({
			address: version,
			head: `${name} · only in ${only}, ${plural(cases, "case")}`,
			lines: [],
		})),
	];
	const { lines, whole } = partsWithin(parts, chars);
	const left = parts.length - whole;
	const [first] = pairs;
	return {
		...answerOf(
			context,
			"show",
			[
				`exp:${experiment.n} · ${version} · what its calls were sent, against ${inWords(records, reference)} · ${plural(sent.cases, "case")} replayed on both, judged or not, one replay each`,
				...lines,
				...(left ? [`… ${plural(left, "part")} not whole here`] : []),
			].join("\n"),
			[
				...(left ? [widerLine([...line, "--sent"], chars)] : []),
				gbenchLine("show", first ? `${version}/${first.case}` : version),
			],
			EXIT.done,
			{ version, against: reference, ...sent },
		),
		truncated: left > 0,
	};
}
