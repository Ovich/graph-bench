// `gbench try original --reset`: before any version is measured from it, the original starts again from nothing: what it
// has counts in nothing but what was spent, its cases may take another run, and its next replays are new.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, ExperimentSetup, Records } from "../records";
import { Halts } from "./halts";
import { originalIn } from "./reading/experiment-state";
import { wantedOf } from "./reading/waves";
import { Work } from "./work";

const STANDS = "gbench show";

/** Nothing was ever measured from the original: a version stopped was, once. */
export const isOriginalAlone = ({ versions, stopped }: ExperimentSetup) =>
	versions.length <= 1 && !Object.keys(stopped ?? {}).length;

/** Every comparison there is set aside, the replays as they are. */
export const comparisonsSetAside = (
	records: Records,
	{ n, setup }: ExperimentRecord,
): NonNullable<ExperimentSetup["startedOver"]> => ({
	replays: setup.startedOver?.replays ?? {},
	comparison: Math.max(
		setup.startedOver?.comparison ?? 0,
		...records.comparisons.of(n).map((each) => each.n),
	),
});

export function originalReset(
	context: VerbContext<Records>,
	typed: string,
): VerbAnswer {
	const { records } = context;
	const no = (why: string) => refused(context, "try", why, [STANDS]);
	const experiment = records.experiments.running();
	if (!experiment) return no("no experiment is open: nothing to reset");
	const { n, setup } = experiment;
	const original = originalIn(records, experiment);
	if (typed !== "original" && typed !== original)
		return no(
			`--reset is the original's: ${gbenchLine("try", "original", "--reset")}. A version started too soon stops: ${gbenchLine("try", typed, "--stop")}`,
		);
	const [version] = setup.versions.filter((name) => name !== original);
	if (version)
		return no(
			`${version} is measured from the original: it stays. What is not judged yet is judged by the next line as it is`,
		);
	const wanted = wantedOf(setup, original);
	const had = records.experiments.held(n).length;
	const replays = { ...setup.startedOver?.replays };
	// those still out come back later, and count no more than the others
	for (const { caseName, k } of [
		...records.experiments.heldEver(n),
		...Work.outNow(records).filter((out) => out.n === n),
	])
		replays[caseName] = Math.max(k, replays[caseName] ?? 0);
	if (Work.isLineOf(records, { name: original })) Work.stop(records);
	Halts.versionsWentThrough(records, n, [original]);
	const { replayLinesBegan: _, ...kept } = setup;
	const { [original]: _its, ...asked } = setup.asked ?? {};
	records.experiments.setup(n, {
		...kept,
		asked,
		startedOver: {
			...comparisonsSetAside(records, experiment),
			replays,
		},
	});
	return answerOf(
		context,
		"try",
		`the original is reset: ${had ? `${plural(had, "replay")} and their judging count no more, what they cost stays counted` : "it had no replay"}. Its next replays are new, and a case may take another run`,
		[
			gbenchLine(
				"try",
				"original",
				...(wanted.size
					? [
							"--cases",
							[...wanted.keys()].join(","),
							"--replays",
							String(Math.max(...wanted.values())),
						]
					: []),
			),
		],
		EXIT.done,
		{ reset: true, version: original },
	);
}
