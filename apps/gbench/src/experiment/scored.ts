// A version scored: the comparisons its verdict rests on drawn, then their judges waited for. It ends without them when
// nobody takes the files, or no answer comes any more; the same line goes on from there.
import { EXIT } from "@graph-bench/contracts";
import { Compare, type JudgedExperiment, type Sides } from "../compare";
import { benchHomeOf, isOwnHome } from "../lib/bench-home";
import { invokedCommand } from "../lib/command-lines";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import type { ComparisonRecord, Records } from "../records";
import { ASKED_LATELY_MS, noteStep } from "./now-doing";
import { askPanel, panelPlaceOf } from "./panel-place";
import { whatChanged } from "./rubric-history";
import { goneText } from "./sent-by-version";
import { Stopped } from "./stopped";
import { whoReadsWhat } from "./who-reads-what";
import { Work } from "./work";

/**
 * T72: the judging panel's line in the environment this bench runs in: the bench as the agent invoked it (`gbench-dev`,
 * `npx -y graph-bench@…`), and its home where it is not the person's, which a fresh agent's shell would not have.
 */
function judgingAgentLine(): string {
	const home = benchHomeOf();
	return `${invokedCommand()} judge --panel${isOwnHome(home) ? "" : `, with GBENCH_HOME=${home} in its environment`}`;
}

/** T85, T116c: said once at the start of every line that judges (try, finish), as the agent launches it beside. */
export const judgingAgentBeside = (): string =>
	`  judged by the project's judging panel, started with this line`;

/**
 * C3-2-10: judge files asked for and never answered: what may be behind it, said by the line and `gbench judge` alike (and
 * so by the page's halt words, which show the line's cause), with the judging panel's line.
 */
export function judgesUnheardWhy(records: Records): string {
	const why = Work.panelStoppedWhy(records);
	if (why) return why;
	const home = benchHomeOf();
	const command = `${isOwnHome(home) ? "" : `GBENCH_HOME=${home} `}${invokedCommand()} judge --panel`;
	return `the judging panel may have ended, or can't launch judges; start it again: \`${command}\``;
}

export interface JudgesWait {
	pollMs: number;
	/** No `gbench judge` asked for so long while files wait untaken: no judging panel is there (CLI decision 7). */
	takenMs: number;
	/** No answer came for so long. */
	answerMs: number;
}

const JUDGES_WAIT: JudgesWait = {
	pollMs: 1_000,
	takenMs: 60_000,
	answerMs: 25 * 60_000,
};

/**
 * V5-5: the kept replays a change of the questions has judged again, by what changed, one line each: the one
 * count try and finish say as they draw them again.
 */
function reaskedLines(
	{ records }: { records: Records },
	experiment: JudgedExperiment,
	asked: readonly Sides[],
): string[] {
	const byWhat = new Map<
		string,
		{ asked: Set<string>; of: Set<string>; names: Set<string> }
	>();
	for (const each of asked)
		for (const { was, now, replays } of Compare.notCountedNow(
			{ records },
			experiment,
			each,
		)) {
			const what = Bun.deepEquals(JSON.parse(JSON.stringify(now)), was)
				? "judged before whole reads"
				: whatChanged(was, now);
			const told = byWhat.get(what) ?? {
				asked: new Set(),
				of: new Set(),
				names: new Set(),
			};
			// a replay is another beside another version
			for (const which of ["asked", "of"] as const)
				for (const replay of replays[which])
					told[which].add(`${each.a}/${each.b}\n${replay}`);
			told.names.add(now.name);
			byWhat.set(what, told);
		}
	return [...byWhat].map(
		([what, { asked: again, of, names }]) =>
			// C3-8: in plain words, the new replays said apart
			`${what}: ${again.size} of ${plural(of.size, "replay")} judged again${again.size < of.size ? " (the rest unchanged)" : ""}; no new replays (${[...names].join(", ")})`,
	);
}

