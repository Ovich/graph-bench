// The known-answer test (`gbench judge --test`): a copy of a judge file, an output in it edited so that the right answer is
// beyond doubt, judged by the panel like any other and compared with that answer. It says whether a criterion's words
// hold. It is no judgment: it stands apart from the comparisons, and no result counts it.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Compare } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { askPanel, panelPlaceOf } from "./panel-place";
import { Work } from "./work";

/** One edit: what was answered of it, beside what had to be. */
interface KnownAnswer {
	item: string;
	/** `B`, `no`, or `not A`. */
	right: string;
	said?: string;
	why?: string;
}

/** A test, as the records keep it beside its experiment. */
export interface KnownAnswerTest {
	criterion: string;
	/** Its judge file, under the judges' folder. */
	path: string;
	at: string;
	answers: KnownAnswer[];
}

const keyOf = (experiment: number) => `known_answers:${experiment}`;

/** The tests of an experiment, oldest first. */
export const knownAnswerTests = (
	{ meta }: Pick<Records, "meta">,
	experiment: number,
): KnownAnswerTest[] => JSON.parse(meta.get(keyOf(experiment)) || "[]");

/** Gone with their experiment. */
export const forgetKnownAnswers = (
	{ meta }: Pick<Records, "meta">,
	experiment: number,
): void => meta.set(keyOf(experiment), "");

const kept = (
	records: Records,
	experiment: number,
	tests: readonly KnownAnswerTest[],
) => records.meta.set(keyOf(experiment), JSON.stringify(tests));

/** Its judge is told nothing of a test, the folder's name among it. */
export const knownAnswersFolder = (
	project: { recordsFolder: string },
	experiment: number,
): string => join(Compare.judgesFolder(project), `exp-${experiment}`);

const answersOf = (path: string) => path.replace(/\.txt$/, ".jsonl");

const isOver = ({ answers }: KnownAnswerTest): boolean =>
	answers.every(({ said }) => said !== undefined);

/** The files of an experiment's tests its judges have not answered yet. */
export const knownAnswersToJudge = (
	records: Records,
	experiment: number,
): string[] =>
	heardIn(records, experiment)
		.filter((test) => !isOver(test))
		.map(({ path }) => path);

/** The tests, what their judges wrote since read in. */
function heardIn(records: Records, experiment: number): KnownAnswerTest[] {
	const tests = knownAnswerTests(records, experiment);
	const handed = Work.handed(records);
	let isNew = false;
	for (const test of tests) {
		// an answer the panel was not asked for is nobody's
		if (isOver(test) || !handed.has(test.path)) continue;
		if (!existsSync(answersOf(test.path))) continue;
		const said = new Map(
			readFileSync(answersOf(test.path), "utf8").split("\n").flatMap(saidIn),
		);
		for (const answer of test.answers) {
			const its = said.get(answer.item);
			if (!its || answer.said !== undefined) continue;
			Object.assign(answer, its);
			isNew = true;
		}
	}
	if (isNew) kept(records, experiment, tests);
	return tests;
}

/** One line a judge wrote; none while half of it is there, or read partly. */
function saidIn(line: string): [string, { said: string; why: string }][] {
	try {
		const said = JSON.parse(line) as Record<string, unknown>;
		const answer = said.pick ?? said.answer ?? said.grade;
		return said.read === "whole" && answer !== undefined
			? [
					[
						String(said.pair ?? said.reply),
						{ said: String(answer), why: String(said.why ?? "") },
					],
				]
			: [];
	} catch {
		return [];
	}
}

const NOT = /^not\s+/i;
export const isCaught = ({ right, said }: KnownAnswer): boolean => {
	const same =
		said?.toLowerCase() === right.replace(NOT, "").trim().toLowerCase();
	return said !== undefined && same !== NOT.test(right);
};

