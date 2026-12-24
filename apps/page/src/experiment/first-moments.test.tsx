// The eight moments of an experiment before its first version (runs-cases-waves#D36): one screen, its line saying whose
// turn it is or what goes on, each place empty until something comes there.
import { expect, test } from "bun:test";
import type { InstanceState } from "@graph-bench/contracts";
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
import { VersionsPanel } from "./version-list";

const instance = {
	project: { folder: "C:/shop", name: "shop-bot" },
	servers: [{ up: true, graphs: [] }],
	notAttached: [],
} as unknown as InstanceState;
const nothing = () => {};

function Screen({ overview, detail }: FirstMoment) {
	const [experiment] = overview.experiments;
	const [original] = experiment?.versions ?? [];
	const choice = useCaseChoice("m", detail?.pairs ?? [], detail?.cases ?? []);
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
const htmlAt = (moment: Moment) =>
	renderToStaticMarkup(
		<ExperimentsInstance value={instance}>
			<Screen {...firstMoment(moment)} />
		</ExperimentsInstance>,
	);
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
			/<div class="(done|now|next)?"[^>]*><b>([^<]+)<\/b><span class="count">(.*?)<\/span>(?:<i|<\/div)/g,
		),
	].map(([, place, name, count]) => `${place} · ${name} · ${wordsOf(count)}`);

test("the head's line: the person's turn with what to say to the agent, what goes on, what is next", () => {
	expect(
		Object.fromEntries(MOMENTS.map((each) => [each, lineAt(each)])),
	).toEqual({
		installed:
			"Your turn Tell your agent what should get better in your app. Such as “the bot should say when the order arrives”. copy for your agent",
		goal: "Experiment opened No conversation yet. They come from your app, played by your agent or used by you.",
		play: "Recording conversations 2 recorded, 1 being played · for 1:40",
		budget:
			"Your turn Tell your agent how much it may spend. Replays run your app again and cost money: about $0.020 for these 3 cases. copy for your agent",
		replay: "Replaying the original: 5 of 9 for 20 s",
		ask: "Next: the questions to judge by Your agent writes them from the answers below. You can read them and change them.",
		judge: "Judging: 12 of 27 for 14 s",
		ready: "Done: the original is judged on 3 cases Next is v1: one change.",
	});
	// how much is the person's to say, never the bench's
	expect(htmlAt("budget")).toContain(
		'title="You may spend up to $… to replay the original: gbench://shop-bot/exp:1"',
	);
});

test("the strip, from the app to v1: what is done and how far; to come, what it is or waits for", () => {
	expect(stepsAt("installed")).toEqual([
		"done · your app · connected",
		"next · conversations · from your app",
		"next · original replays · each one run again, 3 times",
		"next · judging · is each answer good?",
		"next · v1 · one change, on the same cases",
	]);
	expect(stepsAt("goal")).toEqual(stepsAt("installed"));
	expect(stepsAt("play")[1]).toBe(
		"now · conversations · 2 recorded 1 being played",
	);
	expect(stepsAt("budget")[2]).toBe(
		"next · original replays · waits for a budget",
	);
	expect(stepsAt("ask")[3]).toBe("next · judging · waits for the questions");
	expect(stepsAt("ready")[4]).toBe("next · v1 · comes next");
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

test("a judging of the original that stopped half way says so at its head too, never that it is done", () => {
	const [experiment = NO_EXPERIMENT] =
		firstMoment("ready").overview.experiments;
	const versions = experiment.versions.map((each) => ({
		...each,
		stage: {
			at: 3 as const,
			done: 26,
			of: 70,
			unit: "judgments" as const,
			words: "judging original · 26 of 70 judgments, stopped",
		},
	}));
	const { nextToCome: _, ...left } = experiment;
	expect(goingOnIn({ ...left, versions }, Date.now())).toEqual({
		what: "Judging stopped",
		far: "26 of 70 judgments",
	});
	// what is left of it was given up: judged on the answers there are
	expect(goingOnIn({ ...experiment, versions }, Date.now())?.what).toStartWith(
		"Done: the original is judged",
	);
});

test("at most two kinds of shadow at once, each gone once something stands there; none says that anybody will do something", () => {
	const shadowsAt = (moment: Moment) =>
		[...htmlAt(moment).matchAll(/data-component="Shadow">(.*?)<\/div>/g)].map(
			([, said]) => wordsOf(said),
		);
	const questions =
		"The questions to judge by come here, such as “does it say the date?”";
	const conversation = "A conversation from your app comes here, one row each.";
	expect(shadowsAt("installed")).toEqual([
		"What should get better comes here",
		questions,
		conversation,
	]);
	expect(shadowsAt("goal")).toEqual([questions, conversation]);
	expect(shadowsAt("play")).toEqual([
		questions,
		"“Can I still change the address?” · being played · 2 turns so far",
	]);
	expect(shadowsAt("ask")).toEqual([questions]);
	expect(shadowsAt("judge")).toEqual([]);
	expect(wordsOf(htmlAt("ready"))).toContain(
		"v1 comes next: one change, on the same cases original your app as it is today",
	);
	expect(wordsOf(htmlAt("ask"))).not.toContain("v1 comes next");
});

test("its cases: counted as they are played, not replayed yet, in and not judged, then its answers, a difference said in words", () => {
	const casesAt = (moment: Moment) =>
		/ Cases (.*)$/.exec(wordsOf(htmlAt(moment)))?.[1];
	expect(casesAt("play")).toStartWith("2 cases, 1 being played ");
	expect(casesAt("budget")).toContain(
		"“Where is my order?” · 3 turns · recorded",
	);
	expect(casesAt("budget")?.match(/· not replayed yet/g)).toHaveLength(3);
	expect(casesAt("replay")).toStartWith("3 cases · 3 replays each ");
	expect(casesAt("ask")?.match(/in, not judged/g)).toHaveLength(6);
	expect(casesAt("ready")).toContain("1 · 2 differs: no → yes");
	expect(wordsOf(htmlAt("judge"))).toContain(
		"says-the-date judge being judged",
	);
	expect(wordsOf(htmlAt("ready"))).toContain("says-the-date judge 1 of 9 yes");
});
