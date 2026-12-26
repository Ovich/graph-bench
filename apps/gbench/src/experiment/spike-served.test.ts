// SPIKE: an experiment of 700 tries served as marks; the waiting reasons; dollars by token kind add up.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Cost } from "../cost";
import { Records } from "../records";
import { Experiment, experimentVerb, verdictVerb } from ".";

const ms = (run: () => unknown) => {
	const took: number[] = [];
	for (let i = 0; i < 5; i++) { const t = performance.now(); run(); took.push(performance.now() - t); }
	return took.sort((a, b) => a - b)[2]!.toFixed(1);
};

for (const graders of [0, 2])
	test(`700 tries, ${graders} graders`, async () => {
		let now = Date.parse("2026-12-11T10:00:00Z");
		const clock = () => new Date((now += 1));
		const home = mkdtempSync(join(tmpdir(), "gbench-served-"));
		const folder = join(home, "project");
		mkdirSync(folder);
		const records = Records.open(folder, { home, clock });
		const context = { folder, clock, authHeader: undefined, records };
		await experimentVerb(context, { verb: "experiment", args: ["q"], flags: { agreed: "yes" }, folder: ".",
			inputText: JSON.stringify({ good: "g", read: ["response.text"], budget: 5, involve: "on [keep]", peers: [] }) });
		const reply = "word ".repeat(2400); // 12 KB
		let count = 0;
		for (let lab = 0; lab < 67; lab++) {
			records.labs.create({ name: `l${lab}`, source: { from: "new" }, folder: join(folder, `l${lab}`) });
			for (const variant of [`l${lab}`, `l${lab}-2`]) {
				records.variants.add({ name: variant, lab: `l${lab}`, snapshot: "s", changes: [], why: `idea ${lab % 37}` });
				for (let n = 1; n <= 6 && count < 700; n++, count++) {
					records.tries.add({ variant, round: 1, n, kind: "try", status: n === 6 && lab === 0 ? "failed" : "answered", cost: 0.001,
						sentMs: now, response: { content: [{ type: "text", text: reply }] }, usage: { input_tokens: 10, output_tokens: 100 + n }, experiment: 1 });
					for (let g = 0; g < graders; g++)
						records.grades.add({ target: { kind: "try", variant, n }, ok: n % 2 === 0, why: "w", by: `judge${g}` });
				}
			}
		}
		const detail = Experiment.detail(context, "exp:1");
		if (!detail?.tries) throw new Error("none");
		expect(detail.tries).toHaveLength(count);
		expect(detail.tries.filter((t) => t.status === "failed").length).toBe(2);
		expect(detail.tries[0]).toMatchObject({ variant: "l0", n: 1, output: 101 });
		expect(detail.tries[0]?.grades?.length ?? 0).toBe(graders);
		const { tries, ...rest } = detail;
		console.log(`${count} tries, ${graders} graders: whole detail ${ms(() => Experiment.detail(context, "exp:1"))} ms · marks query ${ms(() => records.tries.marksOf(1))} ms · grades per variant ${ms(() => { for (const v of new Set(tries.map((t) => t.variant))) records.grades.list({ variant: v }); })} ms · whole tries today ${ms(() => records.tries.ofExperiment(1))} ms · JSON +${(JSON.stringify(tries).length / 1024).toFixed(0)} KB on ${(JSON.stringify(rest).length / 1024).toFixed(0)} KB`);
	}, 90000);

test("the waiting reason is served", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-wait-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let now = Date.parse("2026-12-11T10:00:00Z");
	const clock = () => new Date((now += 1000));
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	await experimentVerb(context, { verb: "experiment", args: ["q"], flags: { agreed: "yes" }, folder: ".",
		inputText: JSON.stringify({ good: "g", read: ["response.text"], budget: 5, involve: "on [keep]", peers: [] }) });
	records.labs.create({ name: "w", source: { from: "new" }, folder: join(folder, "w") });
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [], why: "i" });
	records.variants.add({ name: "w-2", lab: "w", parent: "w", snapshot: "s", changes: [], why: "shorter" });
	records.tries.add({ variant: "w-2", round: 1, n: 1, kind: "try", status: "answered", cost: 0, sentMs: now, response: { content: [] }, experiment: 1 });
	expect(Experiment.detail(context, "exp:1")?.waiting).toBeUndefined();
	const filed = await verdictVerb(context, { verb: "verdict", args: ["v:w-2", "keep", "shorter holds"], flags: {}, folder: "." } as never);
	const detail = Experiment.detail(context, "exp:1");
	expect(detail?.state).toBe("with you");
	expect(detail?.waiting?.length).toBe(1);
	console.log("filed:", filed.text.split("\n")[0], "| state", detail?.state, "| waiting", detail?.waiting);
});

test("dollars by token kind add up to the call's cost", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-parts-"));
	const context = { records: { project: { folder } } } as never;
	for (const model of ["claude-haiku-5-5", "claude-opus-5-5"])
		for (const split of ["not reported", { fiveMin: 1000, oneHour: 800 }] as const) {
			const cost = Cost.ofUsage(context, model, { reported: "full", input: 22000, read: 20000, written: 1800, plain: 200, output: 900, split, outputFrom: "usage" } as never);
			const parts = cost.parts!;
			expect(parts.plain + parts.read + parts.written + parts.output).toBeCloseTo(cost.cost!, 12);
			console.log(model, JSON.stringify(parts), cost.cost);
		}
});