/** The comparisons asked, drawn as the samples are now and judged whole. */
export async function scored(
	{
		records,
		say,
		notes,
	}: Pick<VerbContext<Records>, "records" | "say" | "notes">,
	experiment: JudgedExperiment,
	asked: readonly Sides[],
	againLine: string,
	wait?: JudgesWait,
): Promise<ComparisonRecord[]> {
	Work.goesOn();
	const reasked = reaskedLines({ records }, experiment, asked);
	const isFirstOfRubric = !records.comparisons
		.of(experiment.n)
		.some(
			(each) =>
				each.setup.rubric === experiment.rubric &&
				judgeFileOf(each) !== undefined,
		);
	const drawn = asked.map((each) =>
		Compare.drawn({ records }, experiment, each),
	);
	// T49, T55: said once, by the line that draws them again
	notes?.push(...reasked);
	for (const text of drawn.flatMap(unreadTexts)) say?.(`  ${text}`);
	for (const each of drawn) {
		const gone = goneText(records, each);
		if (gone) say?.(`  ⚠ ${gone}`);
	}
	const { setup } = drawn.findLast(judgeFileOf) ?? {};
	const reads =
		setup &&
		whoReadsWhat(setup.criteria, {
			common: records.experiments.get(experiment.n)?.setup.file.read.read,
			readTexts: setup.readTexts,
		});
	if (reads) say?.(`  ${reads}`);
	const file = isFirstOfRubric
		? drawn.map(judgeFileOf).findLast((path) => path !== undefined)
		: undefined;
	if (file)
		Work.tells(
			records,
			`  read one judge file whole before you believe a result: ${file}: is it what the person would have in hand, nothing missing, nothing extra? Its judge answers it, not you`,
		);
	return await judged({ records, notes }, drawn, againLine, wait);
}

/** One of the files its draw wrote for judges; none where checks, or answers kept, gave them all. */
const judgeFileOf = ({ setup }: ComparisonRecord): string | undefined =>
	setup.files.find(({ reused }) => !reused)?.path;

/** Files still free so long after the panel was told: it is told again, one started since among it. */
const TOLD_AGAIN_MS = 10_000;

/** Comparisons drawn already, once their judges were all heard, or the files left given up: then on what is in. */
export async function judged(
	{ records, notes }: Pick<VerbContext<Records>, "records" | "notes">,
	drawn: ComparisonRecord[],
	againLine: string,
	wait: JudgesWait = JUDGES_WAIT,
): Promise<ComparisonRecord[]> {
	Work.judgesFor(
		records,
		drawn.map(({ n }) => n),
	);
	const name = drawn.at(-1)?.setup.b;
	const its = drawn[0] && {
		n: drawn[0].setup.experiment,
		versions: drawn.map(({ setup }) => setup.b),
	};
	const handed = Work.handed(records);
	// given up in an earlier line that said so: this one asks anew
	const saidBefore = [...handed].filter(([, { isSaid }]) => isSaid);
	for (const [path] of saidBefore) handed.delete(path);
	if (saidBefore.length) Work.keepHanded(records);
	let toldAt = 0;
	let left = Number.POSITIVE_INFINITY;
	let movedAt = performance.now();
	// a judging panel is there while it asks for files or its answers come in
	let heardAt = Date.now();
	for (;;) {
		const files = drawn.flatMap((record) =>
			Compare.waitingFiles(records, record),
		);
		if (!files.length) {
			// all answered between two looks: they were judged all the same
			if (its && Number.isFinite(left)) noteStep(records, "judging", its);
			return drawn;
		}
		if (
			its &&
			Date.now() - toldAt > TOLD_AGAIN_MS &&
			files.some(
				({ path }) => Compare.isFree(path, handed, Date.now()) || !toldAt,
			)
		) {
			toldAt = Date.now();
			const says = await askPanel(panelPlaceOf(records.project), {
				ask: "judge",
				n: its.n,
			});
			// a judge said to have one had it from a panel that is gone
			if (says?.isNew) {
				Compare.handBack(
					files.map(({ path }) => path),
					handed,
					Date.now(),
				);
				Work.keepHanded(records);
			}
		}
		const given = files.filter(({ path }) =>
			Compare.isGivenUp(path, handed, Date.now()),
		);
		if (given.length === files.length) {
			for (const { path } of given)
				handed.set(path, {
					...(handed.get(path) ?? { at: 0, times: 0 }),
					isSaid: true,
				});
			Work.keepHanded(records);
			notes?.push(
				`${givenUpText(given.map(({ path }) => path))}. Read on the answers there are; ${againLine} hands them to three more`,
			);
			return drawn;
		}
		const answersLeft = files.reduce((sum, each) => sum + each.left, 0);
		if (answersLeft < left) {
			left = answersLeft;
			movedAt = performance.now();
			heardAt = Date.now();
		}
		Work.says(records, `${name}: ${plural(files.length, "file")} to judge`);
		const stoppedWhy = Work.panelStoppedWhy(records);
		if (stoppedWhy)
			throw new Stopped(
				`${plural(files.length, "file")} not judged, no result to read yet: ${stoppedWhy}. The same line goes on from there, what is judged kept`,
				[againLine],
				EXIT.noProgress,
			);
		const now = Date.now();
		const isTaken = files.some(({ path }) => Compare.isOut(path, handed, now));
		const askedAt = Work.judgeAskedAt(records);
		if (its)
			noteStep(
				records,
				isTaken || Work.isJudgeInLoop(records, ASKED_LATELY_MS)
					? "judging"
					: "waiting for a judge",
				its,
			);
		// C3-4: one that asked during this line is there, only busy (its judges of an earlier set coming back): the answer wait;
		// J-1: so is one still in its loop since an earlier line, never told nothing was left
		const isHeardInLine =
			askedAt >= (Work.began(records)?.at ?? now) ||
			Work.isJudgeInLoop(records, wait.answerMs);
		const absentMostMs = isHeardInLine ? wait.answerMs : wait.takenMs;
		if (!isTaken && now - Math.max(heardAt, askedAt) > absentMostMs)
			throw new Stopped(
				`${plural(files.length, "file")} to judge and no judging panel asked for them in ${durationText(absentMostMs)}`,
				[againLine, `the judging panel, started again: ${judgingAgentLine()}`],
				EXIT.noProgress,
			);
		if (isTaken && performance.now() - movedAt > wait.answerMs)
			throw new Stopped(
				`${plural(files.length, "file")} taken and not answered for ${Math.round(wait.answerMs / 60_000)} minutes: ${judgesUnheardWhy(records)}; then the same line`,
				[againLine],
				EXIT.stillRunning,
			);
		await Promise.race([Bun.sleep(wait.pollMs), Work.whenLeft()]);
		Work.goesOn();
	}
}

