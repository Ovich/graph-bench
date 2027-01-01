// Which experiment a command is about, while several are open: the one it names (`--exp 11`, `exp:11/v2`), the only one
// open, or the one that tried a version from the branch it gives; else it is asked, with the line for each. Its verb then
// sees the records as that experiment does, the only open one there, and the lines it offers name it again.
import { resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbName,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Compare } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import { type ExperimentRecord, Records, versionNumbersOf } from "../records";
import { Versions } from "../versions";
import { Overview } from "./reading/overview";
import { Work } from "./work";

/** The verbs of one experiment; `start`'s is its file's. */
const OF_ONE: readonly VerbName[] = ["case", "try", "finish", "judge", "show"];
/** `exp:11`, `exp:11/v2`, as `--exp` takes it bare too. */
const NAMED = /^(?:gbench:\/\/[^/]+\/)?(?:exp:)?(\d+)(?:\/(.+))?$/;
/** What `show` reads of an experiment; every other address is a run's, a lab's or a graph's. */
const SHOWN = /^(?:v\d+|original|[0-9a-f]{7})(?:\/|$)/;

/** A line of an experiment's verb as it is printed, `show` where it reads one; one that names its experiment aside. */
const ITS_LINES =
	/\b((?:gbench(?:-dev)?|graph-bench@[\w.-]+) (?:(?:try|finish|judge|case)(?![\w-])|show(?= v\d| original|$)))(?! (?:--exp|--help|exp:))/gm;

/** The lines in a text, each naming its experiment while another is open too. */
export const linesNamed = (
	records: Records,
	n: number | undefined,
	text: string,
): string =>
	n !== undefined && records.experiments.open().length > 1
		? text.replace(ITS_LINES, `$1 --exp ${n}`)
		: text;

type Act = (
	context: VerbContext<Records>,
	request: VerbRequest,
) => Promise<VerbAnswer>;

/** A command answered in the experiment it is about; asked which where several are open and nothing says. */
export async function inItsExperiment<C extends VerbContext<Records>>(
	context: C,
	request: VerbRequest,
	/** As typed, `gbench try ../work`. */
	command: string,
	act: (context: C, request: VerbRequest) => ReturnType<Act>,
): Promise<VerbAnswer> {
	// where an experiment stands is said from the answers there are: read in first, no read of it does
	Compare.readAnswersIn(context.records);
	// told to whoever experiments, never to the panel
	if (request.verb !== "judge") {
		const putAside = Compare.takePutAsideText(context.records);
		if (putAside) context.notes?.push(putAside);
	}
	const meant = meantBy(context, request, command);
	if (!meant) return act(context, request);
	if ("asks" in meant) return meant.asks;
	const records = Records.inPlace(context.records, meant.place);
	const named = (text: string) =>
		linesNamed(records, records.experiments.current()?.n, text);
	const { say } = context;
	const notes: string[] | undefined = context.notes && [];
	const answer = await act(
		{
			...context,
			records,
			...(notes ? { notes } : {}),
			...(say ? { say: (line: string) => say(named(line)) } : {}),
		},
		meant.request,
	);
	context.notes?.push(...(notes ?? []).map(named));
	return { ...answer, text: named(answer.text), next: answer.next.map(named) };
}

type Meant = { place: string; request: VerbRequest } | { asks: VerbAnswer };

function meantBy(
	context: VerbContext<Records>,
	request: VerbRequest,
	command: string,
): Meant | undefined {
	const { records } = context;
	const verb = request.verb as VerbName;
	if (verb === "start")
		return { place: placeToStart(context, request), request };
	if (!OF_ONE.includes(verb)) return undefined;
	const { exp, ...flags } = request.flags;
	const word = request.typed ?? request.args[0];
	const [, byWord, rest] = (word?.includes("exp:") && NAMED.exec(word)) || [];
	const [, byFlag] = NAMED.exec(String(exp ?? "")) ?? [];
	if (exp !== undefined && !byFlag)
		return {
			asks: refused(
				context,
				verb,
				`--exp takes an experiment's number, not ${exp}`,
				["gbench show"],
			),
		};
	if (verb === "show")
		return shownOne(context, request, byWord, byFlag, command);
	const named = byFlag ?? byWord;
	if (named) {
		const experiment = records.experiments.get(Number(named));
		const { typed: _typed, ...bare } = { ...request, flags };
		return (
			notOpen(context, verb, Number(named), experiment) ?? {
				place: Records.placeOf(experiment),
				request: byWord
					? {
							...bare,
							args: rest ? [rest] : [],
							...(rest ? { typed: rest } : {}),
						}
					: { ...request, flags },
			}
		);
	}
	const open = records.experiments.open();
	const only =
		open.length > 1
			? onlyOne(meantUnsaid(context, request, open))
			: (open[0] ?? records.experiments.current());
	return only || !open.length
		? { place: Records.placeOf(only), request }
		: { asks: whichOf(context, verb, open, command) };
}

