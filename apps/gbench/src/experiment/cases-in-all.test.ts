// `--cases <n>` is a number in all: a version's own cases count among it, whoever chose them, and the rest are drawn from
// every case it has not met. The line names them before it sends anything.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { casesAskedOf, pickedOf } from "./reading/waves";
import { type Shop, shopWith } from "./shop.fixture";

// git runs several times a version
setDefaultTimeout(60_000);

const open: Shop[] = [];
/** The shop, and the line that names a line's cases, said once and before it sent anything. */
const startedWith = async (conversations: number) => {
	const shop = shopWith({ conversations });
	open.push(shop);
	await shop.start();
	const casesSaidBy = async (typed: () => Parameters<Shop["judged"]>[0]) => {
		const sentBefore = shop.sent.length;
		const told: { line: string; sent: number }[] = [];
		shop.context.say = (line) => told.push({ line, sent: shop.sent.length });
		await shop.judged(typed());
		const said = told.filter(({ line }) => /cases? in all/.test(line));
		expect(said.map(({ sent }) => sent)).toEqual([sentBefore]);
		return said[0]?.line ?? "";
	};
	return { shop, casesSaidBy };
};
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

const names = (from: number, to: number) =>
	Array.from({ length: to - from + 1 }, (_, at) => `r${from + at}`);
const casesOf = ({ records }: Shop, version: string) => {
	const [newest] = records.experiments.list();
	if (!newest) throw new Error("no experiment");
	return casesAskedOf(newest.setup, version);
};

test("cases named for an earlier version are drawn for the next: 6 of its own, 10 in all takes 4 more, all the rest", async () => {
	const { shop, casesSaidBy } = await startedWith(16);
	const first = shop.worktree("a", "thank you, Monday it comes");
	await shop.judged(shop.tryIt(first, { cases: names(1, 12).join(",") }));
	const next = shop.worktree("b", "Monday it comes, thank you");
	const own = names(11, 16);
	await shop.judged(shop.tryIt(next, { cases: own.join(",") }));

	const ten = await casesSaidBy(() => shop.tryIt("v2", { cases: "10" }));
	const asked = casesOf(shop, "v2");
	expect(asked).toHaveLength(10);
	expect(asked.slice(0, 6).sort()).toEqual([...own].sort());
	expect(ten).toBe(
		`  10 cases in all: 6 done, 4 to run: ${asked.slice(6).join(", ")}`,
	);

	const all = await casesSaidBy(() => shop.tryIt("v2", { cases: "all" }));
	expect(casesOf(shop, "v2")).toHaveLength(16);
	expect(all).toStartWith("  16 cases in all: 10 done, 6 to run: r");
	expect(await casesSaidBy(() => shop.tryIt("v2", { cases: "16" }))).toBe(
		"  16 cases in all: 16 done, none to run",
	);
	// ten a count drew: picked are the six named for it, whatever v1 had named
	const [{ setup } = { setup: undefined }] = shop.records.experiments.list();
	expect(setup && pickedOf(setup, "v2").sort()).toEqual([...own].sort());
});

test("fewer there than asked: said with the names, before anything is sent, and why", async () => {
	const { shop, casesSaidBy } = await startedWith(3);
	const folder = shop.worktree("a", "thank you, Monday it comes");
	const said = await casesSaidBy(() => shop.tryIt(folder, { cases: "5" }));
	expect(said).toBe(
		`  3 cases in all, not 5, no other has a run: 3 to run: ${casesOf(shop, "v1").join(", ")}`,
	);
});

test("finish --confirm alone keeps to cases no version ran on, and names them too", async () => {
	const { shop, casesSaidBy } = await startedWith(8);
	const folder = shop.worktree("a", "thank you, Monday it comes");
	await shop.judged(shop.tryIt(folder, { cases: names(1, 5).join(",") }));
	const said = await casesSaidBy(() => shop.confirm(folder, "all"));
	expect(said).toMatch(/^ {2}3 cases in all: 3 to run: r\d, r\d, r\d$/);
	for (const name of names(1, 5)) expect(said).not.toContain(name);
});