/** What a file is judged by, and the answers it may be given. */
function readJudgeFile(text: string) {
	const criterion = /^criterion: ([^:\n]+)/m.exec(text)?.[1]?.trim();
	const items = [...text.matchAll(/^([pr]-[0-9a-f]{8})\r?$/gm)].map(
		([, item = ""]) => item,
	);
	const line = /^\{"(?:pair|reply)".*$/m.exec(text)?.[0] ?? "";
	const may = line.includes('"pick"')
		? ["a", "b", "tie"]
		: line.includes('"grade"')
			? ["1", "2", "3", "4", "5"]
			: ["yes", "no"];
	return criterion && items.length && line
		? { criterion, items, may }
		: undefined;
}

/** `p-1a2b3c4d=B, p-5e6f7a8b=not A`. */
const rightIn = (typed: string): KnownAnswer[] =>
	typed
		.split(",")
		.map((each) => each.trim())
		.filter(Boolean)
		.map((each) => {
			const [item = "", ...right] = each.split("=");
			return { item: item.trim(), right: right.join("=").trim() };
		});

/** How long one line waits for its judge before it says to type it again. */
const WAIT_MS = 90_000;
const TELL_PANEL_EVERY_MS = 10_000;

export async function knownAnswerTest(
	context: VerbContext<Records>,
	{ flags }: Pick<VerbRequest, "flags">,
	{ waitMs = WAIT_MS, pollMs = 500 } = {},
): Promise<VerbAnswer> {
	const { records } = context;
	const no = (text: string) =>
		refused(context, "judge", text, ["gbench judge --help"]);
	const experiment = records.experiments.running();
	if (!experiment)
		return no(
			"no experiment is open: a known-answer test is of a judge file it drew",
		);
	const typed = String(flags.test);
	const from = resolve(context.callerFolder ?? context.folder, typed);
	if (!existsSync(from)) return no(`no file ${typed}`);
	const text = readFileSync(from, "utf8").replaceAll("\r\n", "\n");
	const file = readJudgeFile(text);
	if (!file)
		return no(
			`${typed} is no judge file: copy one that gbench try drew, and edit an output in the copy`,
		);
	// its other parts would be read where they are, unedited
	if (/\.part-\d+-of-\d+\.txt/.test(text))
		return no(
			`${typed} is a judge file in several parts: copy one that is whole in one file`,
		);
	const answers = rightIn(typeof flags.right === "string" ? flags.right : "");
	const wrong = answers.find(
		({ item, right }) =>
			!file.items.includes(item) ||
			!file.may.includes(right.replace(NOT, "").toLowerCase()),
	);
	if (!answers.length || wrong)
		return no(
			`${wrong ? `"${wrong.item}=${wrong.right}" names no answer of this file` : "the right answers are missing"}: --right '${file.items[0]}=${file.may[0] === "a" ? "B" : file.may[0]}', one for each output you edited, commas between; its answers are ${file.may.join(", ").replace("a, b", "A, B")}, or not one of them ("not A")`,
		);

	const line = gbenchLine(
		"judge",
		"--exp",
		String(experiment.n),
		"--test",
		typed,
		"--right",
		`'${answers.map(({ item, right }) => `${item}=${right}`).join(", ")}'`,
	);
	// the same copy asked again is the same test: its line joins it
	const name = createHash("sha256")
		.update(JSON.stringify([text, answers]))
		.digest("hex")
		.slice(0, 12);
	const path = join(
		knownAnswersFolder(records.project, experiment.n),
		`${name}.txt`,
	);
	const own = () =>
		heardIn(records, experiment.n).find((each) => each.path === path);
	if (!own()) {
		mkdirSync(knownAnswersFolder(records.project, experiment.n), {
			recursive: true,
		});
		writeFileSync(
			path,
			// where its answers go is the panel's to write, whatever the copy says
			text.replace(/^.*\.jsonl$/m, () => answersOf(path)),
		);
		kept(records, experiment.n, [
			...knownAnswerTests(records, experiment.n),
			{
				criterion: file.criterion,
				path,
				at: context.clock().toISOString(),
				answers,
			},
		]);
	}

	const began = Date.now();
	let toldAt = 0;
	for (;;) {
		const test = own();
		if (!test || isOver(test)) return answered(context, experiment.n, test);
		if (Compare.isGivenUp(path, Work.handed(records), Date.now()))
			return answerOf(
				context,
				"judge",
				`not tested: three judges gave no answer that can be read of ${path}`,
				["gbench show"],
				EXIT.failed,
			);
		const stopped = Work.panelStoppedWhy(records, began);
		if (stopped)
			return answerOf(
				context,
				"judge",
				`not tested: ${stopped}`,
				[line],
				EXIT.noProgress,
			);
		if (Date.now() - began >= waitMs)
			return answerOf(
				context,
				"judge",
				"with the judging panel: the same line again",
				[line],
				EXIT.stillRunning,
			);
		if (Date.now() - toldAt > TELL_PANEL_EVERY_MS) {
			toldAt = Date.now();
			await askPanel(panelPlaceOf(records.project), {
				ask: "judge",
				n: experiment.n,
			});
		}
		await Bun.sleep(pollMs);
	}
}

function answered(
	context: VerbContext<Records>,
	n: number,
	test: KnownAnswerTest | undefined,
): VerbAnswer {
	const answers = test?.answers ?? [];
	const caught = answers.filter(isCaught).length;
	return answerOf(
		context,
		"judge",
		[
			`known-answer test of "${test?.criterion}": ${caught} of ${plural(answers.length, "right answer")} given`,
			...answers.map(
				(each) =>
					`  ${isCaught(each) ? "right" : "MISSED"}  ${each.item}: had to be ${each.right}, the judge said ${each.said}: ${each.why}`,
			),
			...(caught < answers.length
				? [
						"a miss: suspect your own edit first, then what the judge is shown, then the criterion's words",
					]
				: []),
			"it tells whether the criterion's words hold; it is no judgment, and no result counts it",
		].join("\n"),
		[gbenchLine("show", `exp:${n}`)],
		EXIT.done,
		{ test },
	);
}
