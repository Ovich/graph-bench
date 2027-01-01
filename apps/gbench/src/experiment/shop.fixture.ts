// A made-up shop for the tests of an experiment: a git repository whose one step writes a reply, its recorded
// conversations, a sender that "replays" what a commit's `reply.txt` says, and judges that answer by a fixed rule. No
// server, no model, $0.

import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { VerbAnswer } from "@graph-bench/contracts";
import { setDailyBudget } from "../cost/daily-budget";
import { git } from "../lib/git-fixture";
import { localDayOf } from "../lib/local-time";
import type { VerbContext } from "../lib/verb-handler";
import { type CaseRecord, Records, type SampleRecord } from "../records";
import { ReplayEnded } from "../replay";
import { finishVerbOf } from "./finish-verb";
import { judgeVerbOf } from "./judge-verb";
import { casesDrawn } from "./reading/waves";
import type { ReplaySender } from "./replays";
import { startVerb } from "./start-verb";
import { tryVerbOf } from "./try-verb";
import { Work } from "./work";
import type { Ways } from "./working";

export const MODEL = "claude-haiku-5-5";
/** What every conversation ran with, and cannot be replayed without. */
export const CONFIG = { shop: "The shop" };
export const FILE = `person:
  see: Customers learn when their order arrives
  final: shop/send
  work_on: shop/write
agent:
  cases: {}
  better:
    says when: Which reply tells the customer sooner when the order arrives?
  must not worsen:
    kind: Which reply would you rather receive?
    length: { check: words 2-12 }
  safe to replay: [write, send]
`;

/** What each question's stand-in judge likes, by the text alone: the same output is judged the same wherever it is. */
const saysWhen = (text: string) =>
	text.includes("Monday") ? -text.indexOf("Monday") : -99;
const kind = (text: string) => (text.match(/thank|sorry/gi) ?? []).length;
const facts = (text: string) => Number(!text.includes("10 %"));
const LIKES: Record<string, (text: string) => number> = {
	"says when": saysWhen,
	kind,
	facts,
	// the same questions under names as long as a real project's: the page's specs read how wide a criterion's name is
	"clear-to-trade-recruiter": saysWhen,
	"recruiter-would-rather-receive": kind,
	"claims-shown-not-asserted": facts,
};

