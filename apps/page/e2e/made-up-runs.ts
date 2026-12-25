// Made-up records of a week and today, and what the bench would answer of them on the page's paths: for the tests of the
// Runs page, on a day as full as a real one (342 runs, 1,474 model calls) or on the few runs a test gives.
import type {
	ActivityRow,
	CallDetail,
	CallRow,
	GraphState,
	InstanceState,
	RangeAnswer,
	RangeGraph,
	RangeNestedRun,
	RangeRun,
	RunDetail,
	RunListing,
	RunStatus,
} from "@graph-bench/contracts";

const MINUTE = 60_000;

/** One run as recorded: what it called stands in `nested`, its rows in the run that called it. */
export interface MadeUpRun extends RangeRun {
	rows: CallRow[];
	input: unknown;
	output?: Record<string, unknown>;
	/** Its whole error, of which the range says the first line. */
	fullError?: string;
}

export interface RunMaking {
	graphId: string;
	name: string;
	startedAt: number;
	calls: number;
	status?: RunStatus;
	threadId?: string;
	error?: string;
	model?: string;
	/** A run it called, making so many of its calls. */
	calling?: { graphId: string; name: string; calls: number };
	stepMs?: number;
}

const NODES = [
	"classify",
	"retrieve_documents",
	"draft_answer",
	"check_policy",
	"respond",
];
const TOOLS = ["search_orders", "read_document", "send_reply"];

const number4 = (n: number) => String(n).padStart(4, "0");
const isoOf = (at: number) => new Date(at).toISOString();

export function madeUpRun(making: RunMaking): MadeUpRun {
	const { graphId, name, startedAt, calls, calling } = making;
	const status = making.status ?? "success";
	const address = `${graphId}/${name}`;
	const rows: CallRow[] = [];
	let clock = 120;
	const isLast = (n: number) => n === calls;
	for (let n = 1; n <= calls; n++) {
		const isNested = calling !== undefined && n > 1 && n <= 1 + calling.calls;
		const node = isNested
			? "profile"
			: (NODES[(n + name.length) % NODES.length] as string);
		const tookMs =
			(making.stepMs ?? 700) + ((n * 397 + name.length * 131) % 1900);
		const isGoing = status === "running" && isLast(n);
		const isFailed = status === "error" && isLast(n);
		rows.push({
			seq: rows.length + 1,
			kind: "model",
			n,
			number: number4(n),
			address: `${address}/${number4(n)}`,
			node,
			path: [node],
			step: n,
			model: making.model ?? "claude-opus-5-5",
			state: isGoing ? "answering" : isFailed ? "failed" : "ended",
			sentAt: isoOf(startedAt + clock),
			...(!isGoing && { tookMs }),
			streamed: true,
			firstTokenMs: Math.round(tookMs * 0.3),
			...(!isGoing &&
				!isFailed && {
					inputTokens: 1200 + n * 310,
					outputTokens: 60 + n * 17,
				}),
			tags: [],
			cost: isGoing || isFailed ? null : 0.0031 + n * 0.0007,
			source: "live",
			capture: "exact",
			...(isFailed && { error: making.error ?? "overloaded_error" }),
			...(isNested && { nestedRun: `${calling.graphId}/${calling.name}` }),
		} as CallRow);
		clock += tookMs + 60;
		if (n % 4 === 0) {
			rows.push({
				seq: rows.length + 1,
				kind: "tool",
				number: null,
				node: "tools",
				path: ["tools"],
				step: n,
				name: TOOLS[n % TOOLS.length],
				state: "ended",
				sentAt: isoOf(startedAt + clock),
				tookMs: 180,
				tags: [],
				source: "live",
				preview: "3 orders found",
			} as CallRow);
			clock += 220;
		}
	}
	const priced = rows.filter((row) => typeof row.cost === "number");
	const nested: RangeNestedRun[] = calling
		? [
				{
					graphId: calling.graphId,
					name: calling.name,
					status: "success",
					startedAt: rows[1]?.sentAt ?? isoOf(startedAt),
					endedAt: isoOf(startedAt + clock),
				},
			]
		: [];
	const isOver = status !== "running" && status !== "pending";
	return {
		address,
		graphId,
		name,
		threadId: making.threadId ?? `${name}-0aa3-4f1e-9d27`,
		status,
		startedAt: isoOf(startedAt),
		...(isOver && { endedAt: isoOf(startedAt + clock) }),
		startedBy: "app",
		byBench: false,
		...(making.error && { error: making.error.split("\n")[0] }),
		...(making.error && { fullError: making.error }),
		...(status === "interrupted" && {
			interrupt: { kind: "dynamic", node: "ask" },
		}),
		calls,
		cost:
			calls === 0
				? 0
				: priced.length === 0
					? null
					: priced.reduce((sum, row) => sum + (row.cost ?? 0), 0),
		notPriced: calls - priced.length,
		nested,
		recorded: { input: true, output: isOver, steps: false },
		stamp: `${address}:1`,
		rows,
		input: {
			messages: [{ role: "user", content: `Where is my order ${name}?` }],
			customer: { id: "c-104", plan: "team" },
		},
		...(isOver &&
			status !== "error" && {
				output: { reply: "It left the warehouse this morning.", steps: calls },
			}),
	};
}

