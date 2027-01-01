// `gbench try <version> --stop`: a version started too soon stops, and the experiment stands as if it had never been tried.
// Out of the experiment's versions it is what a look is (`try --only`): its replays kept, counted in nothing but what was
// spent. Its number stays its own: what was said of v3 is never read of another. One a judge's result stands on stays: a result is not undone.
import { EXIT, REPLAYS, type VerbAnswer } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import {
	type ExperimentRecord,
	type ExperimentSetup,
	numberedIn,
	type Records,
	type VersionRecord,
} from "../records";
import { VersionRefused, Versions } from "../versions";
import { Halts } from "./halts";
import { originalIn } from "./reading/experiment-state";
import { wantedOf } from "./reading/waves";
import { headOf, type VersionAsked } from "./trying";
import { Work } from "./work";

const STANDS = "gbench show";

export function versionStopped(
	context: VerbContext<Records>,
	typed: string,
	asked: { version: () => VersionAsked },
): VerbAnswer {
	const { records } = context;
	const experiment = records.experiments.running();
	if (!experiment)
		return refused(context, "try", "no experiment is open: nothing to stop", [
			STANDS,
		]);
	let named: VersionAsked;
	try {
		named = asked.version();
	} catch (error) {
		if (!(error instanceof VersionRefused)) throw error;
		return refused(context, "try", error.message, [STANDS]);
	}
	const version = recordOf(records, named);
	const isAtWork = Work.isLineOf(records, version ?? named);
	const isTried =
		version !== undefined && experiment.setup.versions.includes(version.name);
	if (!isAtWork && !isTried)
		return refused(
			context,
			"try",
			`nothing to stop: ${typed} is not at work and counts in nothing`,
			[STANDS],
		);
	if (!version) {
		Work.stop(records);
		return answerOf(
			context,
			"try",
			"stopped before its first replay: nothing was sent, no version was made",
			[STANDS],
			EXIT.done,
			{ stopped: true },
		);
	}
	const { name } = version;
	const stays = isTried ? whyItStays(records, experiment, version) : undefined;
	if (stays && !isAtWork)
		return refused(
			context,
			"try",
			`nothing to stop: ${name} is not at work, and ${stays}`,
			[STANDS],
		);
	const out = Work.outNow(records).filter(
		(each) => each.n === experiment.n && each.version === name,
	).length;
	// of the cases on the list, as the page counts them
	const kept = records.experiments
		.held(experiment.n)
		.filter((each) => each.version === name).length;
	if (isAtWork) Work.stop(records);
	if (isTried && !stays)
		records.experiments.setup(
			experiment.n,
			withoutIt(records, experiment, name),
		);
	return answerOf(
		context,
		"try",
		[
			`${headOf(version)} · stopped, nothing more is sent`,
			...(kept || out
				? [
						`  ${plural(kept, "replay")} kept${out ? `, ${out} more still coming back` : ""}: what they cost stays counted`,
					]
				: []),
			stays
				? `  ${stays}; ${gbenchLine("try", name)} goes on`
				: `  it counts in nothing, as if never tried: the next version tried has the next number and starts at 0 replays; ${gbenchLine("try", name)} takes this one up again`,
		].join("\n"),
		[STANDS],
		EXIT.done,
		{ stopped: true, version: name, isCounted: stays !== undefined },
	);
}

const recordOf = (
	records: Records,
	asked: VersionAsked,
): VersionRecord | undefined =>
	"name" in asked
		? records.versions.get(asked.name)
		: records.versions
				.list()
				.find((each) => Versions.isSameCommit(each.commit, asked.commit));

/**
 * The experiment with those left for another as `--stop` leaves them: no judge was asked of them, and a line went on to
 * another version, `next`, or, none given, to one tried after them. One whose server or line failed says why in its row.
 */
export function leftBehind(
	records: Records,
	experiment: ExperimentRecord,
	next?: { name: string; against?: string | undefined },
): ExperimentRecord {
	const { n } = experiment;
	const drawn = new Set(records.comparisons.of(n).map(({ setup }) => setup.b));
	const left = experiment.setup.versions.filter((name, at, all) => {
		const version = records.versions.get(name);
		return (
			version &&
			(next
				? name !== next.name && name !== next.against
				: at < all.length - 1) &&
			!drawn.has(name) &&
			!Halts.stopOf(records, n, name) &&
			!Work.isOn(records, name) &&
			whyItStays(records, experiment, version) === undefined
		);
	});
	return left.reduce((now, name) => {
		records.experiments.setup(n, withoutIt(records, now, name));
		return records.experiments.get(n) as ExperimentRecord;
	}, experiment);
}

/** Why a version stopped still counts; undefined for one started too soon, which counts no more. */
function whyItStays(
	records: Records,
	{ n, setup }: ExperimentRecord,
	{ name, original }: VersionRecord,
): string | undefined {
	if (original) return "the others are measured from it: it stays";
	const isJudged = records.comparisons
		.of(n)
		.some(
			(each) =>
				each.setup.b === name && !Compare.waitingFiles(records, each).length,
		);
	if (isJudged) return "it is judged: its result stays";
	if (Object.values(setup.asked ?? {}).some(({ against }) => against === name))
		return "another version is judged against it: it stays";
	return undefined;
}

/** The setup as if it had never been tried; the original keeps as its own the replays it was sent for it. */
function withoutIt(
	records: Records,
	{ n, setup }: ExperimentRecord,
	version: string,
): ExperimentSetup {
	const { [version]: its = { waves: [] }, ...asked } = setup.asked ?? {};
	const without: ExperimentSetup = {
		...setup,
		versions: setup.versions.filter((name) => name !== version),
		numbered: numberedIn({ setup }),
		stopped: { ...setup.stopped, [version]: its },
		asked,
	};
	const original = originalIn(records, { setup });
	const wanted = wantedOf(without, original);
	const of = wantedOf(setup, original);
	const had = new Map<string, number>();
	for (const each of [
		...records.experiments.heldEver(n),
		...Work.outNow(records).filter((out) => out.n === n),
	])
		if (each.version === original)
			had.set(each.caseName, (had.get(each.caseName) ?? 0) + 1);
	const cases = [...of.keys()].filter(
		(name) => had.has(name) && !wanted.has(name),
	);
	if (!cases.length) return without;
	return {
		...without,
		asked: {
			...asked,
			[original]: {
				...asked[original],
				waves: [
					...(asked[original]?.waves ?? []),
					{
						at: new Date().toISOString(),
						cases,
						replays: Math.min(
							REPLAYS,
							...cases.map((name) => had.get(name) ?? REPLAYS),
						),
					},
				],
			},
		},
	};
}