/** `firstOnTie`: a judge that, seeing nothing between the two, picks the one shown first (T146). */
export function answerJudgeFile(
	path: string,
	{ firstOnTie = false }: { firstOnTie?: boolean } = {},
): void {
	const text = readFileSync(path, "utf8");
	const likes =
		LIKES[/^criterion: ([^:(]+?)(?: \(first\))?:/m.exec(text)?.[1] ?? ""];
	if (!likes) throw new Error(`no stand-in judge for ${path}`);
	const pairs = [
		...text.matchAll(
			/^(p-[0-9a-f]{8})\n {2}output A:\n {4}(.*)\n {2}output B:\n {4}(.*)$/gm,
		),
	].map(([, pair, a = "", b = ""]) => {
		const apart = likes(a) - likes(b);
		return {
			pair,
			read: "whole",
			why: "by rule",
			pick: apart ? (apart > 0 ? "A" : "B") : firstOnTie ? "A" : "tie",
		};
	});
	const replies = [
		...text.matchAll(/^(r-[0-9a-f]{8})\n {2}output:\n {4}(.*)$/gm),
	].map(([, reply, shown = ""]) => ({
		reply,
		read: "whole",
		why: "by rule",
		answer: likes(shown) ? "yes" : "no",
		grade: likes(shown) ? 5 : 2,
	}));
	writeFileSync(
		path.replace(/\.txt$/, ".jsonl"),
		[...pairs, ...replies].map((each) => JSON.stringify(each)).join("\n"),
	);
}

/** Answered as the judging panel has it: the file was handed to it, and is free again. */
export function answerAsPanel(records: Records, path: string) {
	const handed = Work.handed(records);
	if (!handed.has(path)) handed.set(path, { at: 0, times: 0 });
	Work.keepHanded(records);
	answerJudgeFile(path);
}

type Said = (caseName: string, version: string) => string | undefined;

export interface Shop {
	folder: string;
	records: Records;
	context: VerbContext<Records>;
	/** The records closed, their file changed, and opened again. */
	reopened: (change: (file: string) => void) => void;
	/** The experiment's file, and the same written anew: `cases: {}` in it becomes the list of the runs recorded, `r1` filled
	 * by `shop/r1` and so on. */
	path: string;
	write: (text: string, to?: string) => void;
	/** A worktree whose step answers this; `null`: it throws. Its last commit says what it is. */
	worktree: (name: string, reply: string | null, from?: string) => string;
	/** The same in a checkout there is, the shop's own too: its next commit. */
	commit: (worktree: string, reply: string) => void;
	/** `file`: another than the experiment's own. */
	start: (
		flags?: Record<string, string | boolean>,
		file?: string,
	) => Promise<VerbAnswer>;
	/** With no `cases` said and none used yet, on the first six. */
	tryIt: (
		worktree: string,
		flags?: Record<string, string | boolean>,
	) => Promise<VerbAnswer>;
	/** The experiment ends with what was learnt. */
	finish: () => Promise<VerbAnswer>;
	/** `finish <version> --confirm`, on so many cases no version has run on. */
	confirm: (worktree: string, cases?: string) => Promise<VerbAnswer>;
	/** A judging panel until nothing is left: the files it was given. */
	judging: () => Promise<string[]>;
	/** Both at once, as an agent sends them. */
	judged: (line: Promise<VerbAnswer>) => Promise<VerbAnswer>;
	/** More runs, each a case the file lists from then on where it can be replayed; `commit`, the one they ran on. */
	record: (
		count: number,
		threadOf?: (n: number) => string,
		commit?: string,
		/** Played in an app whose capture is off: no model call of them is kept. */
		isCaptureOff?: boolean,
	) => void;
	/** The cases its versions were asked to run on, by name. */
	cases: () => string[];
	/** The ids replayed so far, in order. */
	sent: string[];
	ways: Ways & {
		onReplay?: (id: string) => void;
		/** What a replay's model call of a version was sent; not recorded unless told. */
		requestOf?: (version: string) => unknown;
		/** Why a case crashes on a version; none: it runs. */
		crashOn?: Said;
		/** What a replay of a version costs; `PRICE`, as recorded, unless told. */
		costOf?: (version: string) => number;
		/** What the last step makes of a reply, and whether it was seen using its words; as it sends it, unless told. */
		sendOf?: (reply: string) => { output: unknown; isUsing: boolean };
	};
}

export interface ShopMade {
	conversations?: number;
	dollars?: number;
	/** The runs where the step called no model. */
	silent?: readonly number[];
	threadOf?: (n: number) => string;
	/** Its stand-in judges pick the output shown first where they see nothing between the two. */
	firstOnTie?: boolean;
	/** When its records' clock starts, a second a record from there: a fixed morning, unless a page watched live needs now. */
	clockFrom?: number;
	/** Its records' clock whole, in place of `clockFrom`'s: the system's, for a test that moves it (D4-2). */
	clock?: () => Date;
}

const PRICE = 0.01;

const threadOfItsOwn = (n: number): string => `thread-${n}`;

/** `cases: {}`, as `FILE` has it. */
const NO_LIST = "  cases: {}\n";

/** Runs listed as cases, each by its run's name. */
export const listOf = (runs: readonly string[], graph = "shop"): string =>
	runs.length
		? [
				"  cases:",
				...runs.map(
					(run) =>
						`    ${run}: { shows: "what ${run} asked", run: ${graph}/${run} }`,
				),
				"",
			].join("\n")
		: NO_LIST;

let repository: string | undefined;
/** The shop's repository at its first commit, made once and copied for each shop: git's own processes are most of a test. */
function repositoryMade(): string {
	if (repository) return repository;
	const folder = mkdtempSync(join(tmpdir(), "gbench-shop-made-"));
	writeFileSync(join(folder, "reply.txt"), "thank you, it comes Monday");
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ replay: { shop: { requires: ["configurable.shop"] } } }),
	);
	git(folder, "init", "-q", "-b", "main");
	git(folder, "add", ".");
	git(folder, "commit", "-qm", "the shop");
	repository = folder;
	return folder;
}