/** A day as full as a real one, and some runs on each of the seven days before it. */
export function fullWeek(now: number): MadeUpRun[] {
	const midnight = new Date(now).setHours(0, 0, 0, 0);
	const runs: MadeUpRun[] = [];
	const COUNT = 342;
	const step = Math.max(1000, (now - midnight - 40_000) / COUNT);
	/** Few calls in most, none in some, one run with many; 1,474 in all. */
	const counts = Array.from({ length: COUNT }, (_, index) => {
		const n = index + 1;
		return n === 200 ? 240 : n % 10 === 8 ? 0 : 2 + ((n * 7) % 5);
	});
	let over = counts.reduce((sum, count) => sum + count, 0) - 1474;
	for (let at = 0; over > 0; at = (at + 1) % COUNT)
		if ((counts[at] as number) > 2 && counts[at] !== 240) {
			counts[at] = (counts[at] as number) - 1;
			over--;
		}
	for (let n = 1; n <= COUNT; n++) {
		const kind = n % 10;
		const graphId =
			kind < 5
				? "intake"
				: kind < 8
					? "customer_reading_documents"
					: kind === 8
						? "reminders"
						: "weekly_report";
		const calls = counts[n - 1] as number;
		const status: RunStatus =
			n === 60 || n === 250
				? "error"
				: n === 331
					? "interrupted"
					: n === COUNT
						? "running"
						: "success";
		runs.push(
			madeUpRun({
				graphId,
				name: `r${n + 470}`,
				startedAt: midnight + 2000 + n * step,
				calls,
				status,
				threadId: `t${Math.ceil(n / 3)}-0aa3-4f1e`,
				...(status === "error" && {
					error:
						"RateLimitError: 429 the model answered that too many tokens were asked for in this minute, try again later\n  at send (sdk.js:12)\n  at respond (graph.ts:88)",
				}),
				...(graphId === "weekly_report" && { model: "claude-haiku-5-5" }),
				...(kind === 4 &&
					calls > 3 && {
						calling: { graphId: "profile_reading", name: `r${n}`, calls: 2 },
					}),
			}),
		);
	}
	const before = Array.from({ length: 7 * 12 }, (_, index) =>
		madeUpRun({
			graphId: index % 3 ? "intake" : "weekly_report",
			name: `r${index + 100}`,
			startedAt:
				midnight -
				(7 - Math.floor(index / 12)) * 24 * 60 * MINUTE +
				(8 * 60 + (index % 12) * 47) * MINUTE,
			calls: 2 + (index % 4),
		}),
	);
	return [...before, ...runs];
}

const totalsOf = (runs: MadeUpRun[]) => ({
	runs: runs.length,
	failed: runs.filter(({ status }) => status === "error").length,
	waiting: runs.filter(({ status }) => status === "interrupted").length,
	running: runs.filter(({ status }) => status === "running").length,
	calls: runs.reduce((sum, run) => sum + run.calls, 0),
	cost: runs.reduce((sum, run) => sum + (run.cost ?? 0), 0),
	notPriced: runs.reduce((sum, run) => sum + run.notPriced, 0),
	rows: runs.reduce((sum, run) => sum + run.rows.length, 0),
});

const graphsOf = (runs: MadeUpRun[]): RangeGraph[] => {
	const held = new Map<string, RangeGraph>();
	const add = (graphId: string, nested: number) => {
		const graph = held.get(graphId) ?? { graphId, runs: 0, nested: 0 };
		held.set(graphId, {
			graphId,
			runs: graph.runs + 1,
			nested: graph.nested + nested,
		});
	};
	for (const run of runs) {
		add(run.graphId, 0);
		for (const each of run.nested) add(each.graphId, 1);
	}
	return [...held.values()].sort((one, other) => other.runs - one.runs);
};

/** Rows sent at most in one part. */
const PART_ROWS = 3000;

