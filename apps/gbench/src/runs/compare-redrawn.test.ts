// A comparison set up with the wrong replies or sources, no judge having picked yet, is drawn again under its number by the
// same line given them (exp:20's compare:30); one with picks never is. `--fresh` reads the sources the last one read.
import { afterEach, expect, test } from "bun:test";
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
import { EXIT } from "@graph-bench/contracts";
import {
	comparedBench,
	filesOf,
	holds,
	judged,
	judgeFileRead,
} from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
const folders: string[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
	for (const folder of folders.splice(0))
		rmSync(folder, { recursive: true, force: true });
});
async function made() {
	const all = await comparedBench(6, { n: "2" });
	benches.push(all.bench);
	await all.send("shorter", "2");
	return all;
}
const linesOf = (bench: TagBench, shown: string) => {
	const { tries, variants } = bench.context.records;
	return variants
		.takenNames()
		.flatMap((name) =>
			tries.ofVariant(name).map((each) =>
				JSON.stringify({
					reply: `v:${name}/t:${each.n}`,
					text: `${name} ${shown}`,
				}),
			),
		)
		.join("\n");
};

test("an unjudged comparison given other replies is drawn again under its number, its old files gone", async () => {
	const { bench } = await made();
	const first = await bench.compare(["v:c0x-2"], { pairs: "2" });
	const before = filesOf(first);
	expect(before.length).toBeGreaterThan(0);
	const again = await bench.compare(
		["v:c0x-2"],
		{ pairs: "2", replies: "rules/as-shown.jsonl" },
		linesOf(bench, "as shown"),
	);
	expect(again.exit).toBe(EXIT.done);
	expect(again.text).toContain(
		"compare:1 drawn again: no judge had picked, and this line gives it replies by as-shown@",
	);
	expect(bench.context.records.comparisons.of(1)).toHaveLength(1);
	const after = filesOf(again);
	for (const path of after)
		expect(judgeFileRead(path).pairs[0]?.replies.join(" ")).toContain(
			"as shown",
		);
	for (const path of before.filter((each) => !after.includes(each)))
		expect(existsSync(path)).toBe(false);
	// the same line again: the comparison waits for its judges, nothing is drawn
	const waiting = await bench.compare(
		["v:c0x-2"],
		{ pairs: "2", replies: "rules/as-shown.jsonl" },
		linesOf(bench, "as shown"),
	);
	expect(waiting.exit).toBe(EXIT.stillRunning);
	expect(waiting.text).not.toContain("drawn again");
});

test("one a judge has picked on stays as it was set up, and says so", async () => {
	const { bench } = await made();
	const first = await bench.compare(["v:c0x-2"], { pairs: "2" });
	const [one = ""] = filesOf(first);
	const seen = judgeFileRead(one);
	writeFileSync(
		seen.picks,
		`${JSON.stringify({ pair: seen.pairs[0]?.id, better: "1", why: "x" })}\n`,
	);
	const answer = await bench.compare(
		["v:c0x-2"],
		{ pairs: "2", replies: "rules/as-shown.jsonl" },
		linesOf(bench, "as shown"),
	);
	expect(answer.text).toContain(
		"compare:1 has answers from its judges: it stays as it was set up",
	);
	expect(existsSync(one)).toBe(true);
});

test("--fresh: the sources the experiment keeps are read again; replies given as lines are asked for again", async () => {
	const { bench, cases } = await made();
	const sources = mkdtempSync(join(tmpdir(), "gbench-sources-"));
	folders.push(sources);
	mkdirSync(sources, { recursive: true });
	for (const name of cases)
		writeFileSync(join(sources, `${name}.txt`), `facts of ${name}`);
	judged(
		await bench.compare(["v:c0x-2"], { pairs: "2", sources }),
		holds("shorter"),
	);
	await bench.compare(["v:c0x-2"], { pairs: "2" });
	for (const ending of ["", "-2"])
		for (let at = 0; at < 6; at++)
			await bench.resend({ n: "2" }, [`v:c${at}x${ending}`]);
	const fresh = await bench.compare(["v:c0x-2"], { pairs: "2", fresh: true });
	expect(fresh.exit).toBe(EXIT.done);
	expect(fresh.text).toContain(`sources ${sources}: as exp:1 keeps them`);
	expect(readFileSync(filesOf(fresh)[0] ?? "", "utf8")).toContain("facts of");

	const ruled = await made();
	const lines = () => linesOf(ruled.bench, "as shown");
	judged(
		await ruled.bench.compare(
			["v:c0x-2"],
			{ pairs: "2", replies: "rules/as-shown.jsonl" },
			lines(),
		),
		holds("shorter"),
	);
	await ruled.bench.compare(
		["v:c0x-2"],
		{ pairs: "2", replies: "rules/as-shown.jsonl" },
		lines(),
	);
	for (const ending of ["", "-2"])
		for (let at = 0; at < 6; at++)
			await ruled.bench.resend({ n: "2" }, [`v:c${at}x${ending}`]);
	const refused = await ruled.bench.compare(["v:c0x-2"], {
		pairs: "2",
		fresh: true,
	});
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain("read the replies by as-shown@");
	expect(refused.text).toContain("give --replies again");
});

test("--replies <reader> is given once: the next compare reads by it, and says so", async () => {
	const { bench } = await made();
	const folder = bench.context.records.project.recordsFolder;
	mkdirSync(join(folder, "readers"), { recursive: true });
	writeFileSync(
		join(folder, "readers", "shown.mjs"),
		"export default ({ reply }) => `shown: ${reply}`;",
	);
	const first = await bench.compare(["v:c0x-2"], {
		pairs: "2",
		replies: "shown",
	});
	expect(first.exit).toBe(EXIT.done);
	for (const path of filesOf(first))
		expect(judgeFileRead(path).pairs[0]?.replies.join(" ")).toContain(
			"shown: ",
		);
	expect(bench.context.records.comparisons.of(1)[0]?.setup.replies).toMatch(
		/^reader:shown@[0-9a-f]{8}$/,
	);
	// read again without --replies: the same rule, the comparison waits for its judges, nothing drawn again
	const again = await bench.compare(["v:c0x-2"], { pairs: "2" });
	expect(again.exit).toBe(EXIT.stillRunning);
	expect(bench.context.records.comparisons.of(1)).toHaveLength(1);
});
