// The eight moments of an experiment before its first version (runs-cases-waves#D36): one screen, its line saying whose
// turn it is or what goes on, each place empty until something comes there.
import { expect, test } from "bun:test";
import type {
	CaseStand,
	InstanceState,
	OverviewExperiment,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { NO_EXPERIMENT } from "./before-first-version";
import { useCaseChoice } from "./case-list";
import {
	type FirstMoment,
	firstMoment,
	MOMENTS,
	type Moment,
} from "./first-moments.fixture";
import { ExperimentsInstance } from "./instance-context";
import { NoExperimentPage } from "./no-experiment-page";
import { goingOnIn, NowLine } from "./now-line";
import { OriginalPanel } from "./original-panel";
import { OriginalSteps } from "./original-steps";
import { VersionList, VersionsPanel } from "./version-list";

const instance = {
	project: { folder: "C:/shop", name: "shop-bot" },
	servers: [{ up: true, graphs: [] }],
	notAttached: [],
} as unknown as InstanceState;
const nothing = () => {};

function Screen({ overview, detail }: FirstMoment) {
	const [experiment] = overview.experiments;
	const [original] = experiment?.versions ?? [];
	const choice = useCaseChoice(
		"m",
		detail?.pairs ?? [],
		detail?.cases ?? [],
		undefined,
		experiment?.everyCase,
	);
	if (!experiment || !original || !detail) return <NoExperimentPage />;
	return (
		<>
			<NowLine experiment={experiment} />
			<VersionsPanel
				experiment={experiment}
				shown="original"
				onPlace={nothing}
				onShown={nothing}
			/>
			<OriginalPanel
				experiment={experiment}
				original={original}
				detail={detail}
				choice={choice}
				onPair={nothing}
			/>
		</>
	);
}
const htmlOf = (moment: FirstMoment) =>
	renderToStaticMarkup(
		<ExperimentsInstance value={instance}>
			<Screen {...moment} />
		</ExperimentsInstance>,
	);
const htmlAt = (moment: Moment) => htmlOf(firstMoment(moment));
const wordsOf = (html = "") =>
	html
		.replace(/<span class="stage-tip".*?<\/dl><\/span>/g, " ")
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
const lineAt = (moment: Moment) =>
	wordsOf(/<p[^>]*data-component="NowLine".*?<\/p>/.exec(htmlAt(moment))?.[0]);
const stepsAt = (moment: Moment) =>
	[
		...htmlAt(moment).matchAll(
			/<div class="(done|now|next|away)?"[^>]*><b>([^<]+)<\/b><span class="count">(.*?)<\/span>(?:<i|<\/div)/g,
		),
	].map(([, place, name, count]) => `${place} · ${name} · ${wordsOf(count)}`);

test("the head's line: the person's turn with what to say to the agent, what goes on, what is next", () => {
	expect(
		Object.fromEntries(MOMENTS.map((each) => [each, lineAt(each)])),
	).toEqual({
		installed:
			"Your turn Tell your agent what should get better in your app. Such as “the bot should say when the order arrives”. copy for your agent",
		goal: "Next: a run for each case 3 cases in the list, no run yet.",
		runs: "Next: a run for each case 2 of 3 cases have one. No run yet: new-address.",
		budget:
			"Your turn Tell your agent how much it may spend a day. Replays run your app again and cost money: about $0.02 for these 3 cases. copy for your agent",
		replay: "Replaying the original: 5 of 9 replays for 0:20",
		ask: "Next: the rubric Your agent writes the criteria from the outputs below. You can read them and change them.",
		judge: "Judging: 4 of 9 replays for 0:14",
		ready:
			"Done: the original is judged on 3 cases. Next is v1: your agent makes one change.",
	});
	// how much is the person's to say, never the bench's
	expect(htmlAt("budget")).toContain(
		'title="You may spend up to $… a day: gbench://shop-bot/exp:1"',
	);
});

test("the strip, from the app to v1: what is done and how far; to come, what it is or waits for", () => {
	expect(stepsAt("installed")).toEqual([
		"done · your app · connected",
		"next · cases · inputs to your graph, by name",
		"next · original replays · each one run again, 3 times",
		"next · judging · against itself, for the noise band",
		"next · v1 · one change, on the same cases",
	]);
	expect(stepsAt("goal")[1]).toBe("next · cases · 3 cases, no run yet");
	expect(stepsAt("runs")[1]).toBe("away · cases · 2 of 3 have a run");
	expect(stepsAt("budget")[2]).toBe(
		"next · original replays · waits for a budget",
	);
	expect(stepsAt("ask")[3]).toBe("next · judging · waits for the rubric");
	expect(stepsAt("ready")[4]).toBe("next · v1 · comes next");
});

test("the cases, a row for the first two replays and one for the third: each says where it is until it is answered (1380)", () => {
	const rowsAt = (moment: Moment) =>
		[
			...htmlAt(moment).matchAll(
				/<button[^>]*data-pair="\w+"[^>]*>(.*?)<\/button>/gs,
			),
		].map(([, row]) => wordsOf(row));
	expect(rowsAt("replay")).toEqual([
		"1 · 2 in, not judged",
		"3 replaying",
		"1 · 2 in, not judged",
		"3 not replayed yet",
		"1 · 2 1 of 2 in",
		"3 not replayed yet",
	]);
	expect(new Set(rowsAt("ask").map((each) => each.slice(-14)))).toEqual(
		new Set(["in, not judged"]),
	);
	expect(rowsAt("judge").slice(2)).toEqual([
		"1 · 2 1 of 2 judged",
		"3 with the judges",
		"1 · 2 with the judges",
		"3 with the judges",
	]);
});

test("what the original's rows say adds up to the count in the line, replaying and judging (D39)", () => {
	const saidAt = (moment: Moment, whole: RegExp) =>
		[
			...htmlAt(moment).matchAll(
				/<button[^>]*data-pair="\w+"[^>]*>(.*?)<\/button>/gs,
			),
		].reduce((sum, [, row]) => {
			const said = wordsOf(row).replace(/^(1 · 2|3) /, "");
			if (/^1 of 2 /.test(said)) return sum + 1;
			if (!whole.test(said)) return sum;
			return sum + (wordsOf(row).startsWith("1 · 2") ? 2 : 1);
		}, 0);
	const [, inLine] = /: (\d) of 9 replays/.exec(lineAt("replay")) ?? [];
	expect(saidAt("replay", /^in, not judged$/)).toBe(Number(inLine));
	const [, judgedInLine] = /: (\d) of 9 replays/.exec(lineAt("judge")) ?? [];
	expect(saidAt("judge", /^(?!with the judges)/)).toBe(Number(judgedInLine));
	expect(saidAt("ask", /^in, not judged$/)).toBe(9);
});

/** The left side by itself: the original's row under its name, a letter a square: judged, running, not yet, or with no run. */
const rowAt = (moment: Moment) => {
	const [, says = ""] =
		/data-component="OriginalSays">(.*?<\/b>)/s.exec(htmlAt(moment)) ?? [];
	const squares = [...says.matchAll(/<i class="(\w)[\w-]*"/g)].map(
		([, first]) => first,
	);
	return [squares.join(""), wordsOf(says)].filter(Boolean).join(" · ");
};

test("covering one side, the other says what goes on: the original's row at the left, its strip at the right (D43)", () => {
	const left = Object.fromEntries(MOMENTS.map((each) => [each, rowAt(each)]));
	expect(left).toEqual({
		installed: "Your turn waits for what should get better",
		goal: "nnn · 3 cases, no run yet",
		runs: "oon · 2 of 3 cases have a run",
		budget: "ooo · Your turn 3 cases, waiting for a budget",
		replay: "nnn · replaying: 5 of 9 replays",
		ask: "rrr · 9 replays, no rubric yet",
		judge: "drr · judging: 4 of 9 replays",
		ready: "ddd · judged on 3 of 3 cases",
	});
	const right = (moment: Moment) =>
		stepsAt(moment).find((each) =>
			/^now|waits for|comes next|by name|no run yet|have a run/.test(each),
		);
	expect(
		Object.fromEntries(MOMENTS.map((each) => [each, right(each)])),
	).toEqual({
		installed: "next · cases · inputs to your graph, by name",
		goal: "next · cases · 3 cases, no run yet",
		runs: "away · cases · 2 of 3 have a run",
		budget: "next · original replays · waits for a budget",
		replay: expect.stringMatching(/^now · original replays · 5 of 9 replays/),
		ask: "next · judging · waits for the rubric",
		judge: expect.stringMatching(/^now · judging · 4 of 9 replays judged/),
		ready: "next · v1 · comes next",
	});
});

test("connected is said of a server that answers alone; an app without one, by when it was last seen", () => {
	const appStep = (more: Partial<InstanceState>) =>
		wordsOf(
			/<b>your app<\/b><span class="count">([^<]+)/.exec(
				renderToStaticMarkup(
					<ExperimentsInstance value={{ ...instance, ...more }}>
						<Screen {...firstMoment("goal")} />
					</ExperimentsInstance>,
				),
			)?.[1],
		);
	const servers = [
		{ up: false, graphs: [] },
	] as unknown as InstanceState["servers"];
	expect(appStep({ servers })).toBe("not seen yet");
	const seenAt = (at: number) =>
		appStep({
			servers,
			notAttached: [
				{
					graph_id: "support",
					assistant_id: "",
					name: "support",
					lastRunAt: new Date(at).toISOString(),
				},
			],
		});
	expect(seenAt(Date.now())).toBe("last seen now");
	expect(seenAt(Date.now() - 4 * 60_000)).toBe("last seen 4 min ago");
	expect(seenAt(Date.now() - 30 * 3_600_000)).toBe("last seen yesterday");
});

test("the app's own entry, always there, is connected only while a hooked process runs, in the experiment's own checkout", () => {
	const stepOf = (running: string[], checkout?: string) => {
		const its = {
			servers: ["C:\\app", "C:\\fix"].map((folder, at) => ({
				url: "app:",
				up: true,
				isAppRunning: running.includes(folder),
				checkout: { name: folder, folder },
				graphs: [
					{
						lastRunAt: new Date(
							Date.now() - (at ? 5 : 9) * 60_000,
						).toISOString(),
					},
				],
			})),
			status: { recording: "", servers: {} },
		} as unknown as Partial<InstanceState>;
		const moment = firstMoment("ready");
		const experiments = moment.overview.experiments.map((each) => ({
			...each,
			...(checkout ? { checkout } : {}),
		}));
		return /<div class="(\w+)"><b>your app<\/b><span class="count">([^<]+)/
			.exec(
				renderToStaticMarkup(
					<ExperimentsInstance value={{ ...instance, ...its }}>
						<Screen
							{...moment}
							overview={{ ...moment.overview, experiments }}
						/>
					</ExperimentsInstance>,
				),
			)
			?.slice(1);
	};
	const connected = ["done", "connected"];
	expect(stepOf([])).toEqual(["away", "last seen 5 min ago"]);
	expect(stepOf(["C:\\fix"])).toEqual(connected);
	expect(stepOf(["C:\\fix"], "c:/fix")).toEqual(connected);
	expect(stepOf(["C:\\fix"], "C:\\app")).toEqual([
		"away",
		"last seen 9 min ago",
	]);
});

test("an app up without the hook is not connected: its runs aren't kept, with the line that starts it with the hook", () => {
	const stepOf = (capture: string) =>
		renderToStaticMarkup(
			<ExperimentsInstance
				value={
					{
						...instance,
						servers: [{ url: "http://x:1", up: true, capture, graphs: [] }],
					} as unknown as InstanceState
				}
			>
				<Screen {...firstMoment("ready")} />
			</ExperimentsInstance>,
		);
	for (const capture of ["off", "not-loaded"]) {
		expect(stepOf(capture)).toContain("its runs aren&#x27;t kept");
		expect(stepOf(capture)).toContain('<div class="away"><b>your app</b>');
	}
	for (const capture of ["active", "loaded"])
		expect(stepOf(capture)).toContain(
			'<div class="done"><b>your app</b><span class="count">connected',
		);
});

test("the app's server stopped: last seen at its last answer, whenever its last run was, and not as a step done", () => {
	const url = "http://127.0.0.1:4791";
	const ago = (minutes: number) =>
		new Date(Date.now() - minutes * 60_000).toISOString();
	const its = {
		servers: [{ url, up: false, graphs: [{ lastRunAt: ago(18) }] }],
		status: { servers: { [url]: { state: "", lastSeenAt: ago(2) } } },
	} as unknown as Partial<InstanceState>;
	const strip = renderToStaticMarkup(
		<ExperimentsInstance value={{ ...instance, ...its }}>
			<Screen {...firstMoment("ready")} />
		</ExperimentsInstance>,
	);
	expect(strip).toContain(
		'<div class="away"><b>your app</b><span class="count">last seen 2 min ago</span>',
	);
});

test("a judging of the original that stopped half way says so at its head too, never that it is done", () => {
	const [experiment = NO_EXPERIMENT] =
		firstMoment("ready").overview.experiments;
	const versions = experiment.versions.map((each) => ({
		...each,
		stage: {
			at: 3 as const,
			done: 26,
			of: 70,
			unit: "replays judged" as const,
			words: "judging original · 26 of 70 replays judged, stopped",
		},
	}));
	const { nextToCome: _, ...left } = experiment;
	expect(goingOnIn({ ...left, versions })).toEqual({
		what: "Judging stopped",
		far: "26 of 70 replays judged",
		row: "judging stopped: 26 of 70 replays judged",
	});
	// what is left of it was given up: judged on the answers there are
	expect(goingOnIn({ ...experiment, versions })?.what).toStartWith(
		"Done: the original is judged",
	);
});

test("the budget spent part way: the strip keeps the count and says what the rest waits for, the row of how many cases", () => {
	const { experiments } = firstMoment("replay").overview;
	const [replaying = NO_EXPERIMENT] = experiments;
	const { now: _, ...its } = replaying;
	const experiment = {
		...its,
		recorded: 12,
		versions: its.versions.map(({ progress: __, ...each }) => each),
		yourTurn: { kind: "budget" as const, cases: 2, isSpent: true as const },
	};
	const [original] = experiment.versions;
	expect(
		wordsOf(
			renderToStaticMarkup(
				<OriginalSteps experiment={experiment} original={original} />,
			),
		),
	).toContain("original replays 5 of 9 replays waits for a budget");
	expect(goingOnIn(experiment).row).toBe("3 of 12 cases, waiting for a budget");
	// its line refused: the same two lines in its box, so none of what is under it moves, and v1 waits for none of it
	const halt = {
		cause: "over the project's budget: 2 replays to go",
		next: "gbench budget --extend 0.10",
		who: "person" as const,
	};
	const refused = {
		...experiment,
		stage: { at: 1 as const, words: "", halt },
		versions: experiment.versions.map((each) => ({
			...each,
			...(each.stage ? { stage: { ...each.stage, halt } } : {}),
		})),
	};
	const strip = wordsOf(
		renderToStaticMarkup(
			<OriginalSteps experiment={refused} original={refused.versions[0]} />,
		),
	);
	expect(strip).toContain("original replays 5 of 9 replays waits for a budget");
	expect(strip.match(/waits for a budget/g)).toHaveLength(1);
});

test("the first version's line stopped for the person: their turn, in the same line, what waits and what it needs", () => {
	const [experiment = NO_EXPERIMENT] =
		firstMoment("ready").overview.experiments;
	const stoppedBy = (cause: string, next: string) => ({
		...experiment,
		stage: {
			at: 3 as const,
			words: "original judged",
			halt: { cause, next, who: "person" as const },
		},
	});
	const saidOf = (at: typeof experiment) => goingOnIn(at);
	const refused = stoppedBy(
		"over the project's budget: 6 replays (est. $0.060); nothing sent",
		"gbench budget --extend 2.40 --ok '<their words>'",
	);
	expect(saidOf(refused)).toEqual({
		isYourTurn: true,
		what: "Tell your agent how much more it may spend today.",
		far: "v1 waits: its replays need an extension of $2.40 today.",
		ask: { sentence: "You may spend $… more today, to try v1" },
		row: "judged on 3 of 3 cases",
		turnOf: "v1",
	});
	expect(
		saidOf(stoppedBy("no budget set", "gbench budget 15 --ok ''")),
	).toMatchObject({
		what: "Tell your agent how much it may spend a day.",
		far: "v1 waits: its replays need a daily budget.",
	});
	expect(
		saidOf(stoppedBy("a model with no price", "gbench try a --ok ''")),
	).toEqual({
		isYourTurn: true,
		what: "Your agent waits for your yes.",
		far: "a model with no price",
		row: "waiting for your yes",
	});
	expect(
		wordsOf(renderToStaticMarkup(<OriginalSteps experiment={refused} />)),
	).toContain("v1 waits for a budget");
	// v1 has the turn in the list too, the original is what it was
	expect(
		wordsOf(
			renderToStaticMarkup(
				<VersionList
					experiment={refused}
					onPlace={nothing}
					onShown={nothing}
				/>,
			),
		),
	).toBe(
		"v1 one change, on the same cases Your turn waits for a budget original your app when this started · a41c9e2 judged on 3 of 3 cases",
	);
	// of the original's own replays, what the bench says of them comes first
	expect(
		saidOf({
			...refused,
			yourTurn: { kind: "budget", cases: 2, isSpent: true },
		})?.far,
	).toStartWith("Replays run your app again");
	expect(
		saidOf({
			...refused,
			yourTurn: { kind: "budget", cases: 1, dollars: 0.004 },
		})?.far,
	).toEndWith("cost money: less than $0.01 for this case.");
});

test("the yes to exact capture is the person's turn, on the top line and in the original's row (1380)", () => {
	const [experiment = NO_EXPERIMENT] = firstMoment("goal").overview.experiments;
	const asked = { ...experiment, yourTurn: { kind: "capture" as const } };
	expect(
		wordsOf(renderToStaticMarkup(<NowLine experiment={asked} />)),
	).toStartWith(
		"Your turn Tell your agent it may keep your app&#x27;s calls whole.",
	);
	expect(
		wordsOf(
			renderToStaticMarkup(
				<VersionList experiment={asked} onPlace={nothing} onShown={nothing} />,
			),
		),
	).toEndWith("Your turn no run yet, waiting for your yes");
});

test("threads recorded while cases wait stand under them, their words, runs and end each, the latest ones and how many more; the step of cases is lit while one runs", () => {
	const at = firstMoment("goal");
	const [experiment = NO_EXPERIMENT] = at.overview.experiments;
	const withThreads = (count: number, running: number) => {
		const unnamed = {
			count,
			running,
			latest: Array.from({ length: Math.min(count, 12) }, (_, nth) => ({
				thread: `t${nth}`,
				said: `question ${nth}`,
				runs: nth + 1,
				...(nth < running
					? { is: "running" as const }
					: { endedAt: new Date().toISOString() }),
			})),
		};
		return htmlOf({
			...at,
			overview: { experiments: [{ ...experiment, unnamed }] },
		});
	};
	const partOf = (html: string) =>
		html.split('data-component="UnnamedThreads"')[1] ?? "";
	const rowsIn = (html: string) =>
		partOf(html).match(/data-component="UnnamedThread"/g) ?? [];
	const isLit = (html: string) => /<div class="now"><b>cases</.test(html);
	expect(partOf(htmlOf(at))).toBe("");
	const some = withThreads(8, 1);
	expect(rowsIn(some)).toHaveLength(8);
	expect(wordsOf(partOf(some))).toContain(
		"t0 “question 0” 1 run · running now",
	);
	expect(wordsOf(partOf(some))).toMatch(/t2 “question 2” 3 runs · ended \d/);
	expect(wordsOf(partOf(some))).not.toContain("more, earlier");
	expect(isLit(some)).toBe(true);
	const many = withThreads(30, 0);
	expect(rowsIn(many)).toHaveLength(12);
	expect(wordsOf(partOf(many))).toEndWith("and 18 more, earlier");
	expect(isLit(many)).toBe(false);
	// the cases are above them, each still without its run
	expect(some.indexOf("late-order")).toBeLessThan(
		some.indexOf('data-component="UnnamedThreads"'),
	);
});

test("at most two kinds of shadow at once, each gone once something stands there; none says that anybody will do something", () => {
	const shadowsAt = (moment: Moment) =>
		[...htmlAt(moment).matchAll(/data-component="Shadow">(.*?)<\/div>/g)].map(
			([, said]) => wordsOf(said),
		);
	const questions =
		"The rubric comes here: what a good output is held to, such as “does it say the date?”";
	const run =
		"The cases come here, one row each: the inputs to your graph, by name.";
	expect(shadowsAt("installed")).toEqual([
		"What should get better comes here",
		questions,
		run,
	]);
	expect(shadowsAt("goal")).toEqual([questions]);
	expect(shadowsAt("runs")).toEqual([questions]);
	expect(shadowsAt("ask")).toEqual([questions]);
	expect(shadowsAt("judge")).toEqual([]);
	expect(wordsOf(htmlAt("ready"))).toContain(
		"v1 one change, on the same cases comes next original your app when this started · a41c9e2",
	);
	expect(wordsOf(htmlAt("ask"))).not.toContain("v1 comes next");
});

test("its cases: counted as they get their run, not replayed yet, in and not judged, then its answers, a difference said in words", () => {
	const casesAt = (moment: Moment) =>
		/ Cases (.*)$/.exec(wordsOf(htmlAt(moment)))?.[1];
	expect(casesAt("goal")).toBe(
		"3 with no run yet 1 late-order when an order on its way arrives no run yet 2 charged-twice two charges for one order no run yet 3 new-address a change once the order left no run yet",
	);
	expect(casesAt("runs")).toStartWith(
		"2 cases · 1 with no run yet 1 late-order not replayed yet run r4 when an order on its way arrives · “Where is my order?” 2 charged-twice",
	);
	expect(casesAt("runs")).toEndWith(
		" new-address a change once the order left no run yet",
	);
	// nothing to choose among and no criterion to name before one is asked (1380)
	for (const moment of MOMENTS.slice(0, MOMENTS.indexOf("judge")))
		expect(htmlAt(moment)).not.toMatch(/CaseFilters|CaseOrder|CasesBand/);
	expect(casesAt("judge")).toContain("case its replays 1 2 3");
	// why it is judged, under its name, from its replays on
	const isAgainstItself = MOMENTS.map((each) =>
		wordsOf(htmlAt(each)).includes("Against itself: gives the noise band"),
	);
	expect(isAgainstItself.indexOf(true)).toBe(MOMENTS.indexOf("replay"));
	// each replay in its place before it is asked for, so that none moves as they begin; none while a case has no run
	expect(casesAt("budget")).toContain(
		"1 late-order run r4 when an order on its way arrives · “Where is my order?” 1 · 2 not replayed yet 3 not replayed yet 2 charged-twice run r5 two charges",
	);
	expect(casesAt("budget")?.match(/not replayed yet/g)).toHaveLength(6);
	expect(casesAt("runs")?.match(/not replayed yet/g)).toHaveLength(2);
	expect(casesAt("replay")).toStartWith("0 replayed · 0 judged ");
	// a box each, as the list has them, from its first replay on
	for (const moment of ["replay", "ask", "ready"] as const)
		expect(
			/data-component="CaseCover".*?<\/span>/
				.exec(htmlAt(moment))?.[0]
				.match(/<i /g),
		).toHaveLength(3);
	expect(casesAt("ask")?.match(/in, not judged/g)).toHaveLength(6);
	expect(casesAt("ready")).toContain("1 · 2 N, Y");
	expect(wordsOf(htmlAt("judge"))).toContain(
		"says-the-date judge being judged",
	);
	expect(wordsOf(htmlAt("ready"))).toContain("says-the-date judge 1 of 9 yes");
});

test("the original on a part of its cases, before any version, is a rehearsal, its dot amber in the list, said on hover; on all of them, or with none run, it is not", () => {
	const saysIt = (
		stands: CaseStand[],
		more: Partial<OverviewExperiment> = {},
	) =>
		renderToStaticMarkup(
			<VersionList
				experiment={{
					...NO_EXPERIMENT,
					n: 1,
					everyCase: stands.map((_, at) => ({
						case: `c${at}`,
						run: "r1",
					})),
					versions: [{ name: "original", original: true, commit: "a", stands }],
					...more,
				}}
				onPlace={nothing}
				onShown={nothing}
			/>,
		).includes('title="Rehearsal: ');
	expect(saysIt(["judged", "in this wave", "not tried"])).toBe(true);
	expect(saysIt(["replayed", "not tried", "not tried"])).toBe(true);
	expect(saysIt(["judged", "judged"])).toBe(false);
	expect(saysIt(["not tried", "not tried"])).toBe(false);
	expect(saysIt(["judged", "not tried"], { phase: "ended" })).toBe(false);
	expect(
		saysIt(["judged", "not tried"], {
			versions: [
				{ name: "original", original: true, commit: "a" },
				{ name: "v1", original: false, commit: "b" },
			],
		}),
	).toBe(false);
});