export class MadeUpBench {
	/** Oldest first. */
	runs: MadeUpRun[];
	activity: ActivityRow[] = [];
	recordingOn = true;
	/** Answers every range with this instead. */
	failsWith: string | undefined;
	partRows = PART_ROWS;

	constructor(runs: MadeUpRun[]) {
		this.runs = runs;
	}

	/** A run comes in, or takes the place of the one of its address; what is asked with `changed` holds it. */
	put(run: MadeUpRun): void {
		this.moves++;
		const stamped = { ...run, stamp: `${run.address}:m${this.moves}` };
		this.movedAt.set(run.address, this.moves);
		this.runs = [
			...this.runs.filter(({ address }) => address !== run.address),
			stamped,
		].sort((one, other) => one.startedAt.localeCompare(other.startedAt));
	}

	remove(address: string): void {
		this.moves++;
		this.gone.set(address, this.moves);
		this.runs = this.runs.filter((run) => run.address !== address);
	}

	private moves = 0;
	private movedAt = new Map<string, number>();
	private gone = new Map<string, number>();

	/** What the bench answers on a path of the page's; none for one it has not. */
	answerOf(path: string, query: URLSearchParams): unknown {
		if (path === "/api/state") return this.state();
		if (path === "/api/activity") return this.activity;
		const range = /^\/api\/range\/(\w+)$/.exec(path)?.[1];
		if (range) return this.range(range, query);
		const parts = path.split("/").map(decodeURIComponent);
		const [, , kind, graphId = "", name = "", what, call] = parts;
		if (kind === "state" && what === "head") return { runs: [], mismatches: 0 };
		if (kind !== "runs" || !name) return undefined;
		const run = this.runs.find(
			(each) => each.graphId === graphId && each.name === name,
		);
		const holder =
			run ??
			this.runs.find(({ nested }) =>
				nested.some((each) => each.graphId === graphId && each.name === name),
			);
		if (!holder) return undefined;
		if (what === undefined) return detailOf(holder, run ? undefined : name);
		if (what === "client")
			return {
				in: run?.input ? [{ kind: "input", value: run.input }] : [],
				out: [],
				output: run?.output ?? null,
			};
		const rows = run
			? run.rows
			: holder.rows
					.filter((row) => row.nestedRun === `${graphId}/${name}`)
					.map(({ nestedRun: _, ...row }, index) => ({
						...row,
						n: index + 1,
						number: number4(index + 1),
						address: `${graphId}/${name}/${number4(index + 1)}`,
					}));
		if (what !== "calls") return undefined;
		if (!call) return rows;
		const row = rows.find((each) => each.number === call);
		return row && callDetailOf(row);
	}

	private range(view: string, query: URLSearchParams) {
		const from = query.get("from") ?? "";
		const to = query.get("to") ?? "9999";
		const graphs = query.getAll("graph");
		const thread = query.get("thread");
		const inTime = this.runs.filter(
			(run) => run.startedAt >= from && run.startedAt < to,
		);
		const asked = inTime.filter(
			(run) =>
				(graphs.length === 0 ||
					[run.graphId, ...run.nested.map(({ graphId }) => graphId)].some(
						(id) => graphs.includes(id),
					)) &&
				(!thread || run.threadId === thread),
		);
		const changed = query.get("changed");
		const since = changed === null ? undefined : Number(changed);
		const before = query.get("before");
		const listed =
			since === undefined
				? partOf(
						before ? asked.filter((run) => run.startedAt < before) : asked,
						this.partRows,
					)
				: {
						runs: asked.filter(
							({ address }) => (this.movedAt.get(address) ?? 0) > since,
						),
					};
		const newest = this.runs.at(-1);
		const midnight = newest && new Date(newest.startedAt).setHours(0, 0, 0, 0);
		const answer: RangeAnswer<CallRow> = {
			from,
			to,
			runs: listed.runs.map(
				({ rows: _, input: __, output: ___, fullError: ____, ...run }) => run,
			),
			rows: Object.fromEntries(
				listed.runs
					.filter(({ rows }) => view === "calls" && rows.length > 0)
					.map(({ address, rows }) => [address, rows]),
			),
			nothing: Object.fromEntries(
				listed.runs
					.filter(({ rows }) => view === "calls" && rows.length === 0)
					.map(({ address }) => [address, "no model call"]),
			),
			totals: totalsOf(asked),
			graphs: graphsOf(inTime),
			stamp: String(this.moves),
			...("earlier" in listed && { earlier: listed.earlier }),
			...(since !== undefined && {
				since: String(since),
				gone: [...this.gone]
					.filter(([, at]) => at > since)
					.map(([address]) => address),
			}),
			...(asked.length === 0 &&
				midnight !== undefined && {
					newest: {
						from: isoOf(midnight),
						to: isoOf(new Date(midnight).setHours(24)),
						runs: this.runs.filter(
							({ startedAt }) => Date.parse(startedAt) >= midnight,
						).length,
					},
				}),
		};
		return answer;
	}

