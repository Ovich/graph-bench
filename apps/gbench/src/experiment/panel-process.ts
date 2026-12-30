// The process that keeps a project's judging panel up beside its bench: it asks the bench which experiments have files
// waiting for a judge, starts the panel's agent when one has, and hands it each as a request. The agent ends when no
// request is left and costs nothing until the next; this process ends with the bench.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { invokedCommand } from "../lib/command-lines";
import { Records } from "../records";
import {
	makePanelFolder,
	type PanelProcess,
	panelProcessOf,
} from "./judging-panel";
import {
	askPanel,
	holdPanelPlace,
	type PanelAsk,
	type PanelSays,
	panelPlaceOf,
} from "./panel-place";

export interface PanelTimes {
	/** Between two looks at what waits for a judge. */
	lookMs: number;
	/** How long the bench may be away, one started again in its place, before the panel ends too. */
	awayMs: number;
	/** How long the panel's agent is held while no request comes: it hears of an orchestrator that is back only between. */
	nextMs: number;
	/** With no request at all, how long another is waited for before its agent is told it is over. */
	idleMs: number;
	/** How long an experiment's line may give nothing to judge before its orchestrator is let go. */
	quietMs: number;
	/** How long the agent has to end once told to. */
	endMs: number;
}
const TIMES: PanelTimes = {
	lookMs: 2_000,
	awayMs: 60_000,
	nextMs: 30_000,
	idleMs: 10_000,
	quietMs: 5 * 60_000,
	endMs: 2 * 60_000,
};

/** The bench, as the panel's process asks it. */
export interface PanelBench {
	/**
	 * The experiments with files no judge has; undefined when no bench is up. Asked first by a panel just started, those
	 * said to be with a judge are free too: the panel they were handed to is gone.
	 */
	waiting: (isFirst: boolean) => Promise<number[] | undefined>;
	/** An experiment's judging stopped short, and why: its files are free again. */
	stopped: (n: number, why: string) => Promise<unknown>;
}

interface Request {
	/** Its number: an experiment may be asked again before its first orchestrator is known to be back. */
	id: number;
	isTaken: boolean;
	/** When its line last gave files, or it was asked. */
	gaveAt: number;
}

const stopTree = (pid: number): void => {
	if (process.platform === "win32")
		Bun.spawnSync(["taskkill", "/PID", String(pid), "/T", "/F"], {
			windowsHide: true,
		});
	else process.kill(pid);
};

