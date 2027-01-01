// The experiments, the page's thread's: through a line's whole life its answer is the one the machinery gives, and says
// what runs, never that it stopped (US2).
import { expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { join } from "node:path";
import type {
	ExperimentsOverview,
	OverviewExperiment,
} from "@graph-bench/contracts";
import { Overview } from "../experiment";
import { Halts } from "../experiment/halts";
import { type Shop, shopWith } from "../experiment/shop.fixture";
import { openReader } from "../records/reader";
import { answersFrom } from "./answers";
import { experimentsRoutes } from "./experiments-routes";

// git runs several times a version
setDefaultTimeout(60_000);

/** What the page's thread answers of the shop's records, over a connection of its own. */
function thread({ folder, records }: Shop, isBenchUp = true) {
	const reader = openReader(
		join(records.project.recordsFolder, "records.sqlite"),
		{ checkout: folder, project: folder },
		{ isBenchUp },
	);
	if (!reader) throw new Error("no records");
	const routes = experimentsRoutes(answersFrom(reader));
	const server = { timeout: () => {} } as never;
	const asked = (path: string, params = {}) =>
		Object.assign(new Request(`http://127.0.0.1${path}`), { params }) as never;
	return {
		// an answer is worked out as it is asked, before anything else goes on
		list: () => routes["/api/experiments"](asked("/api/experiments"), server),
		one: (n: string) =>
			routes["/api/experiments/:n"](
				asked(`/api/experiments/${n}`, { n }),
				server,
			),
		close: () => reader.close(),
	};
}

test("a line's whole life, from the one a refusal had stopped: at each change the page's thread says what the machinery says, and that it runs", async () => {
	const shop = shopWith();
	await shop.start();
	Halts.note(shop.records, "try", {
		exit: 2,
		text: "refused: over the project's budget",
		next: [],
	});
	const folder = shop.worktree("a", "Monday it comes, thank you");
	const page = thread(shop);
	const looks: Promise<void>[] = [];
	const did = new Set<string>();
	const look = () => {
		const said = [page.list(), page.one("1")];
		const setups = Overview.setupsOf(shop.records);
		const kept = [
			{
				experiments: Overview.listed(shop.records),
				...(setups.length ? { setups } : {}),
			},
			Overview.shown(shop.records, 1),
		].map((each) => JSON.stringify(each));
		const step = shop.records.now.line("")?.step?.what;
		looks.push(
			(async () => {
				const [list, one] = await Promise.all(
					said.map(async (each) => (await each).json()),
				);
				const [listKept, oneKept] = kept.map((each) => JSON.parse(each));
				expect(list).toEqual(listKept);
				expect(one).toEqual(oneKept);
				if (!step) return;
				const [listed] = (list as ExperimentsOverview).experiments;
				const { stage, now } = one as OverviewExperiment;
				did.add(now?.what ?? `nothing said while ${step}`);
				expect(listed?.now).toEqual(now as never);
				expect(stage?.halt).toBeUndefined();
				expect(stage?.words).not.toContain("stopped");
			})(),
		);
	};
	const { now } = shop.records;
	const keepLine = now.keepLine;
	const keeping = spyOn(now, "keepLine").mockImplementation((place, state) => {
		keepLine(place, state);
		look();
	});
	shop.ways.onReplay = look;
	const line = shop.judged(shop.tryIt(folder));
	expect((await line).exit).toBe(0);
	await Bun.sleep(0);
	look();
	await Promise.all(looks);
	expect([...did].filter((what) => what.startsWith("nothing"))).toEqual([]);
	expect(did.has("getting ready")).toBe(true);
	expect(did.has("replaying")).toBe(true);
	expect(did.has("judging") || did.has("waiting for a judge")).toBe(true);
	keeping.mockRestore();
	page.close();
});

test("one that is gone: 404; the bench gone too, nothing is said to run", async () => {
	const shop = shopWith();
	await shop.start();
	const at = Date.now();
	shop.records.now.keepLine("", {
		line: { typed: "gbench try v1" },
		doing: "",
		step: { what: "getting ready", since: at },
		out: [],
		before: 0,
		began: { line: "gbench try v1", at, recordedAt: at },
	});
	const [up, down] = [thread(shop), thread(shop, false)];
	const said = async (from: typeof up) =>
		((await (await from.one("1")).json()) as OverviewExperiment).now?.what;
	expect(await said(up)).toBe("getting ready");
	expect(await said(down)).toBeUndefined();
	expect((await up.one("9")).status).toBe(404);
	up.close();
	down.close();
});