	private state(): InstanceState {
		const graphs = graphsOf(this.runs).map(
			({ graphId, runs, nested }): GraphState => ({
				graph_id: graphId,
				assistant_id: graphId,
				name: graphId,
				state: "up",
				runCount: runs,
				appRunCount: runs,
				...(nested && { nestedRunCounts: { intake: nested } }),
				...(graphId === "intake" && { lastRunFailed: true as const }),
			}),
		);
		return {
			project: { folder: "C:/work/shop", name: "shop" },
			langgraphConfig: null,
			servers: [
				{ url: "app:", language: "js", up: true, capture: "active", graphs },
			],
			notAttached: [],
			instance: {
				port: 47100,
				startedAt: "2026-12-20T08:00:00.000Z",
				version: "0.4.0",
			},
			runs: this.runs
				.slice(-20)
				.reverse()
				.map(
					({ graphId, name, threadId, status, startedAt, endedAt }) =>
						({
							graphId,
							name,
							threadId,
							status,
							startedAt,
							endedAt,
							byBench: false,
							startedBy: "app",
							calls: 0,
						}) as RunListing,
				),
			activity: [],
			recording: this.recordingOn
				? { on: true, id: 1, since: "2026-12-20T08:00:00.000Z" }
				: { on: false },
		} as InstanceState;
	}
}

/** The newest whole runs up to so many rows, and what is left before them. */
function partOf(runs: MadeUpRun[], most: number) {
	let rows = 0;
	let first = runs.length;
	while (first > 0) {
		const next = (runs[first - 1] as MadeUpRun).rows.length;
		if (rows > 0 && rows + next > most) break;
		rows += next;
		first--;
	}
	return {
		runs: runs.slice(first),
		...(first > 0 && {
			earlier: {
				runs: first,
				before: (runs[first] as MadeUpRun).startedAt,
			},
		}),
	};
}

function detailOf(run: MadeUpRun, nested: string | undefined): RunDetail {
	const called = run.nested.find(({ name }) => name === nested);
	const {
		rows: _,
		input: __,
		output: ___,
		fullError,
		nested: ____,
		...said
	} = run;
	return {
		...said,
		runId: `id-${run.name}`,
		tools: 0,
		callsFrom: "stream",
		readFromState: null,
		readShare: 0.42,
		captureCounts: { exact: run.calls, stream: 0, state: 0 },
		tasks: [],
		checkpoints: [],
		worktree: "C:/work/shop",
		commit: "1a2b3c4",
		...(fullError && { error: fullError }),
		...(run.status === "interrupted" && {
			threadStatus: "interrupted",
			interrupt: {
				kind: "dynamic",
				node: "ask",
				payload: { question: "Refund the whole order?", amount: 84 },
			},
		}),
		...(called && {
			graphId: called.graphId,
			name: called.name,
			address: `${called.graphId}/${called.name}`,
			startedAt: called.startedAt,
			endedAt: called.endedAt,
			calls: run.rows.filter((row) => row.nestedRun).length,
			nestedIn: {
				graphId: run.graphId,
				name: run.name,
				startedBy: "app",
				byBench: false,
				call: `${run.address}/0002`,
			},
		}),
	} as unknown as RunDetail;
}

const blockOf = (
	address: string,
	role: "user" | "assistant",
	text: string,
): CallDetail["context"][number] => ({
	address,
	role,
	type: "text",
	chars: text.length,
	cacheControl: false,
	text,
});

const callDetailOf = (row: CallRow): CallDetail => ({
	row,
	parameters: { model: row.model, maxTokens: 1024, notInStream: [] },
	context: [
		blockOf(
			"messages[0].content[0]",
			"user",
			"Where is my order? It was sent last week.",
		),
	],
	response: [
		blockOf(
			"response.content[0]",
			"assistant",
			"It left the warehouse this morning.",
		),
	],
	tools: { from: "tool_use", names: [] },
	timing: { sentMs: 0, firstContentMs: row.firstTokenMs, endedMs: row.tookMs },
	stopReason: "end_turn",
	capture: "exact",
});
