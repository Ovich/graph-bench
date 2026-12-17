// Every `next:` line `confirm` prints runs as printed (criterion-verdicts T8), in sequence, to the comparison: the kept
// version was sent on the tuning set alone, its request on the test set carried over from its edit; the original's
// line names it.
import { afterEach, expect, test } from "bun:test";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { comparedBench, filesOf, holds, judged } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

/** A printed line, run as typed: `gbench <verb> <args…> [--flag value | --flag]…`, quotes as a shell reads them. */
function run(bench: TagBench, line: string): Promise<VerbAnswer> {
	const words = [...line.matchAll(/'([^']*)'|(\S+)/g)].map(
		(match) => match[1] ?? match[2] ?? "",
	);
	const [gbench, verb, ...rest] = words;
	expect(gbench).toBe("gbench");
	const args: string[] = [];
	const flags: Record<string, string | boolean> = {};
	for (let at = 0; at < rest.length; at++) {
		const word = rest[at] as string;
		if (!word.startsWith("--")) {
			args.push(word);
			continue;
		}
		const value = rest[at + 1];
		if (value === undefined || value.startsWith("--"))
			flags[word.slice(2)] = true;
		else {
			flags[word.slice(2)] = value;
			at++;
		}
	}
	const verbs: Record<string, () => Promise<VerbAnswer>> = {
		resend: () => bench.resend(flags, args),
		confirm: () => bench.confirm(args, flags),
		compare: () => bench.compare(args, flags),
	};
	const runs = verbs[verb ?? ""];
	if (!runs) throw new Error(`a line this test cannot run: ${line}`);
	return runs();
}

test("confirm's next: lines run as printed: the test set's request of the kept version carried from its edit, the original named", async () => {
	const { bench, send } = await comparedBench(3, {
		more: { cases: { of: "tag:t", test: "tag:h" } },
		test: ["h0x", "h1x"],
	});
	benches.push(bench);
	await send("shorter");
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	expect(
		(await bench.decide(["v1", "keep", "reads better"], { agreed: "yes" }))
			.exit,
	).toBe(EXIT.done);
	const asked = await bench.confirm(["v1"], { samples: "2" });
	expect(asked.exit).toBe(EXIT.done);
	const draws = asked.next.filter((line) => line.startsWith("gbench resend"));
	expect(draws.length).toBeGreaterThan(0);
	for (const line of draws) expect(line).toContain("--version");
	for (const line of draws) {
		const ran = await run(bench, line);
		expect([line, ran.exit, ran.text]).toEqual([line, EXIT.done, ran.text]);
		// inside the confirm, a draw leads back to it, at the keep's own count (v2-F7)
		expect(ran.next[0]).toBe("gbench confirm v1 --samples 5");
	}
	// the test labs hold v1 now, with its why: the same version, not a new one
	const v1 = bench.context.records.variants
		.ofLab("h0x")
		.find((variant) => variant.why === "shorter");
	expect(v1).toBeDefined();
	const confirmLine = asked.next.at(-1) as string;
	expect(confirmLine).toBe("gbench confirm v1 --samples 2");
	const compared = await run(bench, confirmLine);
	expect(compared.exit).not.toBe(EXIT.refused);
	// with the judges: its next: is confirm again, never compare (v2-F15)
	expect(compared.next.some((line) => line.startsWith("gbench compare"))).toBe(
		false,
	);
	expect(compared.next).toContain(confirmLine);
	// run again while the judges read: the same line, never a dead end (v2-F15)
	const still = await run(bench, confirmLine);
	expect(still.exit).toBe(EXIT.stillRunning);
	expect([
		still.text.includes("same comparison") ||
			still.text.includes("judges still out"),
		still.next,
	]).toEqual([true, [confirmLine]]);
	expect(compared.text).not.toContain("new samples a case on all");
	// the judges read; the same line again prints the comparison's result, and draws nothing
	judged(compared, holds("shorter"));
	for (const rule of ["first", "again"]) {
		const before = bench.total();
		const result = await run(bench, confirmLine);
		expect([rule, result.exit]).toEqual([rule, EXIT.done]);
		expect(result.next.some((line) => line.startsWith("gbench resend"))).toBe(
			false,
		);
		expect(result.text).not.toContain("new samples a case on all");
		expect(bench.total()).toBe(before);
	}
	// only --again draws anew
	const anew = await bench.confirm(["v1"], { samples: "2", again: true });
	// both sides drawn anew, the original too (v2-F3)
	const anewDraws = anew.next.filter((line) =>
		line.startsWith("gbench resend"),
	);
	expect(anewDraws.some((line) => line.includes("--version v1"))).toBe(true);
	expect(anewDraws.some((line) => line.includes("--version original"))).toBe(
		true,
	);
	for (const line of anew.next.slice(0, -1)) {
		const ran = await run(bench, line);
		expect(ran.exit).toBe(EXIT.done);
	}
	// drawn since the newest comparison, both sides: the plain line compares them
	expect(anew.next.at(-1)).toBe("gbench confirm v1 --samples 2");
	const second = await run(bench, anew.next.at(-1) as string);
	expect(second.text).not.toContain("new samples a case on all");
	expect(filesOf(second).length).toBeGreaterThan(0);
	// its rerun while the judges read: back to confirm, never compare (v2-F7)
	const waiting = await run(bench, "gbench confirm v1 --samples 2");
	expect(waiting.next.some((line) => line.startsWith("gbench compare"))).toBe(
		false,
	);
}, 30_000);

test("a version never sent on a lab is carried there from its edit; on other text, the reason says what to send", async () => {
	const { bench, send } = await comparedBench(2, { test: ["h0x", "h1x"] });
	benches.push(bench);
	await send("shorter");
	const carried = await bench.resend({ tag: "h", version: "v1", n: "2" });
	expect([carried.exit, carried.text]).toEqual([EXIT.done, carried.text]);
	for (const lab of ["h0x", "h1x"])
		expect(
			bench.answeredOf(
				bench.context.records.variants
					.ofLab(lab)
					.find((each) => each.why === "shorter")?.name ?? "",
			),
		).toBe(2);
	// a test lab whose system differs: v1's edit was made on other text
	await bench.lab("h2x", "h", "what is asked", "another system");
	const apart = await bench.resend({
		tag: "h",
		version: "v1",
		n: "1",
		dry: true,
	});
	expect(apart.text).toContain(
		"v1's edit of system[0].system.md was made on other text than h2x's (on c0x): send it from your code under its why 'shorter'",
	);
});
