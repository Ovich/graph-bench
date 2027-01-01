// The `run`, `wait` and `resume` verbs (D14–D21): resolve what was typed, call the instance's runs, render the outcome.

import {
	EXIT,
	isAppServer,
	type ReplaySeedFile,
	resumeLineOf,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { ServerRefused } from "@graph-bench/langgraph";
import { Calls } from "../calls";
import { CallReading, countsLine } from "../calls/reading";
import {
	CAP_LINE,
	Cost,
	capGate,
	costText,
	holdRunEstimate,
	type RunHold,
	runEstimateOf,
	spendingOf,
} from "../cost";
import { Discovery, type InputExample, placeholderPathOf } from "../discovery";
import { aboutAddress, answerOf, refused } from "../lib/verb-answers";
import type {
	VerbContext,
	VerbHandler as VerbHandlerOf,
} from "../lib/verb-handler";
import { latestRunOf, type Records } from "../records";

type InstanceContext = VerbContext<Records>;
type VerbHandler = VerbHandlerOf<Records>;

import { gbenchLine } from "../lib/command-lines";
import { serverKeyMissingWords } from "../lib/missing-setting";
import { closestName } from "../lib/verb-table";
import { VersionNotReady, Versions } from "../versions";
import {
	RUN_WAIT_S,
	RUNS_SCAN_MAX,
	WAIT_DEFAULT_S,
	WAIT_MOST_S,
} from "./consts";
import {
	type FolderRuns,
	folderRunsOf,
	RunStartFailed,
	type StartedRun,
} from "./folder-runs";
import { jsonOf, resumeValueOf } from "./given-values";
import {
	aliasSkeletonRefusal,
	cacheEndOf,
	fileHint,
	firstRunLineOf,
	NO_CACHE_END,
	noLongerServedOf,
	writeFirstHint,
} from "./next-lines";
import { nodeRunStartOf } from "./run-labels";
import {
	BLANK_THREAD_WHY,
	isBlankThread,
	labelRefusal,
	runAddressOf,
	validLabelLike,
} from "./run-names";
import { exitOfWait, type WaitOutcome } from "./run-waiting";
import { interruptWords, nodesText } from "./run-words";
import { seedOfRun, seedOfText, startSeededRun } from "./seeded-run";

/** The newest runs a bare name is looked for in. */
const RUNS_NAMED_FROM = 1_000;

/** A graph_id the records know, or the one "no graph … attached" refusal with did-you-mean (PD42, v3-F2); a run's name alone, its whole address. */
export function knownGraph(
	runs: FolderRuns,
	context: InstanceContext,
	kind: string,
	graphId: string | undefined,
) {
	const known = runs.records.graphs.list().map((graph) => graph.graphId);
	if (graphId && known.includes(graphId)) return { graphId };
	const run = graphId
		? runs.records.runs
				.heads({ limit: RUNS_NAMED_FROM })
				.find(({ name }) => name === graphId)
		: undefined;
	if (run)
		return refused(context, kind, `${run.name} is a run of ${run.graphId}`, [
			gbenchLine("show", `${run.graphId}/${run.name}`),
		]);
	const guess = graphId ? closestName(graphId, known) : undefined;
	return refused(
		context,
		kind,
		graphId
			? `no graph ${graphId} attached${guess ? `: did you mean ${guess}?` : ""}`
			: "which graph? give its graph_id",
		[
			guess
				? gbenchLine("show", guess)
				: known[0]
					? gbenchLine("show", known[0])
					: "gbench doctor",
		],
	);
}

/** A graph the app alone runs: gbench has no server to start it on, said before a price or a server is asked. */
function refusedAsApps(
	runs: FolderRuns,
	context: InstanceContext,
	kind: string,
	graphId: string,
): VerbAnswer | undefined {
	const row = runs.discovery.graphRow(graphId);
	return row && isAppServer(row)
		? refused(
				context,
				kind,
				`${graphId} is run by your app and no graph server serves it: gbench can't start it`,
				[gbenchLine("show", graphId)],
			)
		: undefined;
}

async function unreachableAnswer(
	runs: FolderRuns,
	context: InstanceContext,
	kind: string,
	graphId: string,
): Promise<VerbAnswer> {
	const row = runs.discovery.graphRow(graphId);
	const url = row?.url ?? "";
	// a check the instance could not make in time says nothing of the server
	const late = await instanceLagMs();
	if (late >= INSTANCE_LAG_MS)
		return answerOf(
			context,
			kind,
			instanceBusyWords(url, late),
			[gbenchLine("doctor"), "once its runs have ended, the same line again"],
			EXIT.failed,
		);
	// The server answers and only the graph is gone from its list: refused, said as it is.
	if (
		row?.state === "gone" &&
		runs.discovery.reachabilityOf(url).kind === "up"
	) {
		const { why, next } = noLongerServedOf(graphId, url);
		return refused(context, kind, why, next);
	}
	return answerOf(
		context,
		kind,
		`can't reach ${url} (${graphId})`,
		[
			gbenchLine("attach", graphId, url),
			"if your server moved: the same with its new URL",
		],
		EXIT.serverUnreachable,
	);
}

const INSTANCE_LAG_MS = 1_000;

/** A model API refusing the graph server's own key or access (401, 403): said where it is fixed, never the key. */
export const refusedKeyHint = (why: string): string[] =>
	/\b40[13]\b/.test(why) &&
	/api[-_ ]?key|authenticat|permission|unauthori[sz]ed|forbidden/i.test(why)
		? [
				"the model API refused the graph server's own key or access: fix it in that server's environment, then restart the server",
			]
		: [];

/** C3 #10: the graph's server found no model key: named, and where the person puts it. */
export const missingKeyHint = (why: string): string[] => {
	const words = serverKeyMissingWords(why);
	return words ? [`hint: ${words}`] : [];
};

/** How late a short timer fires in this instance: a busy instance checks its servers late. */
export async function instanceLagMs(sampleMs = 50): Promise<number> {
	const at = performance.now();
	await Bun.sleep(sampleMs);
	return Math.max(0, performance.now() - at - sampleMs);
}

export const instanceBusyWords = (url: string, lateMs: number) =>
	`the bench's own instance is too busy to check ${url} (a short timer fired ${(lateMs / 1000).toFixed(1)} s late): its server may well answer`;

/** The watch's last check said the graph's server is down: asked once more now, never refused on an old check. */
const stillUnreachable = async (runs: FolderRuns, graphId: string) =>
	runs.unreachable(graphId) && !(await runs.discovery.answersNow(graphId));

/**
 * The input: inline JSON, a file or stdin (read by the CLI), `@last`, `@example` (D16). What the agent wrote is
 * refused while it still holds a skeleton's placeholder (first-release#D29); `@example` (the schema's defaults) and
 * `@last` (an input already run) are not checked.
 */
async function inputOf(
	runs: FolderRuns,
	context: InstanceContext,
	graphId: string,
	request: VerbRequest,
): Promise<
	| { ok: true; value: unknown; config?: Record<string, unknown> }
	| { ok: false; why: string; next: string[] }
> {
	const typed = request.inputText ?? request.flags.input;
	if (typed === undefined || typeof typed === "boolean")
		return {
			ok: false,
			why: "run needs --input",
			next: [await firstRunLineOf(runs, graphId)],
		};
	if (typed === "@last") {
		// the newest run that took a graph input; a resume's Command is none (R13)
		const last = latestRunOf(
			context,
			graphId,
			(run) => run.input !== undefined && run.input !== null,
		);
		// run-config#1254: with that run's config, if it had one
		return last
			? filledOrRefused(context, graphId, {
					ok: true,
					value: last.input,
					...(last.config ? { config: last.config } : {}),
				})
			: {
					ok: false,
					why: `${graphId} has no run yet`,
					next: [await firstRunLineOf(runs, graphId)],
				};
	}
	if (typed === "@example") {
		const example = await inputExampleOf(runs, graphId);
		return example.found
			? filledOrRefused(context, graphId, { ok: true, value: example.value })
			: {
					ok: false,
					why: `no example input for ${graphId}: a required field has no default, or a messages state has no message yet`,
					next: [gbenchLine("show", graphId, "--input-example")],
				};
	}
	const parsed = jsonOf(typed);
	if (!parsed.ok)
		return {
			ok: false,
			why: `the input is not JSON: ${parsed.why}`,
			next: [fileHint(`run ${graphId}`, "--input-file")],
		};
	const placeholder = placeholderPathOf(parsed.value);
	return placeholder === undefined
		? parsed
		: {
				ok: false,
				why: `the input still holds the skeleton's placeholder at ${placeholder}: write its value first`,
				next: [writeFirstHint(graphId, placeholder)],
			};
}

/** C3 #11: an input '@example' or '@last' took, refused while it still holds a skeleton's placeholder, never sent so. */
function filledOrRefused(
	context: InstanceContext,
	graphId: string,
	taken: { ok: true; value: unknown; config?: Record<string, unknown> },
): typeof taken | { ok: false; why: string; next: string[] } {
	const placeholder = placeholderPathOf(taken.value);
	return placeholder === undefined
		? taken
		: {
				ok: false,
				...aliasSkeletonRefusal(context, graphId, taken.value, placeholder),
			};
}

/** The newest input a recorded run of the graph took, else one built from `/schemas` (D16). */
export const inputExampleOf = (
	runs: FolderRuns,
	graphId: string,
): Promise<InputExample> =>
	Discovery.inputExample(runs.discovery, runs.records, graphId);

const listOf = (flag: string | boolean | undefined) =>
	typeof flag === "string"
		? flag
				.split(",")
				.map((node) => node.trim())
				.filter(Boolean)
		: undefined;

/** The answer of a wait on a run, `run`'s and `resume`'s included. */
function waitAnswer(
	runs: FolderRuns,
	context: InstanceContext,
	kind: string,
	run: { graphId: string; name: string },
	outcome: WaitOutcome,
): VerbAnswer {
	// its last call may still be in the hook's file alone
	Calls.captured.takeIn(runs.records);
	const address = `${run.graphId}/${run.name}`;
	const row = runs.records.runs.get(run);
	const rootTasks = runs.records.tasks
		.list(run)
		.filter((task) => task.namespace === "");
	// run-node#1247: a node run lists the nodes that ran, never the pending next; another one ran means it went on
	const startedAtNode = row?.startedAtNode;
	const ranTasks = startedAtNode
		? rootTasks.filter(
				(task) => task.endedAt !== undefined || task.error !== undefined,
			)
		: rootTasks;
	const nodes = ranTasks.map((task) => task.node);
	const stoppedAfterNode =
		startedAtNode !== undefined &&
		!ranTasks.some((task) => task.node !== startedAtNode);
	// calls#D19, D34: a run that ended counts its calls, none included
	const ended =
		outcome === "success" || outcome === "error" || outcome === "interrupted";
	// fixes#D12: the cache's share on the end line, and its lens after the run's
	const cache = ended && row ? cacheEndOf(context, row) : NO_CACHE_END;
	const ran = `${nodes.length ? `\n  steps: ${nodesText(nodes)}` : ""}${
		ended && row
			? `\n  ${countsLine(CallReading.summary(context, run))} · cost ${costText(Cost.ofRun(context, row).cost)}${cache.words}`
			: ""
	}`;
	const threadRef = `${run.graphId}/thread:${row?.threadId ?? ""}`;
	const lines: Record<WaitOutcome, () => { text: string; next: string[] }> = {
		success: () =>
			row && stoppedAfterNode
				? nodeRunEnd(context, row, address, ran)
				: {
						text: `${address}  success${ran}`,
						next: [gbenchLine("show", address), ...cache.next],
					},
		error: () => {
			const why =
				CallReading.apiError(context.records, run) ?? row?.error ?? "failed";
			return {
				text: `${address}  error: ${why}${ran}`,
				next: [
					gbenchLine("show", address),
					...refusedKeyHint(why),
					...missingKeyHint(why),
					...cache.next,
				],
			};
		},
		interrupted: () => {
			const interrupt = row?.interrupt;
			// D20, D21 (v1-F14): its thread was resumed since; the run's end, and the newer run to read
			if (row && row.threadStatus !== "interrupted") {
				const newer = runs.records.runs
					.list({ graphId: run.graphId, limit: RUNS_SCAN_MAX })
					.find(
						(each) => each.threadId === row.threadId && each.name !== run.name,
					);
				return {
					text: `${address}  ${interrupt ? interruptWords(interrupt) : "interrupted"}${ran}\n  its thread moved on since${newer ? `: run ${run.graphId}/${newer.name}` : ""}`,
					next: [
						gbenchLine(
							"show",
							newer ? `${run.graphId}/${newer.name}` : address,
						),
					],
				};
			}
			return {
				text: `${address}  ${interrupt ? interruptWords(interrupt) : "interrupted"}${ran}${
					interrupt?.payload === undefined
						? ""
						: `\n  asks: ${JSON.stringify(interrupt.payload)}`
				}`,
				next: interrupt
					? [resumeLineOf(threadRef, interrupt)]
					: [gbenchLine("show", address)],
			};
		},
		unknown: () => ({
			text: `${address}  unknown: ${row?.error ?? "the bench stopped while it ran, and its server cannot say how it ended"}${ran}`,
			next: [gbenchLine("show", address)],
		}),
		cut: () => ({
			text: `${address}  cut: its recording stopped while it ran; the run went on on its server, nothing after the stop is kept${ran}`,
			next: [gbenchLine("show", address)],
		}),
		running: () => ({
			text: `${address}  still running${ran}`,
			next: [gbenchLine("wait", address)],
		}),
		"no-progress": () => ({
			text: `${address}  no progress: nothing arrived from the run during the wait${ran}`,
			next: [gbenchLine("wait", address)],
		}),
		unreachable: () => ({
			// the server took the run: what failed is after its start, never "can't reach"
			text: `${address}  started, then its stream was lost and ${runs.discovery.graphRow(run.graphId)?.url ?? "its server"} stopped answering; the run may go on there`,
			next: [
				gbenchLine("wait", address),
				gbenchLine(
					"attach",
					run.graphId,
					runs.discovery.graphRow(run.graphId)?.url ?? "",
				),
				"if your server moved: the same with its new URL",
			],
		}),
	};
	const { text, next } = lines[outcome]();
	return aboutAddress(
		context,
		answerOf(context, kind, text, next, exitOfWait[outcome], {
			run: address,
			outcome,
			thread: row?.threadId,
			interrupt: row?.interrupt,
			values: row?.values,
			...(row?.startedAtNode
				? {
						startedAtNode: row.startedAtNode,
						nodeUpdate: nodeUpdateOf(context, row),
					}
				: {}),
		}),
		address,
	);
}

/** run-node#1247: what the started node wrote, per task of that node at the top level: one object, or one per task. */
function nodeUpdateOf(
	context: InstanceContext,
	row: { graphId: string; name: string; startedAtNode?: string },
): unknown {
	const written = context.records.state
		.tasksOf(row)
		.filter((task) => task.namespace === "" && task.node === row.startedAtNode)
		.map((task) => task.result ?? {});
	return written.length === 1 ? written[0] : written;
}

/** run-node#1247: a node run's end: stopped after the node, what it wrote, and its first call to lab. */
function nodeRunEnd(
	context: InstanceContext,
	row: { graphId: string; name: string; startedAtNode?: string },
	address: string,
	ran: string,
): { text: string; next: string[] } {
	const node = row.startedAtNode ?? "";
	const update = nodeUpdateOf(context, row);
	const wrote = (Array.isArray(update) ? update : [update])
		.map(
			(each) =>
				`\n  ${node} wrote: ${Object.entries(each as Record<string, unknown>)
					.map(([channel, value]) => `${channel}: ${shortOf(value)}`)
					.join(" · ")}`,
		)
		.join("");
	const called = CallReading.summary(context, row).calls > 0;
	return {
		text: `${address}  stopped after ${node}${wrote}${ran}`,
		next: [
			gbenchLine("show", address),
			...(called ? [gbenchLine("lab", `${address}/0001`, "--as", node)] : []),
		],
	};
}

const SHORT_VALUE_CHARS = 80;

function shortOf(value: unknown): string {
	const text = typeof value === "string" ? value : JSON.stringify(value);
	return text.length > SHORT_VALUE_CHARS
		? `${text.slice(0, SHORT_VALUE_CHARS)}…`
		: text;
}

/** D15 (v1-F13): the command as typed, only its label changed; an input read from a file is the agent's to give again. */
export function sameRunRelabelled(
	request: VerbRequest,
	graphId: string,
	label: string,
): string {
	const words = [graphId];
	for (const [name, value] of Object.entries(request.flags)) {
		if (name === "label" || name === "json" || name === "help") continue;
		if (name === "input" && typeof value === "string" && /^\s*[[{]/.test(value))
			continue;
		if (value === true) words.push(`--${name}`);
		else if (typeof value === "string") words.push(`--${name}`, value);
	}
	// run-node#1247: the seed was read from a file the CLI keeps; the agent gives it again
	if (request.stateText !== undefined) words.push("--state-file", "<path>");
	// run-config#1254: the config the same
	if (request.configText !== undefined) words.push("--config-file", "<path>");
	const inlineJson =
		typeof request.flags.input === "string" &&
		/^\s*[[{]/.test(request.flags.input);
	if (
		(request.inputText !== undefined && request.flags.input === undefined) ||
		inlineJson ||
		request.stateText !== undefined ||
		request.configText !== undefined
	)
		return `give the same input again: gbench run ${words.join(" ")} --input-file <path> --label ${label}`;
	return gbenchLine("run", ...words, "--label", label);
}

/** `gbench run <graph_id> --input … [--label l] [--interrupt-before n] [--background]` (D14–D18). */
/** node-replay#D17: a run gbench starts is paid as its graph's last one was; none priced yet, it goes, but a graph's
 * first run with no cap set is unpriced, and goes only on the person's yes (CLI decision 2). One that goes holds its
 * estimate on the cap until its cost is in (T93). */
function runCapGate(
	records: Records,
	graphId: string,
	unpricedOk: string | undefined,
	sameRun: string,
):
	| { refused: string; next: string[] }
	| { hold: RunHold; unpricedFirst?: UnpricedFirst } {
	const estimate = runEstimateOf(records, graphId);
	const isCapped = Boolean(spendingOf(records));
	if (estimate.isFirst && !unpricedOk?.trim() && !isCapped)
		return {
			refused: `a first run of ${graphId} has no price yet and may pay; with no budget set it goes only on the person's yes; nothing sent`,
			next: [`${sameRun} --ok '<their words>'`, CAP_LINE],
		};
	const over = runCapRefusal(records, graphId, estimate, unpricedOk, sameRun);
	if (over) return over;
	const hold = holdRunEstimate(records, estimate.dollars);
	// T110: no model of it known, no estimate to hold: said once per graph
	const saidKey = `unpriced-first-said:${graphId}`;
	if (!estimate.isFirst || !isCapped || records.meta.get(saidKey))
		return { hold };
	return {
		hold,
		unpricedFirst: {
			text: `this first run of ${graphId} has no price yet, so the budget can't count it before it runs; it counts it after`,
			// T117d: kept as said only once the run started; one that never did leaves it to the next
			said: () => records.meta.set(saidKey, "1"),
		},
	};
}

/** A graph's first run under a cap, holding nothing (T110): its line, and its mark as said. */
interface UnpricedFirst {
	text: string;
	said(): void;
}

function runCapRefusal(
	records: Records,
	graphId: string,
	estimate: ReturnType<typeof runEstimateOf>,
	unpricedOk: string | undefined,
	sameRun: string,
) {
	if (estimate.dollars <= 0 && !estimate.unpricedModels.length)
		return undefined;
	return capGate(
		records,
		estimate.dollars,
		`a run of ${graphId} (priced as its last run gbench started, ${estimate.from})`,
		{
			models: estimate.unpricedModels,
			sendLine: sameRun,
			...(unpricedOk ? { ok: unpricedOk } : {}),
		},
	);
}

export const runVerb: VerbHandler = async (context, request) => {
	const runs = folderRunsOf(context);
	const graph = knownGraph(runs, context, "run", request.args[0]);
	if (!("graphId" in graph) || "exit" in graph) return graph as VerbAnswer;
	const { graphId } = graph;
	// a seeded run is on a server the bench starts itself
	const apps =
		request.flags.seed === undefined
			? refusedAsApps(runs, context, "run", graphId)
			: undefined;
	if (apps) return apps;
	if (await stillUnreachable(runs, graphId))
		return unreachableAnswer(runs, context, "run", graphId);
	const label =
		typeof request.flags.label === "string" ? request.flags.label : undefined;
	// D14 (v1-F12): any graph_id a known server serves, attached here or not
	const graphIds = [
		...runs.records.graphs.list().map((each) => each.graphId),
		...runs.discovery
			.view()
			.flatMap((server) => server.alsoServes.map((each) => each.graphId)),
	];
	const badLabel =
		label === undefined
			? undefined
			: labelRefusal(label, graphIds, runs.namesOf(graphId));
	const held = runs.records.runs.get({ graphId, name: label ?? "" });
	// CLI decision 6: the same label while its run goes on is that run waited on, never paid twice
	if (held && (held.status === "running" || held.status === "pending"))
		return waitVerb(context, {
			...request,
			verb: "wait",
			args: [`${graphId}/${label}`],
			flags: {},
		});
	const holder = held?.worktree;
	if (badLabel)
		return refused(
			context,
			"run",
			held
				? `${badLabel}: its run is ${held.status}${holder && holder !== context.folder ? `, from ${holder}` : ""}`
				: badLabel,
			[
				sameRunRelabelled(
					request,
					graphId,
					validLabelLike(label ?? "", graphIds, runs.namesOf(graphId)),
				),
				...(held ? [gbenchLine("show", `${graphId}/${label}`)] : []),
			],
		);
	const named = caseOf(request);
	if ("refused" in named)
		return refused(context, "run", named.refused, ["gbench run --help"]);
	const configured = configOf(request);
	if ("refused" in configured)
		return refused(context, "run", configured.refused, ["gbench run --help"]);
	const gate = runCapGate(
		context.records,
		graphId,
		typeof request.flags.ok === "string" ? request.flags.ok : undefined,
		// V1-35: the run again as it was typed, else with the input file given; only an input given inline is unsaid
		request.command ??
			(request.inputFile
				? gbenchLine("run", graphId, "--input-file", request.inputFile)
				: `gbench run ${graphId} <the same input>`),
	);
	if ("refused" in gate)
		return refused(context, "run", gate.refused, gate.next);
	return heldWhile(gate, (hold) =>
		runPastCap(runs, context, graphId, label, request, hold),
	);
};

/** A paid run past the cap's gate (T93, T110): `start` gives its hold the run once it started; one that never started holds
 * nothing. A graph's first run, unpriced, holds nothing either: said once (T110). */
async function heldWhile(
	gate: { hold: RunHold; unpricedFirst?: UnpricedFirst },
	start: (hold: RunHold) => Promise<VerbAnswer>,
): Promise<VerbAnswer> {
	let isClaimed = false;
	let isStarted = false;
	const claim: RunHold = {
		toRun: (run) => {
			isClaimed = true;
			isStarted = true;
			gate.hold.toRun(run);
		},
		release: () => {
			isClaimed = true;
			gate.hold.release();
		},
	};
	try {
		const answer = await start(claim);
		if (!gate.unpricedFirst || !isStarted) return answer;
		gate.unpricedFirst.said();
		return { ...answer, text: `${answer.text}\n${gate.unpricedFirst.text}` };
	} finally {
		if (!isClaimed) gate.hold.release();
	}
}

/** A run past the cap's gate, `hold` given the run once it started. */
async function runPastCap(
	runs: FolderRuns,
	context: InstanceContext,
	graphId: string,
	label: string | undefined,
	request: VerbRequest,
	hold: RunHold,
): Promise<VerbAnswer> {
	// refused before the gate when not well given
	const named = caseOfChecked(request);
	const configured = configOfChecked(request);
	if (typeof request.flags.node === "string")
		return nodeRun(
			runs,
			context,
			graphId,
			request.flags.node,
			label,
			request,
			hold,
		);
	const input = await inputOf(runs, context, graphId, request);
	if (!input.ok) return refused(context, "run", input.why, input.next);
	if (typeof request.flags.seed === "string")
		return seededRun(runs, context, graphId, input.value, request, hold);
	// run-config#1254: --config-file, else @last's config; --thread copies none
	const lastConfig =
		request.flags["config-file"] === "@last"
			? lastConfigOf(context, graphId)
			: undefined;
	if (request.flags["config-file"] === "@last" && !lastConfig)
		return refused(
			context,
			"run",
			`--config-file '@last': no recorded run of ${graphId} had a config`,
			[
				`give it as a file: gbench run ${graphId} --config-file <file> --input-file <file>`,
			],
		);
	const config = lastConfig ?? configured.config ?? input.config;
	const thread = await threadToContinue(runs, context, graphId, request);
	if (typeof thread !== "string" && thread !== undefined) return thread;
	const interruptBefore = listOf(request.flags["interrupt-before"]);
	const interruptAfter = listOf(request.flags["interrupt-after"]);
	const started = await startAnswered(context, "run", graphId, () =>
		runs.start(graphId, input.value, {
			...(label ? { label } : {}),
			...(interruptBefore ? { interruptBefore } : {}),
			...(interruptAfter ? { interruptAfter } : {}),
			...(thread ? { threadId: thread } : {}),
			...named,
			...(config ? { config } : {}),
		}),
	);
	if ("exit" in started) return started;
	hold.toRun(started);
	const address = `${graphId}/${started.name}`;
	if (request.flags.background)
		return aboutAddress(
			context,
			answerOf(
				context,
				"run",
				`${address}  started in the background (thread ${started.threadId})`,
				[gbenchLine("wait", address)],
				EXIT.stillRunning,
				{ run: address, thread: started.threadId },
			),
			address,
		);
	return waitAnswer(
		runs,
		context,
		"run",
		started,
		await runs.wait(started, RUN_WAIT_S * 1000),
	);
}

/** run-node#1247: `run <graph> --node <node> --input-file <node input> [--state-file] [--continue]`. */
async function nodeRun(
	runs: FolderRuns,
	context: InstanceContext,
	graphId: string,
	node: string,
	label: string | undefined,
	request: VerbRequest,
	hold: RunHold,
): Promise<VerbAnswer> {
	const refuse = (why: string) =>
		refused(context, "run", why, [gbenchLine("run", "--help")]);
	if (request.flags.thread !== undefined)
		return refuse("--node starts its own thread: drop --thread");
	if (
		request.flags["interrupt-before"] !== undefined ||
		request.flags["interrupt-after"] !== undefined
	)
		return refuse("--node stops after the step; --continue runs on");
	const typed = request.inputText ?? request.flags.input;
	if (typeof typed === "string" && typed.startsWith("@"))
		return refuse(
			"--node takes the step's own input: --input-file <path> or --input '<json>'",
		);
	if (typeof typed !== "string")
		return refuse("--node needs the step's input: --input-file <path>");
	const input = jsonOf(typed);
	const isObject = (value: unknown) =>
		typeof value === "object" && value !== null && !Array.isArray(value);
	if (!input.ok || !isObject(input.value))
		return refuse("--node needs a JSON object as the step's input");
	const seed =
		request.stateText === undefined ? undefined : jsonOf(request.stateText);
	if (seed && (!seed.ok || !isObject(seed.value)))
		return refuse("--state-file needs a JSON object: the thread's values");
	const started = await startAnswered(context, "run", graphId, () =>
		runs.start(graphId, input.value, {
			...(label ? { label } : {}),
			node: {
				name: node,
				...(seed?.ok ? { seed: seed.value } : {}),
				...(request.flags.continue ? { continue: true } : {}),
			},
			...caseOfChecked(request),
			...configOfChecked(request),
		}),
	);
	if ("exit" in started) return started;
	hold.toRun(started);
	const address = `${graphId}/${started.name}`;
	// exp-reading#1249: what went in, a null marked, so an empty channel shows before its call is read
	const keysOf = (value: unknown) =>
		Object.entries(value as Record<string, unknown>)
			.map(([key, each]) => (each === null ? `${key}=null` : key))
			.join(", ");
	const seeded = [
		`input: ${keysOf(input.value)}`,
		...(seed?.ok ? [`seed: ${keysOf(seed.value)}`] : []),
	];
	if (request.flags.background)
		return aboutAddress(
			context,
			answerOf(
				context,
				"run",
				[
					`${address}  started at ${node}, seeded as ${started.seededAs} (thread ${started.threadId}), in the background`,
					...seeded.map((line) => `  ${line}`),
				].join("\n"),
				[gbenchLine("wait", address)],
				EXIT.stillRunning,
				{ run: address, thread: started.threadId, seededAs: started.seededAs },
			),
			address,
		);
	const answer = waitAnswer(
		runs,
		context,
		"run",
		started,
		await runs.wait(started, RUN_WAIT_S * 1000),
	);
	return {
		...answer,
		text: [
			answer.text,
			`  seeded as ${started.seededAs}`,
			...seeded.map((line) => `  ${line}`),
		].join("\n"),
		data: { ...(answer.data as object), seededAs: started.seededAs },
	};
}

/**
 * `run --thread <thread|run|@last>` (graph-bench-state#D10, #D24): the thread id to run on, undefined without the flag,
 * or the refusal: an unknown thread, or one waiting on a resume (`next: gbench resume …`).
 */
async function threadToContinue(
	runs: FolderRuns,
	context: InstanceContext,
	graphId: string,
	request: VerbRequest,
): Promise<string | VerbAnswer | undefined> {
	const typed = request.flags.thread;
	if (typed === undefined) return undefined;
	if (typeof typed !== "string" || typed === "")
		return refused(context, "run", "--thread needs a thread, a run or @last", [
			gbenchLine("show", graphId),
		]);
	const threadId = threadIdOf(runs, context, graphId, typed);
	if (typeof threadId !== "string") return threadId;
	// SH3-7: the server takes a UUID only; any other id is refused before anything is sent
	if (!UUID.test(threadId))
		return refused(
			context,
			"run",
			`--thread ${JSON.stringify(threadId)} is not a UUID, the server's rule for a thread`,
			[gbenchLine("show", graphId)],
		);
	const threadRef = `${graphId}/thread:${threadId}`;
	let interrupt: Awaited<ReturnType<FolderRuns["pendingInterrupt"]>>;
	try {
		interrupt = await runs.pendingInterrupt(graphId, threadId);
	} catch (error) {
		if (!(error instanceof ServerRefused)) throw error;
		return refused(
			context,
			"run",
			`no thread ${threadId} on ${graphId}'s server (${error.message})`,
			[gbenchLine("show", graphId)],
		);
	}
	// run-node#1247: a node run's thread holds our own stop after the node, no wait: a new run on it is allowed
	if (interrupt && !nodeRunStartOf(runs.records, graphId, threadId))
		return refused(
			context,
			"run",
			`${threadRef} is ${interruptWords(interrupt)}: resume it instead`,
			[resumeLineOf(threadRef, interrupt)],
		);
	return threadId;
}

/** A thread typed as `@last`, `thread:<id>`, `<graph_id>/thread:<id>`, a run (`r3`, a label, `<graph_id>/r3`) or a bare id. */
function threadIdOf(
	runs: FolderRuns,
	context: InstanceContext,
	graphId: string,
	typed: string,
): string | VerbAnswer {
	if (isBlankThread(typed))
		return refused(context, "run", BLANK_THREAD_WHY, [
			gbenchLine("show", graphId),
		]);
	if (typed.startsWith("thread:")) return typed.slice("thread:".length);
	const address = runAddressOf(
		typed.includes("/") ? typed : `${graphId}/${typed}`,
	);
	if (address.kind === "thread") return address.threadId;
	const knownRun =
		address.kind === "last" ||
		(address.kind === "run" &&
			runs.records.runs.get({ graphId: address.graphId, name: address.run }));
	// D24: an id the records don't hold is a thread of the graph's server, outside runs' included
	if (!knownRun) return typed;
	const run = runOfAddress(
		runs,
		context,
		"run",
		address.kind === "last"
			? `${address.graphId ?? graphId}/@last`
			: `${address.graphId}/${address.run}`,
	);
	if ("exit" in run) return run;
	return runs.records.runs.get(run)?.threadId ?? typed;
}

/** A start the server refused or never confirmed answers with its exit, never a thrown error (R21, PD33). */
async function startAnswered(
	context: InstanceContext,
	kind: string,
	graphId: string,
	starting: () => Promise<StartedRun>,
): Promise<StartedRun | VerbAnswer> {
	try {
		return await starting();
	} catch (error) {
		if (error instanceof RunStartFailed)
			return answerOf(
				context,
				kind,
				`${graphId}: the run did not start: ${error.message}`,
				[gbenchLine("show", graphId)],
				error.exit,
			);
		if (!(error instanceof ServerRefused)) throw error;
		const runs = folderRunsOf(context);
		if (error.status === 0 && !(await runs.discovery.answersNow(graphId)))
			return unreachableAnswer(runs, context, kind, graphId);
		if (error.status === 0)
			return answerOf(
				context,
				kind,
				`${graphId}: the run's stream broke before it said anything (${error.message}); its server answers, so the run may go on there`,
				[gbenchLine("show", graphId)],
				EXIT.failed,
			);
		const exit = error.status < 500 ? EXIT.refused : EXIT.failed;
		return answerOf(
			context,
			kind,
			`${graphId}: the server refused the run (${error.message})`,
			[gbenchLine("show", graphId, "--input-example")],
			exit,
		);
	}
}

const CASE_NAME = /^[\w.-]+$/;

/** grades#1252: the case a run runs: `--case`, else its `--input-file`'s base name less its last extension; none else. */
export function caseOf(
	request: VerbRequest,
): { caseName?: string } | { refused: string } {
	const typed = request.flags.case;
	if (typeof typed === "string")
		return CASE_NAME.test(typed)
			? { caseName: typed }
			: {
					refused: `--case ${typed}: a case's name is letters, digits, _, . and -`,
				};
	if (!request.inputFile) return {};
	const base = request.inputFile.split(/[\\/]/).pop() ?? "";
	const name = base.includes(".") ? base.slice(0, base.lastIndexOf(".")) : base;
	return CASE_NAME.test(name) ? { caseName: name } : {};
}

/** A thread id the server takes: a UUID. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `run --seed <file|run>` (CLI decision 10): on the original's hooked server, its store seeded; the pool keeps it. */
async function seededRun(
	runs: FolderRuns,
	context: InstanceContext,
	graphId: string,
	input: unknown,
	request: VerbRequest,
	hold: RunHold,
): Promise<VerbAnswer> {
	const named = caseOf(request);
	const caseName =
		("caseName" in named && named.caseName) || `${graphId}-seeded`;
	let seed: ReturnType<typeof seedOfText>;
	/** T139: the limit of the kept run it is seeded from, when that run gave one. */
	let recursionLimit: number | undefined;
	if (request.seedText !== undefined)
		seed = seedOfText(request.seedText, caseName);
	else {
		const typed = request.flags.seed as string;
		// T122: the same line, its seed another; a file not there is no run's address
		// c1v1-1: the line as typed (--input-file and every flag kept), its seed alone changed; else rebuilt
		const wordOf = (value: string) =>
			gbenchLine("x", value).slice("gbench x ".length);
		const typedSeed = ` --seed ${wordOf(typed)}`;
		const withSeed = (seed: string) =>
			request.command?.includes(typedSeed)
				? request.command.replace(typedSeed, ` --seed ${wordOf(seed)}`)
				: gbenchLine(
						"run",
						...request.args,
						...(request.inputFile ? ["--input-file", request.inputFile] : []),
						...Object.entries(request.flags).flatMap(([flag, value]) =>
							value === true
								? [`--${flag}`]
								: [`--${flag}`, flag === "seed" ? seed : String(value)],
						),
					);
		const named = runAddressOf(typed);
		if (
			/\.json$/i.test(typed) ||
			(named.kind !== "run" && named.kind !== "last")
		)
			return refused(context, "run", `--seed: no file ${typed}`, [
				`fill: ${withSeed("<file>")}`,
			]);
		const address = runOfAddress(runs, context, "run", typed);
		if ("exit" in address)
			return {
				...address,
				next: address.next.map((line) =>
					line.startsWith("gbench run ")
						? withSeed(line.slice("gbench run ".length))
						: line,
				),
			};
		const row = context.records.runs.get(address);
		recursionLimit = row
			? context.records.entries.ofRun(row.runId)?.recursionLimit
			: undefined;
		seed = row
			? seedOfRun(context.records, row, caseName)
			: { refused: `no run ${address.graphId}/${address.name}` };
	}
	if ("refused" in seed)
		return refused(context, "run", seed.refused, ["gbench run --help"]);
	// T82: --thread names the thread the seeded run is given on the bench's server, what `{configurable.thread_id}` reads
	const thread =
		typeof request.flags.thread === "string"
			? threadIdOf(runs, context, graphId, request.flags.thread)
			: undefined;
	if (typeof thread === "object") return thread;
	// V1-52: the server makes the thread from this id, and takes a UUID only
	if (thread !== undefined && !UUID.test(thread))
		return refused(
			context,
			"run",
			`--thread must be a UUID (the server's rule), not ${JSON.stringify(thread)}`,
			[`the same line with --thread ${crypto.randomUUID()}`],
		);
	try {
		const label = request.flags.label;
		const at = Versions.at(context);
		// said as it starts: an attached server, even on that commit, takes no seed
		const commit = Versions.named(at, "original").commit.slice(0, 7);
		const where = `seeded run: on the bench's own server of the original commit ${commit}, not on an attached server`;
		if (context.say) context.say(where);
		else context.notes?.push(where);
		// T71: its --label rides on the seed file; the intake names the run so
		const started = await startSeededRun(
			at,
			graphId,
			input,
			typeof label === "string" ? { ...seed, label } : seed,
			{ threadId: thread, recursionLimit },
		);
		// T93: held until the intake names the run its server ran, then until its cost is in
		hold.toRun(
			started.ended.then((end) =>
				end.run ? { graphId, name: end.run } : undefined,
			),
		);
		return await seededRunAnswer(
			context,
			graphId,
			seed,
			started,
			Boolean(request.flags.background),
		);
	} catch (error) {
		// its server did not start: the run again, under what to put right first where its log says
		const again =
			request.command ??
			gbenchLine(
				"run",
				...request.args,
				...(request.inputFile ? ["--input-file", request.inputFile] : []),
				...Object.entries(request.flags).flatMap(([flag, value]) =>
					value === true ? [`--${flag}`] : [`--${flag}`, String(value)],
				),
			);
		return refused(
			context,
			"run",
			`--seed: ${(error as Error).message}`,
			error instanceof VersionNotReady
				? error.nextBefore(again)
				: ["gbench doctor"],
		);
	}
}

/** A seeded run's answer: at its end, or at once with `background` (T71), the instance reading it to its end. */
export async function seededRunAnswer(
	context: InstanceContext,
	graphId: string,
	seed: ReplaySeedFile,
	started: Awaited<ReturnType<typeof startSeededRun>>,
	background: boolean,
): Promise<VerbAnswer> {
	const seeded = `its store seeded with ${seed.items.length} item${seed.items.length === 1 ? "" : "s"} in ${seed.namespaces.length} namespace${seed.namespaces.length === 1 ? "" : "s"}; your project and its store untouched`;
	const data = {
		graph: graphId,
		thread: started.threadId,
		seeded: started.id,
	};
	// T71: --background answers at once; the instance reads the run to its end, the intake keeps it
	if (background) {
		started.ended.catch(() => {});
		return answerOf(
			context,
			"run",
			`${graphId}/thread:${started.threadId}  started in the background on the original's server, ${seeded}`,
			[gbenchLine("record")],
			EXIT.stillRunning,
			data,
		);
	}
	const end = await started.ended;
	const next = [
		end.run
			? gbenchLine("show", `${graphId}/${end.run}`)
			: gbenchLine("record"),
	];
	// SH3-8: one address for the run, its rN once the intake named it; the thread a fact after
	const named = end.run
		? `${graphId}/${end.run}`
		: `${graphId}/thread:${started.threadId}`;
	const threadFact = end.run ? ` · thread ${started.threadId}` : "";
	// T83: a seeded run that threw is failed, with its error and where its server logged why
	if (end.error)
		return answerOf(
			context,
			"run",
			[
				`${named}  failed on the original's server: ${end.error}`,
				...(threadFact ? [`  thread ${started.threadId}`] : []),
				...(end.log ? [`  its server's log: ${end.log}`] : []),
				...(await Versions.failureLinesOf(end.log, end.error)),
			].join("\n"),
			next,
			EXIT.failed,
			{ ...data, error: end.error, ...(end.log ? { log: end.log } : {}) },
		);
	return answerOf(
		context,
		"run",
		`${named}  ran on the original's server, ${seeded}${threadFact}`,
		next,
		EXIT.done,
		data,
	);
}

/** NEW-20: `--config-file '@last'`: the configurable of the graph's newest recorded run that had one. */
export function lastConfigOf(
	context: { records: Records; notes?: string[] },
	graphId: string,
): Record<string, unknown> | undefined {
	return latestRunOf(context, graphId, (run) => run.config !== undefined)
		?.config;
}

/** run-config#1254: `--config-file`'s JSON object, the run's `configurable`; none without the flag. */
export function configOf(
	request: VerbRequest,
): { config?: Record<string, unknown> } | { refused: string } {
	if (request.configText === undefined) return {};
	const parsed = jsonOf(request.configText);
	return parsed.ok &&
		typeof parsed.value === "object" &&
		parsed.value !== null &&
		!Array.isArray(parsed.value)
		? { config: parsed.value as Record<string, unknown> }
		: {
				refused:
					"--config-file must hold a JSON object: the run's configurable",
			};
}

const configOfChecked = (
	request: VerbRequest,
): { config?: Record<string, unknown> } => {
	const configured = configOf(request);
	return "refused" in configured ? {} : configured;
};

const caseOfChecked = (request: VerbRequest): { caseName?: string } => {
	const named = caseOf(request);
	return "refused" in named ? {} : named;
};

/** A run's address resolved against the records: `<graph_id>/<run>`, `<graph_id>/@last`, `@last` (one graph attached). */
export function runOfAddress(
	runs: FolderRuns,
	context: InstanceContext,
	kind: string,
	typed: string | undefined,
): { graphId: string; name: string } | VerbAnswer {
	if (!typed)
		return refused(
			context,
			kind,
			`${kind} needs a run's address: <graph_id>/<run>`,
			["gbench show '@interrupted'"],
		);
	const address = runAddressOf(typed);
	const graphIds = runs.records.graphs.list().map((graph) => graph.graphId);
	if (address.kind === "last") {
		// nothing attached from this checkout: the project's newest run says which graph
		const graphId =
			address.graphId ??
			(graphIds.length === 0
				? runs.records.runs.list({ limit: 1 })[0]?.graphId
				: graphIds.length === 1
					? graphIds[0]
					: undefined);
		if (!graphId)
			return refused(
				context,
				kind,
				"@last names one graph's newest run: which graph?",
				graphIds.map((each) => gbenchLine(kind, `${each}/@last`)),
			);
		const last = latestRunOf(context, graphId);
		if (last) return { graphId, name: last.name };
		const known = knownGraph(runs, context, kind, graphId);
		if ("exit" in known) return known;
		return refused(context, kind, `${graphId} has no run yet`, [
			// fixes#D7: the graph's view names its first run, buildable or not
			gbenchLine("show", graphId),
			...graphIds
				.filter((each) => runs.records.runs.countOf(each) > 0)
				.map((each) => gbenchLine(kind, `${each}/@last`)),
		]);
	}
	if (address.kind !== "run")
		return refused(
			context,
			kind,
			`not a run's address: ${typed} (<graph_id>/<run>)`,
			[gbenchLine("show", "@interrupted")],
		);
	if (runs.records.runs.get({ graphId: address.graphId, name: address.run }))
		return { graphId: address.graphId, name: address.run };
	const names = runs.namesOf(address.graphId);
	const guess = closestName(address.run, names);
	// a graph neither attached nor recorded: its own show would be refused, so the line is one that is not (V1-38)
	const graph = names.length
		? undefined
		: knownGraph(runs, context, kind, address.graphId);
	if (graph && "exit" in graph)
		return {
			...graph,
			text: `no run ${address.graphId}/${address.run}: ${graph.text}`,
		};
	return refused(
		context,
		kind,
		`no run ${address.graphId}/${address.run}${guess ? `: did you mean ${address.graphId}/${guess}?` : ""}`,
		[
			guess
				? gbenchLine(kind, `${address.graphId}/${guess}`)
				: gbenchLine("show", address.graphId),
		],
	);
}

/** `gbench wait <run> [--for s]` (D20, D40 (7)). */
export const waitVerb: VerbHandler = async (context, request) => {
	const runs = folderRunsOf(context);
	const run = runOfAddress(runs, context, "wait", request.args[0]);
	if ("exit" in run) return run;
	const typedFor = request.flags.for;
	const forS = typedFor === undefined ? WAIT_DEFAULT_S : Number(typedFor);
	if (!Number.isFinite(forS) || forS <= 0)
		return refused(
			context,
			"wait",
			`--for takes seconds, 1 to ${WAIT_MOST_S}`,
			[
				gbenchLine(
					"wait",
					`${run.graphId}/${run.name}`,
					"--for",
					String(WAIT_DEFAULT_S),
				),
			],
		);
	if (forS > WAIT_MOST_S)
		return refused(context, "wait", `--for is at most ${WAIT_MOST_S} s`, [
			gbenchLine(
				"wait",
				`${run.graphId}/${run.name}`,
				"--for",
				String(WAIT_MOST_S),
			),
		]);
	return waitAnswer(
		runs,
		context,
		"wait",
		run,
		await runs.wait(run, forS * 1000),
	);
};

/** `gbench resume <thread|run> [--value …]` (D21): a dynamic interrupt needs a value, a static one refuses it. */
export const resumeVerb: VerbHandler = async (context, request) => {
	const runs = folderRunsOf(context);
	const typed = request.args[0];
	if (isBlankThread(typed))
		return refused(context, "resume", BLANK_THREAD_WHY, [
			"gbench show '@interrupted'",
		]);
	const address = typed ? runAddressOf(typed) : undefined;
	let thread: { graphId: string; threadId: string } | undefined;
	if (address?.kind === "thread") thread = address;
	else {
		const run = runOfAddress(runs, context, "resume", typed);
		if ("exit" in run) return run;
		const row = runs.records.runs.get(run);
		if (row) thread = { graphId: row.graphId, threadId: row.threadId };
	}
	if (!thread)
		return refused(context, "resume", "which thread?", [
			"gbench show '@interrupted'",
		]);
	const apps = refusedAsApps(runs, context, "resume", thread.graphId);
	if (apps) return apps;
	if (await stillUnreachable(runs, thread.graphId))
		return unreachableAnswer(runs, context, "resume", thread.graphId);
	const threadRef = `${thread.graphId}/thread:${thread.threadId}`;
	const interrupt = await runs.pendingInterrupt(
		thread.graphId,
		thread.threadId,
	);
	if (!interrupt)
		return refused(context, "resume", `${threadRef} is not interrupted`, [
			"gbench show '@interrupted'",
		]);
	const typedValue =
		request.valueText ??
		(typeof request.flags.value === "string" ? request.flags.value : undefined);
	// D21: a dynamic interrupt needs a value, a static one refuses it
	switch (interrupt.kind) {
		case "static":
			if (typedValue !== undefined)
				return refused(
					context,
					"resume",
					`${threadRef} is ${interruptWords(interrupt)}: it takes no value`,
					[resumeLineOf(threadRef, interrupt)],
				);
			break;
		case "dynamic":
			if (typedValue === undefined)
				return refused(
					context,
					"resume",
					`${threadRef} asks at ${interrupt.node}: ${JSON.stringify(interrupt.value)}; it needs a value`,
					[resumeLineOf(threadRef, interrupt)],
				);
			break;
	}
	let value: unknown;
	if (typedValue !== undefined) {
		const parsed =
			request.valueText !== undefined
				? jsonOf(typedValue)
				: resumeValueOf(typedValue);
		if (!parsed.ok)
			return refused(
				context,
				"resume",
				`the value is not JSON: ${parsed.why}`,
				[fileHint(`resume ${threadRef}`, "--value-file")],
			);
		value = parsed.value;
	}
	const resumed = thread;
	const configured = configOf(request);
	if ("refused" in configured)
		return refused(context, "resume", configured.refused, [
			"gbench resume --help",
		]);
	// T110: a resume pays as any run: gated on the cap, its estimate held until its cost is in
	const gate = runCapGate(
		context.records,
		thread.graphId,
		typeof request.flags.ok === "string" ? request.flags.ok : undefined,
		request.command ?? resumeLineOf(threadRef, interrupt),
	);
	if ("refused" in gate)
		return refused(context, "resume", gate.refused, gate.next);
	return heldWhile(gate, async (hold) => {
		const started = await startAnswered(
			context,
			"resume",
			resumed.graphId,
			() =>
				runs.resume(resumed.graphId, resumed.threadId, interrupt, value, {
					...configured,
				}),
		);
		if ("exit" in started) return started;
		hold.toRun(started);
		return waitAnswer(
			runs,
			context,
			"resume",
			started,
			await runs.wait(started, RUN_WAIT_S * 1000),
		);
	});
};
