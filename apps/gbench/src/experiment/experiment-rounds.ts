// A round (node-replay §4): `resend --tag <t> --versions original,v2 --n <k> [--through <node>] [--missing] [--dry]`, each
// case of the tag replayed k times on each version, as `exp:<n>/<case>/<version>/<k>`. Gated before any spend; the
// original's samples reused from earlier experiments while its commit is unchanged.

import {
	casesText,
	EXIT,
	type ExperimentState,
	type TaggedCases,
	tooFewText,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { Cost, capGate } from "../cost";
import { addVersionLines, gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerOf } from "../lib/verb-answers";
import type { CaseRecord, HeldSample, Records, SampleRecord } from "../records";
import {
	type AgainLine,
	noCallsWords,
	Replay,
	ReplayCrashed,
	ReplayRefused,
	type ReplayTarget,
	ReplayTooLong,
	replayHoldSeconds,
} from "../replay";
import { VersionRefused, Versions } from "../versions";
import {
	DRAFT_LINE,
	ROUND_LIMIT_S,
	ROUND_N_MOST,
	SAMPLES_AT_ONCE,
} from "./consts";
import { budgetGate, type GateRefusal, sendGate } from "./experiment-gate";
import { ExperimentRefused } from "./experiment-refused";
import { liveVersionsOf } from "./experiment-show";
import { experimentAddress, ownPrefix, stateOf } from "./experiment-state";
import type { ExperimentContext } from "./experiment-verb";

/** What a round sends through: replay/ in the product, a stand-in in a test. */
export interface RoundSender {
	check(found: CaseRecord, version: string): Promise<ReplayTarget>;
	/** Fixes the code a version's samples are of; throws once its worktree holds another. */
	holdCode?(version: string): void;
	/** Which of `names` holds the very code of `version`. */
	sameCodeAs?(version: string, names: readonly string[]): string | undefined;
	/** The round is over: the versions it checked may be given other files. */
	done?(): void;
	estimate(found: CaseRecord): number;
	/** The models its recorded calls name with no price (node-replay T14); none when it cannot tell. */
	unpricedModels?(found: CaseRecord): string[];
	replay(
		target: ReplayTarget,
		found: CaseRecord,
		id: string,
	): Promise<Omit<SampleRecord, "at">>;
}

/** One sample a round holds: replayed now under its id, or reused from another experiment. */
interface Planned {
	found: CaseRecord;
	version: string;
	k: number;
	/** A sample of another experiment, held as it is. */
	reused?: string;
}

/** How long the CLI holds a round: each version served, then the round's own bound and its last sample's run. */
export function roundHoldSeconds(flags: VerbRequest["flags"]): number {
	return replayHoldSeconds(flags) + ROUND_LIMIT_S;
}

export function replaySender(
	context: ExperimentContext,
	through: string | undefined,
	readyLimitS?: number,
	againLine?: AgainLine,
): RoundSender {
	const { records } = context;
	const at = Versions.at(context);
	const held: (() => void)[] = [];
	return {
		holdCode: (version) => Versions.holdCode(at, version),
		sameCodeAs: (version, names) => Versions.sameCodeAs(at, version, names),
		check: async (found, version) => {
			const target = await Replay.check(at, found, version, {
				...(through ? { through } : {}),
				...(readyLimitS ? { readyLimitS } : {}),
				...(againLine ? { againLine } : {}),
			});
			held.push(target.served.release);
			return target;
		},
		done: () => {
			for (const release of held) release();
		},
		estimate: (found) => Replay.estimate(records, found, through).cost,
		unpricedModels: (found) =>
			Replay.estimate(records, found, through).unpricedModels,
		replay: (target, found, id) =>
			Replay.replayOnce(target, found, {
				id,
				...(through ? { through } : {}),
				priceOf: (model, usage) => Cost.ofUsage({ records }, model, usage).cost,
				capturedOf: Replay.capturedOf(records),
			}),
	};
}

/**
 * SK-1: what a complete round offers next: the judges' self-check first (`compare original original`) while the
 * experiment has none, then the original against each version of the round, or how the next version is made.
 */
export function compareLinesAfterRound(
	records: Pick<Records, "comparisons">,
	state: Pick<ExperimentState, "n" | "versions" | "cases">,
	versions: string[],
): string[] {
	const original =
		state.versions?.find((each) => each.original)?.name ?? "original";
	const others = versions.filter((each) => each !== original);
	const compared = others.length
		? others.map((each) => gbenchLine("compare", original, each))
		: addVersionLines(state.cases?.tuning.tag);
	const selfChecked = records.comparisons
		.of(state.n)
		.some((each) => each.setup.selfCheck);
	return selfChecked
		? compared
		: [
				gbenchLine("compare", original, original),
				...(others.length ? compared : []),
			];
}

/** How a round's line starts: on the test cases it is `confirm`'s, which names them, the versions and the node itself. */
const roundWords = ({ flags }: VerbRequest, isConfirm: boolean): string[] => {
	const versions = text(flags.versions) ?? "";
	return isConfirm
		? ["confirm", versions.split(",")[1] ?? ""]
		: ["resend", "--tag", text(flags.tag) ?? "", "--versions", versions];
};

/** NEW-23: the round's own line again, its flags kept, `--through` and `--for` as the refusal says. */
export const roundAgainLine =
	(request: VerbRequest, isConfirm = false): AgainLine =>
	({ through, forS }) => {
		const { flags } = request;
		const kept = (name: string) => {
			const value = flags[name];
			return typeof value === "string" || typeof value === "number"
				? [`--${name}`, String(value)]
				: [];
		};
		return gbenchLine(
			...roundWords(request, isConfirm),
			...kept("n"),
			...(flags.missing === true && !isConfirm ? ["--missing"] : []),
			...(through && !isConfirm ? ["--through", through] : []),
			...(forS ? ["--for", String(forS)] : kept("for")),
			...(flags.dry === true ? ["--dry"] : []),
		);
	};

const text = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" && value.trim() !== "" ? value : undefined;

export async function roundVerb(
	context: ExperimentContext,
	request: VerbRequest,
	sender?: RoundSender,
	/** Asked by `confirm`: on the test cases, which no other round is. */
	isConfirm = false,
): Promise<VerbAnswer> {
	const through = text(request.flags.through);
	const readyLimitS = Number(request.flags.for);
	const sending =
		sender ??
		replaySender(
			context,
			through,
			Number.isFinite(readyLimitS) && readyLimitS > 0 ? readyLimitS : undefined,
			roundAgainLine(request, isConfirm),
		);
	try {
		return await roundAnswer(context, request, sending, isConfirm);
	} catch (error) {
		if (
			error instanceof ExperimentRefused ||
			error instanceof ReplayRefused ||
			error instanceof VersionRefused
		)
			return gateAnswer(context, {
				refused: error.message,
				next: error.next,
				exit: EXIT.refused,
			});
		throw error;
	} finally {
		sending.done?.();
	}
}

async function roundAnswer(
	context: ExperimentContext,
	request: VerbRequest,
	sender: RoundSender,
	isConfirm: boolean,
): Promise<VerbAnswer> {
	const { records } = context;
	const { flags } = request;
	const experiment = records.experiments.open();
	if (!experiment)
		throw new ExperimentRefused("a round is an experiment's: none open", [
			DRAFT_LINE,
		]);
	const state = stateOf(records, experiment);
	const closed = sendGate(state);
	if (closed) return gateAnswer(context, closed);
	const tag = text(flags.tag) ?? "";
	const versions = (text(flags.versions) ?? "")
		.split(",")
		.map((each) => each.trim())
		.filter(Boolean);
	const n = flags.n === undefined ? 3 : Number(flags.n);
	const through = text(flags.through);
	refuseOutOfExperiment(state, tag, versions, n, isConfirm);
	// the person's words on --missing: failures of these versions are sent again, the old ones kept aside
	const asideWords = flags.missing === true ? text(flags.ok) : undefined;
	const joining = joiningOf(records, state, versions, sender);
	const plan = planRound(records, state, Cases.tagged(records, tag), versions, {
		n,
		missing: flags.missing === true,
		...(asideWords ? { isFailedAside: true } : {}),
		// confirmed on the tuning cases: none but samples no comparison has read
		...(isConfirm && !state.cases?.test
			? { read: records.comparisons.readSamples(state.n) }
			: {}),
		...(through ? { through } : {}),
	});
	const toSend = plan.filter((each) => !each.reused);
	const reused = plan.length - toSend.length;
	const priceOf = new Map<string, number>();
	for (const each of toSend)
		if (!priceOf.has(each.found.name))
			priceOf.set(each.found.name, sender.estimate(each.found));
	const estimate = toSend.reduce(
		(sum, each) => sum + (priceOf.get(each.found.name) ?? 0),
		0,
	);
	const roundLine = (k: number, ...more: string[]) =>
		gbenchLine(
			...roundWords(request, isConfirm),
			"--n",
			String(k),
			...(through && !isConfirm ? ["--through", through] : []),
			...more,
		);
	const overBudget = budgetGate(state, estimate, roundLine(Math.max(1, n - 1)));
	if (overBudget) return gateAnswer(context, overBudget);
	// node-replay#D17: the project's cap holds over the experiment's own budget
	const unpricedModels = [
		...new Set(
			toSend.flatMap((each) => sender.unpricedModels?.(each.found) ?? []),
		),
	];
	const overCap = capGate(
		records,
		estimate,
		`a round of ${state.address} (${plural(toSend.length, "sample")}, priced from the cases' recorded calls)`,
		{
			models: unpricedModels,
			sendLine: roundLine(n),
			...(text(flags["unpriced-ok"]) ? { ok: text(flags["unpriced-ok"]) } : {}),
		},
	);
	if (overCap) return gateAnswer(context, overCap);
	const targets = await checked(sender, toSend);
	const sentVersions = [...new Set(toSend.map((each) => each.version))];
	for (const version of sentVersions) sender.holdCode?.(version);
	const reusedFrom = [
		...new Set(
			plan.flatMap((each) => (each.reused ? [each.reused.split("/")[0]] : [])),
		),
	];
	const reusedWords = reused
		? ` · ${reused} reused from ${reusedFrom.join(", ")}`
		: "";
	const callless = [
		...new Set(
			toSend.flatMap((each) => (each.found.calls ? [] : [each.found.node])),
		),
	];
	const budget = state.mandate?.budget ?? 0;
	if (flags.dry === true)
		return answerOf(
			context,
			"resend",
			[
				...joining.map((each) => `${each} joins ${state.address}`),
				`${plural(plan.length, "sample")}${reusedWords} · est. ${moneyText(estimate)}, ${moneyText(toSend.length ? estimate / toSend.length : 0)} a sample · leaves ${moneyText(budget - state.spent - estimate)} of ${moneyText(budget)} · nothing sent`,
				// confirm says what a look at the test cases needs
				...(isConfirm || !state.cases ? [] : [neededLine(state.cases.tuning)]),
				...callless.map(noCallsWords),
			].join("\n"),
			[roundLine(n)],
			EXIT.done,
			{
				samples: plan.length,
				reused,
				toSend: toSend.length,
				estimate,
				spent: state.spent,
			},
		);
	const aside = asideWords
		? failedHeld(records, state.n, Cases.tagged(records, tag), versions)
		: [];
	if (asideWords) records.samples.setAside(aside, asideWords);
	// confirmed on fresh tuning samples, they are counted apart
	const on = isConfirm && !state.cases?.test ? "fresh" : tag;
	const { asked = {} } = experiment.setup;
	records.experiments.setup(experiment.n, {
		...experiment.setup,
		...(joining.length
			? {
					versions: [
						...(state.versions ?? []).map((each) => each.name),
						...joining,
					],
				}
			: {}),
		asked: {
			...asked,
			...Object.fromEntries(
				versions.map((version) => {
					const before = asked[`${on}/${version}`] ?? 0;
					return [
						`${on}/${version}`,
						flags.missing === true ? Math.max(before, n) : before + n,
					];
				}),
			),
		},
	});
	for (const each of plan)
		if (each.reused)
			records.experiments.hold(experiment.n, {
				caseName: each.found.name,
				version: each.version,
				k: each.k,
				sampleId: each.reused,
			});
	const sent = await sendRound(
		context,
		experiment.n,
		sender,
		targets,
		toSend,
		state,
	);
	if (sent.tooLong.length) {
		const held = records.experiments.get(experiment.n)?.setup;
		const tooLong = { ...held?.tooLong };
		for (const version of sent.tooLong)
			tooLong[`${on}/${version}`] = (tooLong[`${on}/${version}`] ?? 0) + 1;
		if (held) records.experiments.setup(experiment.n, { ...held, tooLong });
	}
	const unsent = toSend.length - sent.samples.length - sent.failed.length;
	for (const version of sentVersions)
		try {
			sender.holdCode?.(version);
		} catch (error) {
			if (!(error instanceof VersionRefused)) throw error;
			const its = sent.samples.filter((each) => each.version === version);
			records.samples.markEdited(its.map((each) => each.id));
			sent.failed.push(
				`${version} was edited while it was replayed: its ${plural(its.length, "sample")} left out`,
			);
		}
	const cost = sent.samples.reduce((sum, each) => sum + each.cost, 0);
	const calls = sent.samples.reduce((sum, each) => sum + each.calls.length, 0);
	const complete = !sent.failed.length && !unsent;
	const now = records.experiments.get(experiment.n) ?? experiment;
	return answerOf(
		context,
		"resend",
		[
			...joining.map((each) => `${each} joined ${state.address}`),
			...(aside.length
				? [
						`${plural(aside.length, "failed sample")} set aside in the person's words, kept and not counted: “${asideWords}”`,
					]
				: []),
			`${plural(sent.samples.length + reused, "sample")} · ${plural(calls, "call")} · ${moneyText(cost)}${reusedWords}`,
			...sent.samples.flatMap((each) =>
				each.failed
					? [
							`  failed on ${each.version}, and counts: ${each.id}: ${each.failed}`,
						]
					: [],
			),
			...sent.failed.map((each) => `  failed, not counted: ${each}`),
			...(unsent ? [`  ${unsent} not sent: ${sent.stopped}`] : []),
		].join("\n"),
		complete
			? compareLinesAfterRound(records, stateOf(records, now), versions)
			: [roundLine(n, ...(isConfirm ? [] : ["--missing"]))],
		complete ? EXIT.done : sent.failed.length ? EXIT.failed : EXIT.stillRunning,
		{
			samples: sent.samples.map((each) => each.id),
			reused,
			cost,
			calls,
			failed: sent.failed,
		},
	);
}

/** The failed samples an experiment holds of these versions on these cases, those set aside already left out. */
function failedHeld(
	records: Records,
	n: number,
	cases: CaseRecord[],
	versions: string[],
): string[] {
	const names = new Set(cases.map(({ name }) => name));
	const ids = records.experiments
		.held(n)
		.filter(
			(each) => names.has(each.caseName) && versions.includes(each.version),
		)
		.map((each) => each.sampleId);
	return records.samples
		.headsNamed(ids)
		.filter((each) => each.isFailed && !each.isAside)
		.map(({ id }) => id);
}

/** How many a verdict needs of the cases the round is of. */
const neededLine = ({ tag, count, threads, needed }: TaggedCases) =>
	`${tag} has ${tooFewText(count, threads, needed) ?? `${casesText(count, threads)}, a verdict needs ${needed}`}`;

function refuseOutOfExperiment(
	state: ExperimentState,
	tag: string,
	versions: string[],
	n: number,
	isConfirm: boolean,
): void {
	const { tuning, test } = state.cases ?? {};
	const known = (state.versions ?? []).map((each) => each.name);
	const line = `gbench resend --tag ${tuning?.tag} --versions ${liveVersionsOf(state).join(",")} --n 3 --dry`;
	const toConfirm = state.keeps.find((each) => each.state === "to confirm");
	if (tag === test?.tag && !isConfirm)
		throw new ExperimentRefused(
			`${tag}: ${state.address}'s test cases, held back from tuning: only gbench confirm replays them; nothing sent`,
			[toConfirm ? gbenchLine("confirm", toConfirm.version, "--dry") : line],
		);
	if (tag !== (isConfirm ? (test ?? tuning) : tuning)?.tag)
		throw new ExperimentRefused(
			`--tag: ${state.address}'s tuning cases are ${tuning?.tag}`,
			[line],
		);
	if (versions.length < 1)
		throw new ExperimentRefused(
			`--versions: ${state.address} compares ${known.join(", ")}; one more joins with its first round`,
			[line],
		);
	if (!Number.isInteger(n) || n < 1 || n > ROUND_N_MOST)
		throw new ExperimentRefused(
			`--n: 1 to ${ROUND_N_MOST} samples a case and version`,
			[line],
		);
}

/** The versions named that the experiment does not have yet: known to the project, none the code of another in it. */
function joiningOf(
	records: Records,
	state: ExperimentState,
	versions: string[],
	sender: RoundSender,
): string[] {
	const held = (state.versions ?? []).map((each) => each.name);
	const joining = versions.filter((each) => !held.includes(each));
	for (const name of joining) {
		if (!records.versions.get(name))
			throw new ExperimentRefused(`no version ${name}`, [
				`gbench version add ${name} --worktree <path> --why '<what it changes>'`,
			]);
		const twin = sender.sameCodeAs?.(name, [...held, ...joining]);
		if (twin)
			throw new ExperimentRefused(
				`${name} is the same code as ${twin}: its samples would measure noise, so it does not join ${state.address}`,
				["gbench version list"],
			);
	}
	return joining;
}

/**
 * What a round holds: per case and version, `n` more samples (`--missing`: up to `n` in all). The original's are first
 * reused, oldest first, from samples another experiment replayed at its current commit (and the same `--through`).
 */
export function planRound(
	records: Records,
	state: ExperimentState,
	cases: CaseRecord[],
	versions: string[],
	{
		n,
		missing,
		through,
		read,
		isFailedAside = false,
	}: {
		n: number;
		missing: boolean;
		through?: string;
		read?: Set<string>;
		/** Failed samples are sent again. */
		isFailedAside?: boolean;
	},
): Planned[] {
	const held = records.experiments.held(state.n);
	const heldIds = new Set(held.map((each) => each.sampleId));
	// FIX8: --missing counts only the samples of each version's current commit
	const headOfHeld = new Map(
		records.samples.headsNamed([...heldIds]).map((each) => [each.id, each]),
	);
	const prefix = ownPrefix(state.n);
	const plan: Planned[] = [];
	for (const found of cases)
		for (const version of versions) {
			const record = records.versions.get(version);
			const have = held.filter(
				(each: HeldSample) =>
					each.caseName === found.name && each.version === version,
			);
			const atCurrentCode = have.filter((each) => {
				const head = headOfHeld.get(each.sampleId);
				return (
					!read?.has(each.sampleId) &&
					!head?.isAside &&
					!(isFailedAside && head?.isFailed) &&
					(!record || Versions.isSameCommit(head?.commit ?? "", record.commit))
				);
			});
			const want = missing ? Math.max(0, n - atCurrentCode.length) : n;
			const reusable =
				record?.original && !read
					? records.samples
							.headsOf(found.name, version)
							.filter(
								(each) =>
									// an outage the original had is not its next experiment's
									!each.isFailed &&
									each.id.startsWith("exp:") &&
									!each.id.startsWith(prefix) &&
									!heldIds.has(each.id) &&
									each.commit === record.commit &&
									each.through === through,
							)
							.map((each) => each.id)
					: [];
			const lastK = Math.max(0, ...have.map((each) => each.k));
			for (let at = 0; at < want; at += 1) {
				const reused = reusable[at];
				plan.push({
					found,
					version,
					k: lastK + at + 1,
					...(reused ? { reused } : {}),
				});
			}
		}
	return plan;
}

/** Each case checked on each version it is sent to, before anything is sent. */
async function checked(
	sender: RoundSender,
	toSend: Planned[],
): Promise<Map<string, ReplayTarget>> {
	const targets = new Map<string, ReplayTarget>();
	for (const each of toSend) {
		const key = `${each.found.name}\u0000${each.version}`;
		if (!targets.has(key))
			targets.set(key, await sender.check(each.found, each.version));
	}
	return targets;
}

/** The samples replayed, a few at once, until the round's bound or the budget stops new ones; each recorded as it ends. */
async function sendRound(
	context: ExperimentContext,
	experimentN: number,
	sender: RoundSender,
	targets: Map<string, ReplayTarget>,
	toSend: Planned[],
	state: ExperimentState,
): Promise<{
	samples: Omit<SampleRecord, "at">[];
	failed: string[];
	/** The version of each replay that ran past the time limit. */
	tooLong: string[];
	stopped: string;
}> {
	const { records } = context;
	const deadline = Date.now() + ROUND_LIMIT_S * 1000;
	const budget = state.mandate?.budget ?? 0;
	let spent = state.spent;
	const samples: Omit<SampleRecord, "at">[] = [];
	const failed: string[] = [];
	const tooLong: string[] = [];
	let stopped = "";
	const queue = [...toSend];
	const worker = async () => {
		for (let each = queue.shift(); each; each = queue.shift()) {
			if (Date.now() > deadline)
				stopped = `the round's ${ROUND_LIMIT_S} s passed`;
			else {
				// shakedown 2 NEW-1: a sample stops the round only when its cost would exceed what is left; $0 always goes
				const price = sender.estimate(each.found);
				if (price > 0 && spent + price > budget)
					stopped = `the ${moneyText(budget)} budget is reached`;
				else if (capGate(records, price, "the next sample"))
					stopped = "the project's spending cap is reached";
			}
			if (stopped) return;
			const id = `${experimentAddress(experimentN)}/${each.found.name}/${each.version}/${each.k}`;
			try {
				const target = targets.get(
					`${each.found.name}\u0000${each.version}`,
				) as ReplayTarget;
				const sample = await sender
					.replay(target, each.found, id)
					// failed on the version itself: a sample all the same, its error kept
					.catch((error) => {
						if (error instanceof ReplayCrashed) return error.sample;
						throw error;
					});
				records.samples.add(sample);
				records.experiments.hold(experimentN, {
					caseName: each.found.name,
					version: each.version,
					k: each.k,
					sampleId: id,
				});
				spent += sample.cost;
				samples.push(sample);
			} catch (error) {
				if (!(error instanceof ReplayRefused)) throw error;
				if (error instanceof ReplayTooLong) tooLong.push(each.version);
				failed.push(
					error.message.startsWith(id)
						? error.message
						: `${id}: ${error.message}`,
				);
			}
		}
	};
	await Promise.all(Array.from({ length: SAMPLES_AT_ONCE }, worker));
	return { samples, failed, tooLong, stopped };
}

function gateAnswer(context: ExperimentContext, gate: GateRefusal): VerbAnswer {
	return answerOf(context, "resend", gate.refused, gate.next, gate.exit, {
		refused: gate.refused,
	});
}