/** `60 s` under two minutes, `25 min` from there. */
const durationText = (ms: number): string =>
	ms < 120_000
		? `${Math.round(ms / 1000)} s`
		: `${Math.round(ms / 60_000)} min`;

/** A line's stop on judge files no agent asked for or answered (the two `judged` throws): over once none waits (SH3-3, V5-1). */
export const isJudgesStop = (cause: string): boolean =>
	/files? (not judged, no result|to judge and no judging (?:panel|agent) asked|taken and not answered)/.test(
		cause,
	);

/** The judge files nobody answered, by name. */
export const givenUpText = (paths: readonly string[]): string =>
	`${plural(paths.length, "judge file")} given up, each handed to three judges with no answer that can be read: ${paths.join(", ")}`;

/**
 * `kind, facts: nothing to read on 15 of 18 replays of v2 against original, left out: no draft`, for questions half their pairs
 * give nothing; one with no verdict at all says why in its place in the answer.
 */
export function unreadTexts({ setup }: ComparisonRecord): string[] {
	const { a, b, pairs, leftOut } = setup;
	const said = [...Map.groupBy(leftOut, (each) => each.reading)].flatMap(
		([question, held]) => {
			const out = new Set(held.map((each) => each.sample));
			const lost = pairs.filter((pair) => out.has(pair.a) || out.has(pair.b));
			const why = [...new Set(held.map((each) => each.why))].slice(0, 2);
			return lost.length * 2 >= pairs.length
				? [
						{
							question,
							text: `nothing to read on ${lost.length} of ${plural(pairs.length, "replay")} of ${b} against ${a === b ? "itself" : a}, left out: ${why.join("; ")}`,
						},
					]
				: [];
		},
	);
	return [...Map.groupBy(said, ({ text }) => text)].map(
		([text, held]) =>
			`${held.map(({ question }) => question).join(", ")}: ${text}`,
	);
}

/** How far the judges agree with themselves on the original: shown the other way round, or asked twice. */
export function judgesLines(records: Records, n: number): string[] {
	const said = (Compare.stateOf(records, n)?.verdicts ?? []).flatMap(
		({ reading, selfCheck }) => {
			const agreement = selfCheck?.agreement;
			if (!agreement?.of) return [];
			const { count, of, same, opposite } = agreement;
			const ties = opposite === undefined ? 0 : of - count - opposite;
			return [
				[
					`${reading} ${count} of ${of}`,
					same !== undefined && ` within a point, ${same} the same grade`,
					ties > 0 && `, ${ties} a tie against a choice`,
					selfCheck?.state === "fails" &&
						" (they contradict themselves: word it anew)",
				]
					.filter(Boolean)
					.join(""),
			];
		},
	);
	return said.length
		? [`  the judges agree with themselves: ${said.join(" · ")}`]
		: [];
}
