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
import type { ReplaySender } from "../experiment/replays";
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
	/** The routes, `then` called at the moment an answer is read: what is written before or after is none of it. */
	const routesTelling = (then: () => void) =>
		experimentsRoutes(
			answersFrom({
				...reader,
				atOneMoment: (read) =>
					reader.atOneMoment(() => {
						const its = read();
						then();
						return its;
					}),
			}),
		);
	const server = { timeout: () => {} } as never;
	const asked = (path: string, params = {}) =>
		Object.assign(new Request(`http://127.0.0.1${path}`), { params }) as never;
	return {
		// the last moment told is the answer's own: those before it are of what was worked out ahead
		list: (then = () => {}) =>
			routesTelling(then)["/api/experiments-listed"](
				asked("/api/experiments-listed"),
				server,
			),
		listBefore: () =>
			routesTelling(() => {})["/api/experiments"](
				asked("/api/experiments"),
				server,
			),
		one: (n: string, then = () => {}) =>
			routesTelling(then)["/api/experiments/:n"](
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
		/** What the page is answered, and what the machinery says at that very moment. */
		const both = async (ask: (then: () => void) => Promise<Response>) => {
			const machinery = () => {
				const setups = Overview.setupsOf(shop.records);
				const list: ExperimentsOverview = {
					experiments: Overview.listed(shop.records),
					...(setups.length ? { setups } : {}),
				};
				return {
					list: JSON.stringify(list),
					one: JSON.stringify(Overview.shown(shop.records, 1)),
					step: shop.records.now.line("")?.step?.what,
				};
			};
			let kept = machinery();
			const answer = await ask(() => {
				kept = machinery();
			});
			return {
				said: await answer.json(),
				list: JSON.parse(kept.list) as ExperimentsOverview,
				one: JSON.parse(kept.one) as OverviewExperiment,
				step: kept.step,
			};
		};
		looks.push(
			(async () => {
				const [ofList, ofOne] = await Promise.all([
					both(page.list),
					both((then) => page.one("1", then)),
				]);
				expect(ofList.said).toEqual(ofList.list);
				expect(ofOne.said).toEqual(ofOne.one);
				if (ofList.step)
					expect(ofList.list.experiments[0]?.now).toEqual(
						ofList.one.now as never,
					);
				const { step } = ofOne;
				if (!step) return;
				const { stage, now } = ofOne.one;
				did.add(now?.what ?? `nothing said while ${step}`);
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
	// its server takes its time to start, as a real one: the page is answered while the line gets ready
	const { sender } = shop.ways;
	shop.ways.sender = (...its) => {
		const made = sender?.(...its) as ReplaySender;
		return {
			...made,
			check: async (...asked) => {
				await Promise.all(looks);
				return made.check(...asked);
			},
		};
	};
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

test("the list's address before this build answers 404: a page of 0.4.24 still open reads each experiment whole there, and keeps what it drew", async () => {
	const shop = shopWith();
	await shop.start();
	const page = thread(shop);
	expect((await page.listBefore()).status).toBe(404);
	const { experiments } = (await (
		await page.list()
	).json()) as ExperimentsOverview;
	expect(experiments.map(({ n }) => n)).toEqual([1]);
	page.close();
});
