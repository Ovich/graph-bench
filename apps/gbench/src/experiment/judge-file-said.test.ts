// Where one judge file is, said as a line first writes some under a rubric: read before anything is believed, it shows
// what the judges are shown. Once a rubric, whoever listens then; the judges' own loop never sees it.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import type { VerbAnswer } from "@graph-bench/contracts";
import { FILE, type Shop, shopWith } from "./shop.fixture";

setDefaultTimeout(60_000);

const open: Shop[] = [];
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

const FIRST = "Monday it comes, thank you";
const SAID =
	/^ {2}read one judge file whole before you believe a result: (\S+\.txt): is it what the person would have in hand, nothing missing, nothing extra\? Its judge answers it, not you$/;

/** A shop, and the paths its lines said, each beside how many replays were sent by then. */
const listened = () => {
	const shop = shopWith();
	open.push(shop);
	const paths: string[] = [];
	shop.context.say = (line) => {
		const [, path] = SAID.exec(line) ?? [];
		if (path) paths.push(path);
	};
	return { shop, paths };
};

test("the first files of an experiment: one of them is named, as it stands, before its judges answer; no later wave says it", async () => {
	const { shop, paths } = listened();
	await shop.start();
	const made = shop.worktree("a", FIRST);
	const line = shop.tryIt(made, { cases: "3" });
	const given = await shop.judging();
	await line;
	expect(paths).toHaveLength(1);
	const [path = ""] = paths;
	expect(existsSync(path)).toBe(true);
	expect(readFileSync(path, "utf8")).toContain("You judge outputs");
	// reading it is no turn of it: the judging panel was handed it, once
	expect(given.filter((each) => each === path)).toHaveLength(1);
	// it names no version
	expect(path).not.toMatch(/original|v1/);

	await shop.judged(shop.tryIt(made, { cases: "6" }));
	const other = shop.worktree("b", "It comes on Monday, thanks");
	await shop.judged(shop.tryIt(other, { cases: "6" }));
	expect(paths).toHaveLength(1);
});

test("a rubric changed says one of its own files, once", async () => {
	const { shop, paths } = listened();
	await shop.start();
	const made = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(made));
	shop.write(
		FILE.replace(
			"    kind:",
			"    facts: { yes or no: Does it promise only what it can keep? }\n    kind:",
		),
	);
	await shop.start();
	await shop.judged(shop.tryIt(made));
	await shop.judged(shop.tryIt(made, { cases: "8" }));
	expect(paths).toHaveLength(2);
	expect(readFileSync(paths[1] ?? "", "utf8")).toContain("criterion: facts:");
});

test("a rubric of checks alone writes no judge file and says none", async () => {
	const { shop, paths } = listened();
	shop.write(
		FILE.replace(/ {2}better:\n.*\n/, "").replace(/ {4}kind:.*\n/, ""),
	);
	expect((await shop.start()).exit).toBe(0);
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	expect(paths).toEqual([]);
});

test("written once its caller has gone, it is told with the answer of the same line typed again", async () => {
	const { shop, paths } = listened();
	await shop.start();
	const made = shop.worktree("a", FIRST);
	let goOn = () => {};
	const held = new Promise<void>((resolve) => {
		goOn = resolve;
	});
	const { sender } = shop.ways;
	shop.ways.sender = (...given) => {
		const its = sender?.(...given) as ReturnType<NonNullable<typeof sender>>;
		return {
			...its,
			replay: async (...asked) => {
				await held;
				return its.replay(...asked);
			},
		};
	};
	shop.context.boundMs = 100;
	const first: VerbAnswer = await shop.tryIt(made, { cases: "3" });
	expect(first.exit).toBe(3);
	goOn();
	while (!shop.records.comparisons.of(1).at(-1)?.setup.files.length)
		await Bun.sleep(5);
	expect(paths).toEqual([]);
	shop.context.boundMs = 30_000;
	const notes: string[] = [];
	shop.context.notes = notes;
	await shop.judged(shop.tryIt(made, { cases: "3" }));
	expect(notes.filter((each) => SAID.test(each))).toHaveLength(1);
});
