// Experiment stage parity: where an experiment's line stands (its stage, judge files waiting, the version it names, the
// time left), said alike by the brief, show exp:N and the page's experiment.
import { afterEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExperimentLine } from "@graph-bench/contracts";
import { pageExperimentAt, parity, stopAll } from "./status-parity.fixture";
import { type InstanceContext, verbRoutes } from "./verb-routes";

afterEach(stopAll);

test("T123 parity: those held back, in conversations, as show says them; the stage read from the one object", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { Overview } = await import("../experiment/overview");
	// two cases a conversation: the count that differs between cases and conversations
	const shop = shopWith({
		conversations: 36,
		threadOf: (n) => `thread-${Math.floor(n / 2)}`,
	});
	await shop.judged(shop.start());
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: [],
		flags: {},
		folder: shop.folder,
	}).text;
	const [experiment] = Overview.of(shop.records).experiments;
	if (!experiment) throw new Error("no experiment");
	const { heldBackWordsOf } = (await import(
		pageExperimentAt("version-list.tsx")
	)) as { heldBackWordsOf: (shown: typeof experiment) => string };
	// one unit in both: the conversations worked on and those held back
	expect(heldBackWordsOf(experiment)).toBe(
		`${experiment.workedOn} conversations (+${experiment.heldBack} held back)`,
	);
	expect(shown).toContain(
		`, ${experiment.workedOn} conversations, ${experiment.heldBack} held back\n`,
	);
	// the stage: one object, the instance's, read by show's "now:" line and the page's track; the original's replays all
	// in read as done (the page's stage.test pins its track to it)
	expect(experiment.stage?.words).toContain("replayed");
});

test("round 2 parity: the stage's words and judge files waiting as the brief says them (V2-28, V2-29); can't tell in the CLI's word (V2-30)", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { Compare } = await import("../compare");
	const shop = shopWith({ conversations: 24 });
	const line = shop.start();
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		if (running && Compare.filesToJudge(shop.records, running.n).length) break;
	}
	const stage = Overview.of(shop.records).experiments[0]?.stage;
	const brief = experimentBriefLines(shop.records);
	parity(
		brief,
		"the stage's words and waiting",
		`${stage?.words} · ${stage?.waiting}`,
	);
	expect(stage?.words).toBe("original replayed");
	await shop.judged(line);
	const { resultOf } = (await import(
		pageExperimentAt("verdict-figures.ts")
	)) as { resultOf: (verdict: { standing: string }) => { word: string } };
	const { standingWordOf } = await import("@graph-bench/contracts");
	expect(resultOf({ standing: "no clear difference" }).word).toBe(
		standingWordOf({ standing: "no clear difference" } as never),
	);
}, 60_000);

test("m8: bare gbench with judge files waiting has the judging agent's line first in its next", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { Compare } = await import("../compare");
	const shop = shopWith({ conversations: 24 });
	const line = shop.start();
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		if (running && Compare.filesToJudge(shop.records, running.n).length) break;
	}
	const brief = await verbRoutes.brief(
		{
			...shop.context,
			defaultServers: [],
			runningServers: () => Promise.resolve([]),
		} as InstanceContext,
		{ verb: "brief", args: [], flags: {}, folder: shop.folder },
	);
	expect(brief.next[0]).toBe("gbench judge");
	await shop.judged(line);
}, 60_000);

test("SH3-3 parity: the stage the page reads is the brief's, in the experiment's own numbering, no stale stop once the files are answered", async () => {
	const { shopWith, FILE, answerJudgeFile } = await import(
		"../experiment/shop.fixture"
	);
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { Halts } = await import("../experiment/halts");
	const { judgeVerbOf } = await import("../experiment/judge-verb");
	const { Compare } = await import("../compare");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const other = join(shop.folder, "other.yaml");
	writeFileSync(other, FILE);
	await shop.judged(shop.start({}, other));
	const stopped = await shop.tryIt(shop.worktree("b", "it comes Monday"));
	Halts.note(shop.records, "try", "gbench try b", stopped);
	const handed = await judgeVerbOf({ answerMs: 500, startMs: 100 })(
		shop.context,
	);
	for (const file of (handed.data as { files?: string[] }).files ?? [])
		answerJudgeFile(file);
	Compare.readJudgesNow(shop.records);
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: { n: number; stage: { words: string; halt?: unknown } }[];
	};
	const shown = page.experiments.find((each) => each.n === 2);
	expect(shown?.stage.halt).toBeUndefined();
	parity(
		experimentBriefLines(shop.records),
		"the running experiment's stage, in its own numbering",
		shown?.stage.words,
	);
}, 60_000);