const onlyOne = <T>(all: readonly T[]): T | undefined =>
	all.length === 1 ? all[0] : undefined;

/** Those a command that names none may be about: the one whose line is at work, for its judges; the one its branch is of. */
function meantUnsaid(
	{ records, folder }: VerbContext<Records>,
	{ verb, args: [path] }: VerbRequest,
	open: readonly ExperimentRecord[],
): ExperimentRecord[] {
	if (verb === "judge")
		return open.filter((each) =>
			Work.isUnderway(Records.forExperiment(records, each)),
		);
	const tried = path && resolve(folder, path);
	if (!tried || !Versions.isCheckout(tried)) return [];
	const { ref } = Versions.committedIn(tried);
	return open.filter(({ setup }) =>
		setup.versions.some((name) => {
			const version = records.versions.get(name);
			return version && !version.original && version.ref === ref;
		}),
	);
}

/** `show` of an experiment, or of a version in one: none of the other addresses it reads. */
function shownOne(
	context: VerbContext<Records>,
	request: VerbRequest,
	byWord: string | undefined,
	byFlag: string | undefined,
	command: string,
): Meant | undefined {
	const { records } = context;
	const { exp: _exp, ...flags } = request.flags;
	const [word, ...more] = request.args;
	const compared = /^(?:gbench:\/\/[^/]+\/)?compare:(\d+)/.exec(
		word ?? "",
	)?.[1];
	const n =
		byWord ??
		byFlag ??
		(compared && records.comparisons.get(Number(compared))?.setup.experiment);
	if (n)
		return {
			place: Records.placeOf(records.experiments.get(Number(n))),
			request:
				byFlag && !byWord && !compared
					? {
							...request,
							flags,
							args: [`exp:${n}${word ? `/${word}` : ""}`, ...more],
						}
					: { ...request, flags },
		};
	if (word && !SHOWN.test(word)) return undefined;
	const open = records.experiments.open();
	if (open.length > 1)
		return { asks: whichOf(context, "show", open, command, !word) };
	return {
		place: Records.placeOf(open[0] ?? records.experiments.current()),
		request,
	};
}

/** The place `start` opens its file in: where it is open already; beside the others when asked and one is open. */
function placeToStart(
	{ records, folder }: VerbContext<Records>,
	{ args: [given = ""], typed = given, flags }: VerbRequest,
): string {
	const paths = [resolve(folder, given), resolve(folder, typed)];
	const open = records.experiments.open();
	const its = open.find(({ setup }) => paths.includes(setup.file.path));
	if (its) return Records.placeOf(its);
	const isTaken =
		open.some((each) => !Records.placeOf(each)) ||
		Work.isUnderway(Records.inPlace(records, ""));
	return flags.beside === true && isTaken
		? Records.placeOfFile(paths[0] as string)
		: "";
}

/** One that ended, another open since in its place, takes no version, no case and no judge. */
function notOpen(
	context: VerbContext<Records>,
	verb: VerbName,
	n: number,
	experiment: ExperimentRecord | undefined,
): Meant | undefined {
	const { records } = context;
	if (!experiment)
		return { asks: refused(context, verb, `no exp:${n}`, ["gbench show"]) };
	const here = records.experiments.current(Records.placeOf(experiment));
	return here?.n === n
		? undefined
		: {
				asks: refused(
					context,
					verb,
					`exp:${n} ended; exp:${here?.n} is the one open in its place`,
					[gbenchLine("show", `exp:${n}`)],
				),
			};
}

/** Which of those open: where each stands, and the same line for each. */
function whichOf(
	context: VerbContext<Records>,
	verb: VerbName,
	open: readonly ExperimentRecord[],
	command: string,
	isRead = false,
): VerbAnswer {
	const text = [
		`${open.length} experiments are open${isRead ? "" : ": say which with --exp"}`,
		...open.map((each) => {
			const its = Records.forExperiment(context.records, each);
			const { words } = Overview.stageIn(its, each);
			return `  exp:${each.n} ${versionNumbersOf(its, each).shown(words)}: ${each.question}`;
		}),
	].join("\n");
	const next = open.map(({ n }) =>
		command.replace(/^gbench \w+/, `$& --exp ${n}`),
	);
	return isRead
		? answerOf(context, verb, text, next, EXIT.done)
		: refused(context, verb, text, next);
}
