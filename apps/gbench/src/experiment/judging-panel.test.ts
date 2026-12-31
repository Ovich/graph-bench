// The judging panel's process: named for its project and experiment, away from the person's settings, words and key, in
// an empty folder among the experiment files; another agent in its place gets the same instructions on its standard input.
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GBENCH_VERSION } from "../lib/version";
import { Records } from "../records";
import { makePanelFolder, panelAnswer, panelProcessOf } from "./judging-panel";
import {
	askPanel,
	holdPanelPlace,
	isPanelUp,
	panelPlaceOf,
} from "./panel-place";
import { keepPanel } from "./panel-process";

const root = mkdtempSync(join(tmpdir(), "gbench-panel-"));
const homeBefore = process.env.GBENCH_HOME;
// what the panel reads its experiment from is the home's
beforeAll(() => {
	process.env.GBENCH_HOME = join(root, "home");
});
afterAll(() => {
	if (homeBefore === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = homeBefore;
	// a process that just ended may hold its folder a moment more
	rmSync(root, { recursive: true, force: true, maxRetries: 20 });
});

/** A project whose panel is `agent`, a script, else Claude Code. */
function project(name: string, agent = "") {
	const folder = join(root, name);
	const at = join(folder, "experiments", "judging-panel");
	mkdirSync(join(folder, ".git"), { recursive: true });
	mkdirSync(at, { recursive: true });
	writeFileSync(
		join(folder, "langgraph.json"),
		'{ "graphs": { "a": "./a.ts:a" } }',
	);
	const says = (script: string) => writeFileSync(join(at, "agent.mjs"), script);
	if (agent) {
		says(agent);
		writeFileSync(
			join(folder, "gbench.json"),
			'{ "judges": { "command": "bun ./agent.mjs" } }',
		);
	}
	const records = Records.open(folder, { clock: () => new Date() });
	return { folder, at, says, records, project: records.project };
}

const after = (command: string[], flag: string) =>
	command[command.indexOf(flag) + 1] ?? "";

test("Claude Code, when nothing else is asked: a named session with none of the person's settings, and no key", () => {
	const { folder, records, project: shop } = project("shop");
	const {
		command,
		env,
		stdin,
		settings,
		folder: at,
	} = panelProcessOf(shop, {
		PATH: "p",
		ANTHROPIC_API_KEY: "placeholder",
		ANTHROPIC_AUTH_TOKEN: "placeholder",
		GBENCH_ANTHROPIC_API_KEY: "placeholder",
	});
	expect(at).toBe(join(folder, "experiments", "judging-panel"));
	expect(after(command, "--name")).toBe("judging panel · shop");
	expect(after(command, "--setting-sources")).toBe("");
	expect(command).toContain("--strict-mcp-config");
	expect(env).toEqual({ PATH: "p" });
	// what the panel is told first is what its judges are given of a conversation
	expect(stdin).toBe("Begin.");
	const { judge, orchestrator } = JSON.parse(after(command, "--agents"));
	expect(judge.tools).toEqual(["Read", "Write"]);
	expect(orchestrator.tools).toEqual(["Agent", "Bash", "Write"]);
	// its settings are a file of its folder, its orchestrators' and its judges' too, git told to leave it alone
	expect(after(command, "--settings")).toBe("settings.json");
	makePanelFolder({ folder: at, settings });
	expect(readFileSync(join(at, ".gitignore"), "utf8")).toBe("*\n");
	const { permissions, sandbox, autoMemoryEnabled, includeGitInstructions } =
		JSON.parse(readFileSync(join(at, "settings.json"), "utf8"));
	expect(sandbox).toMatchObject({
		enabled: true,
		allowUnsandboxedCommands: false,
		// no sandbox on Windows itself: asked for, Claude Code would not start
		failIfUnavailable: process.platform !== "win32",
	});
	// the commands it may run are the ones it is told to
	expect(permissions.allow).toEqual([
		"Bash(gbench judge --exp *)",
		"Bash(gbench __panel-next)",
		"Bash(gbench __panel-done *)",
	]);
	expect(autoMemoryEnabled).toBe(false);
	// the last commits say what was changed
	expect(includeGitInstructions).toBe(false);
	expect(permissions.blockReadsOutsideWorkingDirectories).toBe(true);
	// a comparison's setup, beside its folder, names the versions
	expect(permissions.deny[0]).toEndWith("/judges/*.md)");
	// a rule on the answers' files would keep the judges from writing them: Claude Code writes nothing it may not read
	expect(permissions.deny.join()).not.toContain("jsonl");
	expect(permissions.deny).toContain("Agent(general-purpose)");
	expect(after(command, "--add-dir")).toBe(
		join(records.project.recordsFolder, "judges"),
	);
	records.close();
});

const TIMES = {
	lookMs: 20,
	awayMs: 300,
	nextMs: 400,
	idleMs: 150,
	quietMs: 200,
	endMs: 400,
};

/** An agent in the panel's place, spoken to over its process's own place; `does` is its body, `ask` in hand. */
const agentThat = (does: string) =>
	`import { askPanel } from ${JSON.stringify(join(import.meta.dir, "panel-place.ts"))};
import { appendFileSync } from "node:fs";
const ask = (asked) => askPanel(process.env.GBENCH_PANEL, asked);
const note = (word) => appendFileSync("noted.txt", word + " ");
const gave = (n, exit, files = 0) => ask({ ask: "gave", n, files, exit, text: "3 files given up" });
await Bun.write("told.txt", await Bun.stdin.text());
note("began");
${does}`;
/** Takes requests until it is over, each worked on beside the others. */
const TAKES = `const works = [];
for (;;) {
	const { id, n, isOver } = await ask({ ask: "next" });
	if (isOver) break;
	if (n) works.push(work(n, id));
}
await Promise.all(works); note("over"); console.log("saw: one line");`;

/** The panel kept up over a bench where `waiting` wait, until `until`; the bench then gone, it ends. */
async function keptUp(
	{ project: its }: ReturnType<typeof project>,
	waiting: Set<number>,
	until: (stopped: Map<number, string>) => boolean,
) {
	const stopped = new Map<number, string>();
	let isUp = true;
	const kept = keepPanel(
		its,
		() => panelProcessOf(its),
		{
			isUp: () => isUp,
			stopped: async (n, why) => {
				stopped.set(n, why);
			},
		},
		TIMES,
	);
	const began = Date.now();
	// as their lines do, each told again while it waits
	while (!until(stopped) && Date.now() - began < 15_000) {
		for (const n of waiting)
			await askPanel(panelPlaceOf(its), { ask: "judge", n });
		await Bun.sleep(20);
	}
	const wasReached = until(stopped);
	isUp = false;
	await kept;
	expect(wasReached).toBe(true);
	return stopped;
}
const notedIn = (at: string) =>
	existsSync(join(at, "noted.txt"))
		? readFileSync(join(at, "noted.txt"), "utf8")
		: "";

test("one agent for the project: each experiment with files is a request of its own, two at once; it ends when none is left, another starts for the next", async () => {
	const shop = project(
		"two",
		agentThat(`const work = async (n) => {
	note("in" + n); await gave(n, 0, 4); await Bun.sleep(200); note("out" + n); await Bun.write("judged" + n, ""); await Bun.sleep(150); await gave(n, 0);
};
${TAKES}`),
	);
	const waiting = new Set([1, 2]);
	const judged = (n: number) => existsSync(join(shop.at, `judged${n}`));
	const stopped = await keptUp(shop, waiting, () => {
		for (const n of waiting) if (judged(n)) waiting.delete(n);
		if (notedIn(shop.at).endsWith("over ") && !judged(3)) waiting.add(3);
		return notedIn(shop.at).split("over").length === 3;
	});
	expect(stopped.size).toBe(0);
	const noted = notedIn(shop.at);
	expect(noted).toMatch(
		/^began in1 in2 out\d out\d over began in3 out3 over $/,
	);
	expect(readFileSync(join(shop.at, "last.txt"), "utf8")).toContain("saw:");
	// told as another agent is: its instructions whole, on its standard input
	expect(readFileSync(join(shop.at, "told.txt"), "utf8")).toContain(
		"A judge is an agent told this before its file",
	);
	shop.records.close();
}, 30_000);

test("one stopped short is said with its reason and left alone, the other goes on; asked again, it is tried again", async () => {
	const shop = project(
		"short",
		agentThat(`const work = async (n, id) => {
	note("in" + n);
	if (n === 1) return gave(n, 1);
	if (n === 2) return ask({ ask: "done", id, why: "limit reached until 5 pm" });
	await gave(n, 0, 1); await Bun.sleep(300); note("out" + n); await Bun.write("judged", ""); await gave(n, 0);
};
${TAKES}`),
	);
	const waiting = new Set([1, 2, 3]);
	let again: Awaited<ReturnType<typeof askPanel>>;
	const stopped = await keptUp(shop, waiting, () => {
		if (!existsSync(join(shop.at, "judged"))) return false;
		waiting.delete(3);
		if (notedIn(shop.at).endsWith("over ") && !again) {
			again = {};
			void askPanel(panelPlaceOf(shop.project), {
				ask: "again",
				version: GBENCH_VERSION,
			}).then((says) => {
				again = says;
			});
		}
		return notedIn(shop.at).split("in1").length === 3;
	});
	expect(stopped.get(1)).toBe("3 files given up");
	expect(stopped.get(2)).toBe("limit reached until 5 pm");
	expect(stopped.has(3)).toBe(false);
	expect(again?.why).toContain("exp:1: 3 files given up");
	shop.records.close();
}, 30_000);

test("an agent that can't work says why, once; two processes for one project are one panel, another project's is its own", async () => {
	const shop = project(
		"locked",
		'console.error("not logged in"); process.exit(3);',
	);
	const stopped = await keptUp(shop, new Set([1]), (all) => all.has(1));
	expect(stopped.get(1)).toBe("the panel's agent ended: exit 3: not logged in");
	const other = project("other");
	const isHeld = await holdPanelPlace(
		panelPlaceOf(shop.project),
		async () => ({}),
	);
	// it ends at once: the place is held
	await keepPanel(
		shop.project,
		() => panelProcessOf(shop.project),
		{ isUp: () => true, stopped: async () => {} },
		TIMES,
	);
	const its = await holdPanelPlace(
		panelPlaceOf(other.project),
		async () => ({}),
	);
	expect(its).toBeDefined();
	for (const place of [isHeld, its]) place?.close();
	for (const { records } of [shop, other]) records.close();
}, 30_000);

test("gbench judge --panel: started once, up at once; no agent on the PATH, it says how to name another", async () => {
	const shop = project("line", "0;");
	let starts = 0;
	const start = () => {
		starts++;
		void holdPanelPlace(panelPlaceOf(shop.project), async () => ({
			why: "exp:2: not logged in",
		})).then((held) => {
			place = held;
		});
	};
	let place: Awaited<ReturnType<typeof holdPanelPlace>>;
	const up = await panelAnswer(shop.folder, start);
	expect(up).toMatchObject({ exit: 0, next: ["gbench show"] });
	expect(up?.text).toStartWith("judging panel · line is up");
	expect(up?.text).toContain("exp:2: not logged in");
	await panelAnswer(shop.folder, start);
	expect(starts).toBe(1);
	place?.close();
	shop.records.close();
});

test("judges reading for long are work; an experiment with nothing to give for long is let go, and is no failure", async () => {
	const says = (n: number, withJudges: number) =>
		`toldPanel(process.env.GBENCH_PANEL, ${n}, { exit: 3, text: "", data: { files: [], withJudges: ${withJudges} } })`;
	const shop = project(
		"slow",
		`import { toldPanel } from ${JSON.stringify(join(import.meta.dir, "panel-process.ts"))};
${agentThat(`const work = async (n) => {
	const began = Date.now(); let stop;
	while (!stop && Date.now() - began < 700) { await Bun.sleep(50); stop = n === 1 ? await ${says(1, 2)} : await ${says(2, 0)}; }
	note(n + (stop ? "let-go" : "kept")); if (!stop) { await Bun.write("judged", ""); await Bun.sleep(150); await gave(n, 0); }
};
${TAKES}`)}`,
	);
	const waiting = new Set([1, 2]);
	const stopped = await keptUp(shop, waiting, () => {
		if (
			existsSync(join(shop.at, "noted.txt")) &&
			notedIn(shop.at).includes("2let-go")
		)
			waiting.delete(2);
		if (existsSync(join(shop.at, "judged"))) waiting.delete(1);
		return notedIn(shop.at).includes("1kept");
	});
	expect(notedIn(shop.at)).toContain("2let-go");
	expect(stopped.size).toBe(0);
	shop.records.close();
}, 30_000);

test("after an upgrade the panel is the new version's: the earlier one ends, and one is started", async () => {
	const shop = project("upgraded", "0;");
	const bench = { isUp: () => true, stopped: async () => {} };
	const keep = () =>
		keepPanel(shop.project, () => panelProcessOf(shop.project), bench, TIMES);
	const place = panelPlaceOf(shop.project);
	const earlier = keep();
	while (!(await isPanelUp(place))) await Bun.sleep(5);
	expect(await askPanel(place, { ask: "again", version: "0.0.1" })).toEqual({
		isOver: true,
	});
	await earlier;
	// one that says it is over is waited out, then replaced
	const old = await holdPanelPlace(place, async () => {
		setTimeout(() => old?.close(), 50);
		return { isOver: true };
	});
	let now: Promise<void> | undefined;
	const up = await panelAnswer(shop.folder, () => {
		now = keep();
	});
	expect(up?.exit).toBe(0);
	expect(now).toBeDefined();
	await askPanel(place, { ask: "end" });
	await now;
	shop.records.close();
}, 20_000);