test("D1-2 parity: a try stopped on judge files no agent took stands on the version it tried, never the original; show's state word is the page's, stopped", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { Halts } = await import("../experiment/halts");
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	// no judging agent: the try stops after the shop's wait, its files left to judge
	const stopped = await shop.tryIt(shop.worktree("a", "it comes Monday"));
	Halts.note(shop.records, "try", "gbench try a", stopped);
	const [experiment] = Overview.of(shop.records).experiments;
	const halted = experiment?.versions.filter((each) => each.stage?.halt);
	expect(halted?.map(({ name }) => name)).toEqual(["v1"]);
	expect(experiment?.stage?.halt).toBeDefined();
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: [],
		flags: {},
		folder: shop.folder,
	}).text;
	// one state word: the page's stage says stopped, show's head the same
	expect(shown.split("\n")[0]).toMatch(/^exp:1 stopped: /);
	// the brief says it in the same word, with the cause the page's stage holds
	const brief = experimentBriefLines(shop.records).join("\n");
	expect(brief).toContain("experiment exp:1 stopped: ");
	expect(brief).toContain(`${experiment?.stage?.halt?.cause}`);
	// V5-m12: stopped said once, by the state word
	expect(
		brief
			.split("\n")
			.find((line) => line.startsWith("experiment exp:1"))
			?.match(/\bstopped\b/g)?.length,
	).toBe(1);
}, 60_000);

test("V5-2 parity: a version address its experiment doesn't hold, said alike by show and the page's version place (/api/experiments)", async () => {
	const { shopWith, FILE } = await import("../experiment/shop.fixture");
	const { showAnyVerb } = await import("./verb-forms");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { versionMissOf } = await import("@graph-bench/contracts");
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const other = join(shop.folder, "other.yaml");
	writeFileSync(other, FILE);
	await shop.judged(shop.start({}, other));
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: Parameters<typeof versionMissOf>[0][];
	};
	for (const [n, typed] of [
		[2, "v1"],
		[1, "v7"],
	] as const) {
		const shown = page.experiments.find((each) => each.n === n);
		if (!shown) throw new Error(`no exp:${n} on the page`);
		const said = await showAnyVerb(shop.context, {
			verb: "show",
			args: [`exp:${n}/${typed}`],
			flags: {},
			folder: shop.folder,
		});
		parity(
			[said.text.split("\n")[0] ?? ""],
			`exp:${n}/${typed} not held`,
			versionMissOf(shown, typed),
		);
	}
}, 60_000);

test("V5-9 parity: a start that gave up on its judge files, no judging agent: the list row says them waiting as bare gbench and the experiment page do", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith({ conversations: 24 });
	// no judging agent: start stops after the shop's wait, its files left to judge
	await shop.start();
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: (ExperimentLine & { versions: unknown[] })[];
	};
	const [line] = page.experiments;
	if (!line) throw new Error("no experiment");
	const { listedStageOf } = (await import(
		pageExperimentAt("project-list.tsx")
	)) as {
		listedStageOf: (line: ExperimentLine) => ExperimentLine["stage"];
	};
	// nothing under way and no halt: the waiting files alone keep the stage in the row
	expect({ doing: line.doing, halt: line.stage?.halt }).toEqual({
		doing: undefined,
		halt: undefined,
	});
	const listed = listedStageOf(line);
	expect(listed?.waiting).toMatch(/^\d+ judge files? waiting: gbench judge$/);
	// the experiment page reads the same experiment's stage
	expect(listed).toEqual(line.stage);
	parity(
		experimentBriefLines(shop.records),
		"the stage and its judge files waiting, after start gave up",
		`${listed?.words} · ${listed?.waiting}`,
	);
}, 60_000);