export function shopWith({
	conversations = 12,
	dollars = 50,
	silent = [],
	threadOf = threadOfItsOwn,
	firstOnTie = false,
	clockFrom = Date.parse("2026-12-19T10:00:00Z"),
	clock: clockGiven,
}: ShopMade = {}): Shop {
	const root = mkdtempSync(join(tmpdir(), "gbench-shop-"));
	const folder = join(root, "shop");
	cpSync(repositoryMade(), folder, { recursive: true });
	// a graph nothing is recorded of is known by the config that serves it
	if (!conversations) {
		writeFileSync(
			join(folder, "langgraph.json"),
			JSON.stringify({ graphs: { shop: "./shop.ts:graph" } }),
		);
		git(folder, "add", ".");
		git(folder, "commit", "-q", "--amend", "--no-edit");
	}
	let second = 0;
	const clock = clockGiven ?? (() => new Date(clockFrom + second++ * 1000));
	/** The day read off its clock, never a tick of it: what is timed by the clock's ticks stays so. */
	const opened = () =>
		Object.assign(Records.open(folder, { home: root, clock }), {
			today: () =>
				localDayOf(clockGiven?.() ?? new Date(clockFrom + second * 1000)),
		});
	let records: Records = opened();
	recordConversations(records, conversations, {
		silent,
		threadOf,
	});
	if (dollars) setDailyBudget(records, dollars, "go on", clock().toISOString());
	const path = join(folder, "experiment.yaml");
	const listed = runsFrom(1, conversations).filter(
		(run) => !silent.some((n) => run === `r${n}`),
	);
	let list = listOf(listed);
	const write = (text: string, to = path) =>
		writeFileSync(
			to,
			text.replace(NO_LIST, () => list),
		);
	write(FILE);
	const context: VerbContext<Records> = {
		folder,
		clock,
		authHeader: undefined,
		records,
		// as the CLI, it hears a line's words as they are said
		say: () => undefined,
	};
	const sent: string[] = [];
	const ways: Shop["ways"] = {
		wait: { pollMs: 5, takenMs: 4_000, answerMs: 4_000 },
	};
	ways.sender = (its, { through }) =>
		senderOf(its, sent, {
			...(through ? { through } : {}),
			onReplay: (id) => ways.onReplay?.(id),
			crashOn: (...on) => ways.crashOn?.(...on),
			paidOn: (version) => ways.costOf?.(version) ?? PRICE,
			requestOf: (version) => ways.requestOf?.(version),
			sendOf: (reply) =>
				ways.sendOf?.(reply) ?? { output: `${reply}, the shop`, isUsing: true },
		});
	const request = (
		verb: "start" | "try" | "finish",
		typed?: string,
		flags = {},
	) => ({
		verb,
		args: typed ? [resolve(folder, typed)] : [],
		...(typed ? { typed } : {}),
		flags,
		folder,
	});
	const judging = async () => {
		const given: string[] = [];
		const judge = judgeVerbOf({ answerMs: 2_000, startMs: 150, pollMs: 5 });
		for (;;) {
			const answer = await judge(context);
			const { files } = (answer.data ?? {}) as { files?: string[] };
			for (const file of files ?? []) {
				given.push(file);
				answerJudgeFile(file, { firstOnTie });
			}
			if (!files && answer.exit === 0) return given;
		}
	};
	return {
		folder,
		get records() {
			return records;
		},
		context,
		reopened: (change) => {
			const { recordsFolder } = records.project;
			records.close();
			change(join(recordsFolder, "records.sqlite"));
			records = opened();
			context.records = records;
		},
		path,
		write,
		worktree: (name, reply, from = "main") => {
			const made = join(root, name);
			git(folder, "worktree", "add", "-q", "-b", name, made, from);
			writeFileSync(join(made, "reply.txt"), reply ?? "");
			git(made, "commit", "-qam", `it says: ${reply ?? "nothing"}`);
			return made;
		},
		commit: (worktree, reply) => {
			writeFileSync(join(worktree, "reply.txt"), reply);
			git(worktree, "commit", "-qam", `it says: ${reply}`);
		},
		start: (flags, file = path) =>
			startVerb(context, request("start", file, flags)),
		tryIt: (made, flags = {}) => {
			const [newest] = records.experiments.list();
			const isFirst = newest && !casesDrawn(newest.setup).length;
			return tryVerbOf(ways)(
				context,
				request("try", made, {
					...(isFirst && !flags.only ? { cases: "6" } : {}),
					...flags,
				}),
			);
		},
		finish: () => finishVerbOf(ways)(context, request("finish")),
		confirm: (made, cases) =>
			finishVerbOf(ways)(
				context,
				request("finish", made, { confirm: true, ...(cases ? { cases } : {}) }),
			),
		judging,
		record: (count, threadOf, commit, isCaptureOff) => {
			records.recordings.stop();
			const first = records.runs.list({ limit: 1_000 }).length;
			recordConversations(records, count, {
				first,
				...(threadOf ? { threadOf } : {}),
				...(commit ? { commit } : {}),
				...(isCaptureOff ? { isCaptureOff } : {}),
			});
			// a run without its model calls can't be a case
			if (isCaptureOff) return;
			const before = list;
			listed.push(...runsFrom(first + 1, count));
			list = listOf(listed);
			writeFileSync(
				path,
				readFileSync(path, "utf8").replace(before, () => list),
			);
		},
		cases: () => {
			const [newest] = records.experiments.list();
			return newest ? casesDrawn(newest.setup) : [];
		},
		judged: async (line) => (await Promise.all([line, judging()]))[0],
		sent,
		ways,
	};
}

