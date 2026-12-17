// `gbench confirm <version> [--samples N]` (the compare spec §3, "A keep is to be confirmed"), the one way to confirm a
// keep: new samples of the kept version and of what it was kept over, on every case, the tuning set and the test set
// together, then one blind comparison under the rubric and guardrails in force. It records, decides nothing: delivery
// stays the person's.
import { EXIT, keepWords, type VerbAnswer } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { evidenceLine } from "./compare-numbers";
import { compareVerb } from "./compare-verb";

/** Samples a case, each side, when neither the flag nor the mandate says. */
export const CONFIRM_SAMPLES = 5;

/** The tags or labs an experiment's cases are named by, the tuning set's and the test set's. */
const casesNamed = (experiment: ExperimentRecord): string[] =>
	[experiment.mandate.cases?.of, experiment.mandate.cases?.testOf].flatMap(
		(each) => (each ? [each] : []),
	);

/** The labs a name holds: a tag's, or the one lab. */
const labsOf = (records: Records, name: string): string[] => {
	const tag = /^tag:(.+)$/.exec(name)?.[1];
	return tag ? records.labs.tagged(tag).map((lab) => lab.name) : [name];
};

export const confirmVerb: VerbHandler<Records> = async (context, request) => {
	const named = request.args[0]?.trim();
	if (!named)
		return refused(context, "confirm", "confirm needs the kept version", [
			"gbench confirm v12 [--samples 5]",
		]);
	const samplesFlag = request.flags.samples;
	const running = context.records.experiments.current();
	const open = running?.state === "agreed" ? running : undefined;
	// an ended experiment that kept it reopens: confirming is more of it, as it was
	const ended = open
		? undefined
		: context.records.experiments
				.list()
				.filter((each) => each.state === "ended")
				.findLast((each) =>
					[...Experiment.versions(context, each).values()].some(
						(version) =>
							(version.label === named || version.address === named) &&
							Experiment.keeps(context, each, version.key).length,
					),
				);
	if (!open && !ended)
		return refused(
			context,
			"confirm",
			`${named} is kept in no experiment, running or ended`,
			["gbench show '@exp'"],
		);
	const reopenedText = ended
		? (Experiment.reopen(context, String(ended.id)).text ?? "")
		: undefined;
	const experiment = (open ??
		context.records.experiments.get(ended?.id ?? 0)) as ExperimentRecord;
	const versions = Experiment.versions(context, experiment);
	const kept = [...versions.values()].find(
		(version) => version.label === named || version.address === named,
	);
	if (!kept || !Experiment.keeps(context, experiment, kept.key).length)
		return refused(
			context,
			"confirm",
			`${named} is not kept in exp:${experiment.id}: only a keep is confirmed`,
			["gbench show '@exp'"],
		);
	const samples =
		samplesFlag !== undefined
			? Number(samplesFlag)
			: (experiment.mandate.confirm?.samples ?? CONFIRM_SAMPLES);
	if (!Number.isInteger(samples) || samples < 1 || samples > 20)
		return refused(context, "confirm", "--samples: 1 to 20 a case", [
			`gbench confirm ${kept.address} --samples ${CONFIRM_SAMPLES}`,
		]);
	const confirmation = Experiment.confirmation(context, experiment, kept.key);
	const again = request.flags.again === true;
	const against = Experiment.measuredFrom(context, experiment, kept.key);
	const other = versions.get(against);
	const sides = [kept, ...(other ? [other] : [])];
	// short names: the version's why is said once, by its own show (v2-F10)
	const head = `confirm ${kept.address} against ${other?.address ?? against}`;
	// while the confirm is open, its line is the way back to its comparison, never compare (v2-F15)
	const confirmLine = gbenchLine(
		"confirm",
		kept.address,
		...(samplesFlag === undefined ? [] : ["--samples", `${samples}`]),
	);
	const backToConfirm = (next: string[]) => [
		...new Set(
			next.map((line) => (line.startsWith("gbench compare") ? confirmLine : line)),
		),
	];
	// its own comparison, with the judges or read: run again, it says that comparison's result and draws nothing
	if (confirmation?.open !== undefined && !again) {
		const read = await compareVerb(context, {
			...request,
			verb: "compare",
			args: sides.map((side) => side.address),
			flags: {},
		} as typeof request);
		return {
			...read,
			next: backToConfirm(read.next),
			text: [
				...(reopenedText ? [reopenedText] : []),
				`${head}: compare:${confirmation.open}`,
				read.text,
			].join("\n"),
		} satisfies VerbAnswer;
	}
	const spent = Experiment.spent(context, experiment, kept.key, against);
	const labs = casesNamed(experiment).flatMap((name) =>
		labsOf(context.records, name),
	);
	// the newest comparison of the two: after --again, only samples sent since count, both sides drawn anew (v2-F3)
	const newest = context.records.comparisons
		.of(experiment.id)
		.filter(
			(each) =>
				(each.a === kept.key && each.b === against) ||
				(each.a === against && each.b === kept.key),
		)
		.map((each) => Date.parse(each.at))
		.at(-1);
	// the new samples a side holds on a lab: answered, read by no comparison of the two, nor by a keep
	const freshOn = (key: string, lab: string, since?: number): number => {
		const version = versions.get(key);
		const request = version?.cases.get(version.caseOfLab.get(lab) ?? "")?.name;
		return request
			? context.records.tries
					.ofVariant(request)
					.filter(
						(each) =>
							each.kind === "try" &&
							each.status === "answered" &&
							!spent.has(`v:${request}/t:${each.n}`) &&
							(since === undefined || (each.sentMs ?? 0) > since),
					).length
			: 0;
	};
	// both sides drawn on every case since the newest comparison: an --again's draws, compared on the next run (v2-F3)
	const drawnSince =
		newest !== undefined &&
		sides.every((side) =>
			labs.every((lab) => freshOn(side.key, lab, newest) >= samples),
		);
	const redo = again || drawnSince;
	const since = redo ? newest : undefined;
	if (confirmation && confirmation.state !== "waiting" && !redo)
		return {
			...answerOf(
				context,
				"confirm",
				[
					...(reopenedText ? [reopenedText] : []),
					keepWords(kept.label, confirmation),
					...(confirmation.evidence
						? [evidenceLine(confirmation.evidence, confirmation.targets)]
						: []),
				].join("\n"),
				["gbench show '@exp'"],
				EXIT.done,
			),
		};
	const lacking = sides.filter((side) =>
		labs.some((lab) => freshOn(side.key, lab, since) < samples),
	);
	if (lacking.length) {
		const lines = lacking.flatMap((side) =>
			casesNamed(experiment).map((name) => {
				const tag = /^tag:(.+)$/.exec(name)?.[1];
				return gbenchLine(
					"resend",
					...(tag ? ["--tag", tag] : [name]),
					// the original named too: without --version a tag sends each lab's current variant, not the original
					"--version",
					side.address,
					"--n",
					`${samples}`,
				);
			}),
		);
		const costs = lacking.flatMap((side) =>
			[...side.cases.values()].flatMap((each) =>
				context.records.tries
					.ofVariant(each.name)
					.flatMap((one) => (one.kind === "try" ? (one.cost ?? []) : [])),
			),
		);
		const mean =
			costs.reduce((sum, cost) => sum + cost, 0) / (costs.length || 1);
		const dollars = mean * samples * labs.length * lacking.length;
		return {
			...answerOf(
				context,
				"confirm",
				[
					...(reopenedText ? [reopenedText] : []),
					`${head}: ${samples} new samples a case on all ${labs.length} cases, the tuning set and the test set, about ${moneyText(dollars)}`,
					"draw them, then run this line again: it compares them, blind, under the rubric in force",
				].join("\n"),
				[
					...lines,
					gbenchLine(
						"confirm",
						kept.address,
						"--samples",
						`${samples}`,
					),
				],
				EXIT.done,
			),
		};
	}
	const compared = await compareVerb(context, {
		...request,
		verb: "compare",
		args: sides.map((side) => side.address),
		flags: { fresh: true },
	} as typeof request);
	return {
		...compared,
		next: backToConfirm(compared.next),
		text: [
			...(reopenedText ? [reopenedText] : []),
			`${head}: ${samples} new samples a case, all cases`,
			compared.text,
		].join("\n"),
	} satisfies VerbAnswer;
};
