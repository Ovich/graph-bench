// `show tag:<t>` (the tag-unit spec): every try of each lab's current variant in one read, bounded, or whole in a file.
// And the tag's `--dry`, the cost on `--answers --json`, a grader's name with spaces.
import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { labNames, type TagBench, tagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
const made = () => {
	const bench = tagBench();
	benches.push(bench);
	return bench;
};
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});
type Shown = {
	labs: {
		variant: string;
		lab: string;
		tries: {
			round: number;
			n: number;
			status: string;
			cost?: number;
			error?: string;
			content: object[];
		}[];
	}[];
};
const blocks = [
	{ type: "thinking", thinking: "hidden" },
	{ type: "text", text: "said\nin two lines" },
	{ type: "tool_use", id: "toolu_1", name: "save", input: { note: "x" } },
];

async function tagged(labs: number) {
	const bench = made();
	const names = labNames(labs);
	for (const name of names) await bench.lab(name);
	const { variants, tries } = bench.context.records;
	for (const name of names) {
		variants.add({ name, lab: name, snapshot: "s", changes: [] });
		for (const n of [1, 2])
			tries.add({
				variant: name,
				round: 1,
				n,
				kind: "try",
				status: "answered",
				cost: 0.0011,
				response: { content: blocks, model: "m", usage: { input_tokens: 3 } },
			});
	}
	tries.add({
		variant: "c0x",
		round: 2,
		n: 3,
		kind: "try",
		status: "failed",
		error: "529 overloaded_error: busy",
	});
	tries.add({
		variant: "c0x",
		round: 3,
		n: 1,
		kind: "ask",
		question: "why?",
		status: "answered",
		response: { content: [{ type: "text", text: "an ask's answer" }] },
	});
	return bench;
}

test("text: each try's reply and tool calls as they are, a failure its reason; no thinking, id, usage or ask", async () => {
	const bench = await tagged(2);
	const shown = await bench.show("tag:t");
	expect(shown.exit).toBe(0);
	expect(shown.text.split("\naddress: ")[0]).toBe(
		[
			"tag t: 2 labs, 4 samples answered, 1 failed",
			"v:c0x/t:1  $0.0011",
			"said\nin two lines",
			'tool_use save {"note":"x"}',
			"v:c0x/t:2  $0.0011",
			"said\nin two lines",
			'tool_use save {"note":"x"}',
			"v:c0x/t:3  failed  529 overloaded_error: busy",
			"v:c1x/t:1  $0.0011",
			"said\nin two lines",
			'tool_use save {"note":"x"}',
			"v:c1x/t:2  $0.0011",
			"said\nin two lines",
			'tool_use save {"note":"x"}',
		].join("\n"),
	);
	const data = shown.data as Shown;
	expect(data.labs[0]?.tries[0]).toEqual({
		round: 1,
		n: 1,
		status: "answered",
		cost: 0.0011,
		content: [
			{ type: "text", text: "said\nin two lines" },
			{ type: "tool_use", name: "save", input: { note: "x" } },
		],
	});
	expect(data.labs[0]?.tries[2]).toEqual({
		round: 2,
		n: 3,
		status: "failed",
		error: "529 overloaded_error: busy",
		content: [],
	});
});

test("bounded: what is printed is the start of what --out writes, no lab cut, and it says how to have the rest", async () => {
	const bench = await tagged(200);
	const whole = await bench.show("tag:t", { out: "all.json" });
	expect(whole.exit).toBe(0);
	expect(whole.text.split("\n")).toHaveLength(
		whole.text.includes("\naddress: ") ? 2 : 1,
	);
	const file = join(String(bench.context.folder), "all.json");
	const all = JSON.parse(readFileSync(file, "utf8")) as Shown;
	expect(all.labs).toHaveLength(200);
	for (const max of [undefined, "300", "1"]) {
		const part = await bench.show("tag:t", max ? { max } : {});
		const { labs } = part.data as Shown;
		expect(labs.length).toBeGreaterThan(0);
		expect(JSON.parse(JSON.stringify(labs))).toEqual(
			all.labs.slice(0, labs.length),
		);
		expect(part.truncated).toBe(true);
		expect(part.text).toContain(`${labs.length} of 200 labs shown`);
		expect(part.next[0]).toBe("gbench show tag:t --out t.json");
		expect(JSON.stringify(part.data).length).toBeLessThan(
			max === undefined ? 24_200 : 2_000,
		);
	}
	const more = (await bench.show("tag:t", { max: "900000" })).data as Shown;
	expect(more.labs).toHaveLength(200);
	expect((await bench.show("tag:none")).exit).toBe(2);
	expect((await bench.show("tag:t", { out: "no/such/all.json" })).exit).toBe(2);
});

test("--answers --json gives each try's cost; a grader's name may hold spaces", async () => {
	const bench = await tagged(1);
	const answers = await bench.show("v:c0x", { answers: true });
	expect(
		(answers.data as { sides: { tries: { cost?: number }[] }[] }).sides[0]
			?.tries[0]?.cost,
	).toBe(0.0011);
	const { gradeVerb } = await import("./grade-verb");
	const graded = await gradeVerb(bench.context as never, {
		verb: "grade",
		args: ["v:c0x/t:1", "pass"],
		flags: { by: "the careful judge", why: "reads well" },
		folder: ".",
	});
	expect(graded.exit).toBe(0);
	expect(graded.text).toContain("(by the careful judge)");
});