const runsFrom = (first: number, count: number): string[] =>
	Array.from({ length: count }, (_, at) => `r${first + at}`);

/** What each step wrote, as recorded. */
const RESULTS: Record<string, unknown> = {
	plan: { topic: "when it comes" },
	write: { reply: "thank you for writing, it comes Monday" },
	send: { sent: "thank you for writing, it comes Monday. The shop" },
};

/** So many conversations of one recorded run each: `plan`, then `write`, which calls the model, then `send`. */
export function recordConversations(
	records: Records,
	count: number,
	{
		graph = "shop",
		silent = [],
		threadOf = threadOfItsOwn,
		first = 0,
		config = CONFIG,
		commit = "",
		isCaptureOff = false,
		askedOf = (n) => `question of r${n}`,
	}: Pick<ShopMade, "silent" | "threadOf"> & {
		graph?: string;
		/** What they ran with; null: nothing. */
		config?: Record<string, unknown> | null;
		/** How many runs there are before. */
		first?: number;
		commit?: string;
		isCaptureOff?: boolean;
		/** What the n-th asked; its own words unless told. */
		askedOf?: (n: number) => string;
	} = {},
): void {
	records.recordings.start();
	// the last first: r1 is the newest of them
	for (let n = first + count; n > first; n--)
		recordRun(records, { graphId: graph, name: `r${n}` }, threadOf(n), {
			isCalling: !silent.includes(n) && !isCaptureOff,
			byBench: !isCaptureOff,
			topic: askedOf(n),
			config,
			commit,
		});
}