/** Keeps the panel of `project` up as long as its bench; at once over when another process does already. */
export async function keepPanel(
	project: { id: string; recordsFolder: string },
	/** Read as each agent starts: its settings may have changed since the last. */
	panel: () => PanelProcess,
	bench: PanelBench,
	times: PanelTimes = TIMES,
): Promise<void> {
	const place = panelPlaceOf(project);
	const requests = new Map<number, Request>();
	/** Those stopped short: asked again only when the panel's line is. */
	const stopped = new Map<number, string>();
	let asks = 0;
	let isEnded = false;
	let agent: { pid: number; isTold: boolean } | undefined;
	let changed = Promise.withResolvers<void>();
	const change = () => {
		changed.resolve();
		changed = Promise.withResolvers();
	};
	const over = async (n: number, why?: string) => {
		requests.delete(n);
		if (why !== undefined) {
			stopped.set(n, why);
			await bench.stopped(n, why).catch(() => {});
		}
		change();
	};

	const runAgent = async () => {
		const { command, folder, env, stdin, settings } = panel();
		makePanelFolder({ folder, settings });
		// Claude Code opens to its session no folder that isn't there yet
		mkdirSync(Compare.judgesFolder(project), { recursive: true });
		const [program = "", ...args] = command;
		const started = Bun.spawn([Bun.which(program) ?? program, ...args], {
			cwd: folder,
			env: { ...env, [PANEL_PLACE_KEY]: place },
			stdin: new Blob([stdin]),
			stdout: "pipe",
			stderr: "pipe",
			windowsHide: true,
		});
		const mine = { pid: started.pid, isTold: false };
		agent = mine;
		const [out, err, exit] = await Promise.all([
			new Response(started.stdout).text(),
			new Response(started.stderr).text(),
			started.exited,
		]);
		const words = [
			exit ? `exit ${exit}` : "",
			out.trim(),
			exit ? err.trim() : "",
		]
			.filter(Boolean)
			.join(": ");
		// its last words, a judge's saw: lines among them
		writeFileSync(join(folder, "last.txt"), `${words}\n`);
		// one that came as it was ending waits for the next agent
		for (const [n, { isTaken }] of [...requests])
			if (isTaken || !mine.isTold)
				await over(n, `the panel's agent ended: ${words || "it said nothing"}`);
		agent = undefined;
		change();
	};

	/** Tells the agent it is over; one that goes on all the same is stopped. */
	const told = (): PanelSays => {
		if (agent && !agent.isTold) {
			const mine = agent;
			mine.isTold = true;
			setTimeout(() => {
				if (agent === mine) stopTree(mine.pid);
			}, times.endMs).unref();
		}
		return { isOver: true };
	};

	const next = async (): Promise<PanelSays> => {
		const until = Date.now() + times.nextMs;
		let idleSince = Date.now();
		for (;;) {
			if (agent?.isTold) return told();
			for (const [n, request] of requests)
				if (!request.isTaken) {
					request.isTaken = true;
					return { n, id: request.id };
				}
			const now = Date.now();
			if (requests.size) idleSince = now;
			else if (now - idleSince >= times.idleMs) return told();
			if (now >= until) return {};
			await Promise.race([
				changed.promise,
				Bun.sleep(Math.min(until, idleSince + times.idleMs) - now),
			]);
		}
	};

	const answered = async (asked: PanelAsk): Promise<PanelSays> => {
		if (asked.ask === "next") return next();
		if (asked.ask === "end") {
			isEnded = true;
			change();
			return {};
		}
		if (asked.ask === "again") {
			const why = [...stopped]
				.map(([n, each]) => `exp:${n}: ${each}`)
				.join("; ");
			stopped.clear();
			change();
			return why ? { why } : {};
		}
		if (asked.ask === "done") {
			for (const [n, { id }] of requests)
				if (id === asked.id)
					await over(
						n,
						asked.why || "its orchestrator ended before the judging did",
					);
			return {};
		}
		const request = requests.get(asked.n);
		if (!request) return {};
		if (asked.files) request.gaveAt = Date.now();
		else if (asked.exit === EXIT.done) await over(asked.n);
		else if (asked.exit !== EXIT.stillRunning) await over(asked.n, asked.text);
		else if (Date.now() - request.gaveAt > times.quietMs) {
			// no fault: its next files are a request of their own
			await over(asked.n);
			return { isOver: true };
		}
		return {};
	};

	const server = await holdPanelPlace(place, answered);
	if (!server) return;
	let seenAt = Date.now();
	let isFirst = true;
	while (!isEnded && Date.now() - seenAt < times.awayMs) {
		const waiting = await bench.waiting(isFirst).catch(() => undefined);
		if (waiting) {
			seenAt = Date.now();
			isFirst = false;
		}
		for (const n of waiting ?? [])
			if (!requests.has(n) && !stopped.has(n)) {
				requests.set(n, { id: ++asks, isTaken: false, gaveAt: Date.now() });
				change();
			}
		if (requests.size && !agent)
			void runAgent().catch(async (error: Error) => {
				agent = undefined;
				for (const n of [...requests.keys()]) await over(n, error.message);
			});
		await Promise.race([changed.promise, Bun.sleep(times.lookMs)]);
	}
	if (agent) stopTree(agent.pid);
	server.close();
}

/** In the environment of the panel's agent and of all it runs: where its process is asked. */
export const PANEL_PLACE_KEY = "GBENCH_PANEL";

/** The hidden verb of that process. */
export const PANEL_VERB = "__panel";

/** Keeps up the panel of the project at `folder`. */
export async function servePanel(
	folder: string,
	bench: PanelBench,
): Promise<void> {
	const project = Records.readFor(folder, {}, (records) => records.project);
	if (project) await keepPanel(project, () => panelProcessOf(project), bench);
}

/** The panel's agent asks its next request, in words. */
export async function nextRequestText(place: string): Promise<string> {
	const says = await askPanel(place, { ask: "next" });
	if (!says || says.isOver) return "over: no request is left";
	return says.n === undefined
		? "none came yet: the same command again"
		: `request ${says.id}: ${invokedCommand()} judge --exp ${says.n}`;
}

/** One orchestrator is back: said to the panel's process, which stops its request if it was not over. */
export const saidDone = (place: string, id: number, why: string) =>
	askPanel(place, { ask: "done", id, why });

/** The bench of the project at `folder` was stopped. */
export async function endPanel(folder: string): Promise<void> {
	const project = Records.readFor(folder, {}, (records) => records.project);
	if (project) await askPanel(panelPlaceOf(project), { ask: "end" });
}

/** What `gbench judge` answers an orchestrator, told to the panel's process; its words, when it must stop instead. */
export async function toldPanel(
	place: string,
	n: number,
	{ exit, text, data }: VerbAnswer,
): Promise<string | undefined> {
	const { files: given = [], withJudges = 0 } = (data ?? {}) as {
		files?: string[];
		withJudges?: number;
	};
	// a file a judge is still reading is work, however long the reading takes
	const files = given.length || withJudges;
	const says = await askPanel(place, { ask: "gave", n, files, exit, text });
	return says?.isOver
		? "no file came for a while: end here; its next files are another request"
		: undefined;
}