test("T144, V5-m6, T150 parity: judging's count, rate and time left, from the records' times, said alike by the brief (try's progress the same stage words), show exp:N and the page's stage (/api/experiments), read at other moments", async () => {
	const { setSystemTime } = await import("bun:test");
	const { shopWith, answerJudgeFile } = await import(
		"../experiment/shop.fixture"
	);
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { judgeVerbOf } = await import("../experiment/judge-verb");
	const { Compare } = await import("../compare");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const line = shop.tryIt(shop.worktree("a", "Monday it comes, thank you"));
	let files: string[] = [];
	for (let i = 0; i < 300 && !files.length; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		files = running ? Compare.filesToJudge(shop.records, running.n) : [];
	}
	await judgeVerbOf({ answerMs: 500, startMs: 100 })(shop.context);
	// read from the judge files drawn, on the fixture's clock its records keep
	const t0 = Date.parse(
		Overview.stageNow(shop.records)?.times?.at(-1)?.startedAt as string,
	);
	const said: string[] = [];
	try {
		// a judge file answered every 40 s, the stage read at each: the rate comes once a minute of answers tells it
		for (const [at, file] of files.slice(0, -1).entries()) {
			setSystemTime(new Date(t0 + (at + 1) * 40_000));
			answerJudgeFile(file);
			Compare.readJudgesNow(shop.records);
			said.push(Overview.stageNow(shop.records)?.words ?? "");
		}
		const page = (await experimentsOverviewResponse(shop.records).json()) as {
			experiments: {
				stage: {
					words: string;
					waiting?: string;
					times?: { left?: { words: string; how: string } }[];
				};
			}[];
		};
		const stage = page.experiments.at(-1)?.stage;
		const words = stage?.words;
		// the wave under way named, its own count (SQ6)
		expect(said[0]).toMatch(
			/^judging v1 · (quick look|wave \d of \d) · \d+ of \d+ judgments, /,
		);
		expect(words).toMatch(
			/^judging v1 · (quick look|wave \d of \d) · \d+ of \d+ judgments, (about \d+ min|under a minute) left$/,
		);
		// T150: the page's tooltip words, the stage's own time left and how it was told
		const left = stage?.times?.at(-1)?.left;
		expect(words).toEndWith(`, ${left?.words}`);
		expect(left?.how).toMatch(/^\d+ judgments? to go at [\d.]+ a minute \(/);
		// V5-m6: the CLI read half a minute after the page, at the same count, says the same
		setSystemTime(new Date(Date.now() + 30_000));
		const brief = experimentBriefLines(shop.records).find((line) =>
			line.startsWith("experiment exp:"),
		);
		const escaped = (text = "") =>
			text.replace(/[.*+?^${}()|[\]\\/~]/g, "\\$&");
		// the brief: the stage's words, its time so far (T149), its judge files waiting
		expect(brief).toMatch(
			new RegExp(
				`^experiment exp:\\d+ running: ${escaped(words)} · (under a minute|\\d+ min|\\d+ h( \\d+ min)?) so far · ${escaped(stage?.waiting)}$`,
			),
		);
		// show exp:N says the same time left, with how it was told
		const { showExperiment } = await import("../experiment/show-verb");
		const shown = showExperiment(shop.context, {
			verb: "show",
			args: [],
			flags: {},
			folder: shop.folder,
		}).text;
		expect(shown).toContain(` · ${left?.words}: ${left?.how}`);
	} finally {
		setSystemTime();
	}
	for (const file of files.slice(-1)) answerJudgeFile(file);
	await line;
}, 60_000);

test("CL-1 parity: a version mid-replay is named one way, the experiment's own: bare gbench, the page's experiment and its version's stage track, show exp:N, a held line's said words, the version's show", async () => {
	const { shopWith, FILE } = await import("../experiment/shop.fixture");
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { inOwnNumbers } = await import("../experiment");
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday it comes")));
	await shop.judged(shop.tryIt(shop.worktree("b", "it comes on Monday")));
	const other = join(shop.folder, "other.yaml");
	writeFileSync(other, FILE);
	await shop.judged(shop.start({}, other));
	// the project keeps it as v3, exp:2 tried it first: v1 there (T16)
	let brief: string[] = [];
	let page: Response | undefined;
	let experimentShow: Promise<string> | undefined;
	// a held line (`try --wait`, `working`) says the stage's words through the verb's own numbering
	const heldSaid: string[] = [];
	const { answerOf } = await import("../lib/verb-answers");
	const heldLine = inOwnNumbers(async (context) => {
		context.say?.(Overview.stageNow(shop.records)?.words ?? "");
		return answerOf(context, "try", "", [], 0);
	});
	const showOf = (args: string[]) =>
		verbRoutes
			.show(shop.context as InstanceContext, {
				verb: "show",
				args,
				flags: {},
				folder: shop.folder,
			})
			.then((answer) => answer.text);
	shop.ways.onReplay = () => {
		if (page) return;
		const words = Overview.stageNow(shop.records)?.words ?? "";
		if (
			!words.startsWith("replaying v") ||
			words.startsWith("replaying v1 · 0 ")
		)
			return;
		brief = experimentBriefLines(shop.records);
		page = experimentsOverviewResponse(shop.records);
		experimentShow = showOf(["exp:2"]);
		void heldLine(
			{ ...shop.context, say: (line: string) => heldSaid.push(line) },
			{ verb: "try", args: [], flags: {}, folder: shop.folder },
		);
	};
	await shop.judged(shop.tryIt(shop.worktree("c", "it comes Monday, thanks")));
	const pageRead = (await (page as Response).json()) as {
		experiments: {
			n: number;
			stage?: { words: string };
			versions: {
				name: string;
				progress?: unknown;
				stage?: { words: string };
			}[];
		}[];
	};
	const experiment = pageRead.experiments.find((each) => each.n === 2);
	const words = experiment?.stage?.words;
	expect(words).toStartWith("replaying v1 · ");
	parity(
		brief,
		"the version being replayed, in its experiment's numbering",
		words,
	);
	expect(brief.join("\n")).not.toContain("v3");
	// the version's own stage track on the page, under its own name: the one in progress (W-16: the others keep where
	// their records stand)
	const track = experiment?.versions.find((each) => each.progress);
	expect(track?.name).toBe("v1");
	expect(track?.stage?.words).toStartWith("replaying v1 · ");
	expect(heldSaid).toHaveLength(1);
	expect(heldSaid[0]).toStartWith("replaying v1 · ");
	expect(await experimentShow).toContain("now: replaying v1 · ");
	// the name the status line said opens that version, said as the status line says it
	const version = await showOf(["v1"]);
	expect(version).toContain("v1");
	expect(version).not.toMatch(/\bv3\b/);
}, 60_000);

test("W-3b parity: a stage of replays counts those in, never those in flight; once it has not moved for a minute, those in flight beside it, alike in bare gbench and the page", async () => {
	const { setSystemTime } = await import("bun:test");
	const { shopWith } = await import("../experiment/shop.fixture");
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	// each replay of the version waits to be let through: those let through are in, the others in flight
	const gates: (() => void)[] = [];
	const made = shop.ways.sender;
	shop.ways.sender = (records, reach) => {
		const sender = made?.(records, reach) as NonNullable<typeof made> extends (
			...args: never[]
		) => infer S
			? S
			: never;
		return {
			...sender,
			replay: async (...args: Parameters<typeof sender.replay>) => {
				await new Promise<void>((pass) => gates.push(pass));
				return sender.replay(...args);
			},
		};
	};
	const inFlightOf = async (count: number) => {
		for (let i = 0; i < 300 && gates.length < count; i++) await Bun.sleep(10);
		expect(gates.length).toBe(count);
	};
	const line = shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	try {
		// the first alone, then four at once
		await inFlightOf(1);
		gates.shift()?.();
		await inFlightOf(4);
		gates.shift()?.();
		gates.shift()?.();
		// the quick look's last 3: it holds 6 replays in all
		await inFlightOf(3);
		const stage = () => Overview.of(shop.records).experiments[0]?.stage;
		// T150: the time left, from the records' times of the 3 in
		const counted = stage()?.words ?? "";
		expect(counted).toMatch(
			/^replaying v1 · quick look · 3 of 6 replays, (about \d+ min|under a minute) left$/,
		);
		setSystemTime(new Date(Date.now() + 4 * 60_000));
		const words = `${counted} · 3 in flight for 4 min`;
		const page = (await experimentsOverviewResponse(shop.records).json()) as {
			experiments: { stage: { words: string } }[];
		};
		expect(page.experiments[0]?.stage.words.startsWith(words)).toBe(true);
		// the brief: the page's words, then the stage's time so far (T149)
		const brief = experimentBriefLines(shop.records).find((each) =>
			each.startsWith("experiment exp:"),
		);
		expect({
			fact: "a stage's replays in, those in flight beside them",
			said: brief?.includes(`: ${page.experiments[0]?.stage.words} · `),
		}).toEqual({
			fact: "a stage's replays in, those in flight beside them",
			said: true,
		});
		expect(brief).toMatch(/ so far$/);
	} finally {
		setSystemTime();
		for (;;) {
			for (const pass of gates.splice(0)) pass();
			const settled = await Promise.race([
				line.then(() => true),
				Bun.sleep(20).then(() => false),
			]);
			if (settled) break;
		}
	}
}, 60_000);