function recordRun(
	records: Records,
	run: { graphId: string; name: string },
	threadId: string,
	{
		isCalling,
		byBench,
		topic,
		config,
		commit,
	}: {
		isCalling: boolean;
		byBench: boolean;
		topic: string;
		config: Record<string, unknown> | null;
		commit: string;
	},
): void {
	records.runs.create({
		...run,
		runId: `run-${run.name}`,
		threadId,
		startedBy: byBench ? "graph-bench" : "unknown",
		byBench,
		worktree: "",
		commit,
		input: { topic },
		...(config ? { config } : {}),
	});
	records.runs.update(run, { status: "success" } as never);
	const asked = { topic };
	const states = [{}, asked, { ...asked, reply: "x" }];
	["plan", "write", "send"].forEach((node, step) => {
		records.state.addCheckpoint(run, {
			namespace: "",
			checkpointId: `c${step}`,
			step,
			next: [node],
			values: states[step],
			createdAt: "2026-12-19T10:00:00Z",
		});
		records.state.addTaskInput(run, {
			taskId: `${run.name}-${node}`,
			namespace: "",
			node,
			step: step + 1,
			input: states[step],
		});
		records.state.setTaskResult(run, {
			taskId: `${run.name}-${node}`,
			namespace: "",
			node,
			step: step + 1,
			result: RESULTS[node],
		});
	});
	if (isCalling)
		records.calls.add(run, {
			kind: "model",
			n: 1,
			node: "write",
			path: ["write"],
			step: 2,
			model: MODEL,
			usage: { input_tokens: 1000, output_tokens: 1800, total_tokens: 2800 },
			context: [],
			state: "ended",
			source: "live",
		} as never);
}

/** What each commit says, whatever its folder holds since; a commit's words never change. */
const replies = new Map<string, string>();

/** The worktree's own words as the step's output; an empty `reply.txt` throws, as code that fails does. */
function senderOf(
	records: Records,
	sent: string[],
	{
		through,
		onReplay,
		crashOn,
		paidOn,
		sendOf,
		requestOf,
	}: {
		through?: string;
		onReplay: (id: string) => void;
		crashOn: Said;
		paidOn: (version: string) => number;
		sendOf: (reply: string) => { output: unknown; isUsing: boolean };
		requestOf: (version: string) => unknown;
	},
): ReplaySender {
	const replyOf = (version: string) => {
		const commit = records.versions.get(version)?.commit ?? "";
		const reply =
			replies.get(commit) ??
			git(records.project.folder, "show", `${commit}:reply.txt`);
		replies.set(commit, reply);
		return reply;
	};
	return {
		check: async (_, version) => ({ version }) as never,
		replay: async (_, found: CaseRecord, id) => {
			onReplay(id);
			sent.push(id);
			if (!Bun.deepEquals(found.configurable, CONFIG))
				throw new Error(
					`${id} is replayed without the config it was recorded with`,
				);
			const version = id.split("/")[2] as string;
			const [said = "", model = MODEL] = replyOf(version).split(" by ");
			// no two replays are the same, as a model's are not
			const reply = said && `${said} (${id.split("/")[3]})`;
			const sample: Omit<SampleRecord, "at"> = {
				id,
				caseName: found.name,
				version,
				commit: records.versions.get(version)?.commit ?? "",
				...(through ? { through } : {}),
				nodes: reply
					? [
							{ node: "write", output: reply },
							...(through ? [{ node: through, ...sendOf(reply) }] : []),
						]
					: [],
				sources: found.input,
				calls: [
					{
						node: "write",
						step: "write",
						model,
						usage: {},
						cost: model.endsWith("-next") ? null : paidOn(version),
						cache: { read: 0, write: 0 },
						response: { content: reply },
						...(requestOf(version) === undefined
							? {}
							: { request: requestOf(version) }),
					},
					// T48: a call the API refused (429) before the one that answered: no usage, not billed
					...(model.endsWith("-refused")
						? [
								{
									node: "write",
									step: "write",
									model: MODEL,
									usage: null,
									cost: null,
									cache: { read: 0, write: 0 },
								},
							]
						: []),
				],
				cost: paidOn(version),
				cache: { read: 0, write: 0 },
				ms: 1,
			};
			const crash = crashOn(found.name, version);
			if (reply && !crash) return sample;
			throw new ReplayEnded(
				{
					kind: "crashed",
					sample: { ...sample, failed: crash ?? "Error: no reply.txt" },
				},
				"it failed",
			);
		},
		estimate: () => ({ cost: PRICE, unpricedModels: [] }),
	};
}
