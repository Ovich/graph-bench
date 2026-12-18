// `exp:<n> --reopen`: an ended experiment running again as it was, nothing asked again.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Records } from "../records";
import { RECORDED } from "../records/recorded-fixture";
import { experimentVerb } from ".";

async function opened() {
	let now = Date.parse("2026-12-17T10:00:00Z");
	const clock = () => {
		now += 1000;
		return new Date(now);
	};
	const home = mkdtempSync(join(tmpdir(), "gbench-reopen-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({
		name: "w",
		source: RECORDED,
		folder: join(folder, "w"),
	});
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	const verb = (
		args: string[],
		flags: Record<string, string | boolean>,
		inputText?: string,
	) =>
		experimentVerb(context, {
			verb: "experiment",
			args,
			flags,
			folder: ".",
			...(inputText ? { inputText } : {}),
		});
	const mandate = (question: string) =>
		verb(
			[question],
			{ agreed: "yes" },
			JSON.stringify({
				good: "g",
				read: ["response.text"],
				budget: 5,
				cases: "w",
				self_check: false,
				involve: "together",
			}),
		);
	await mandate("q");
	return { context, records, verb, mandate };
}

test("an ended experiment reopens running, as it was, with a reopened event", async () => {
	const { records, verb } = await opened();
	const before = records.experiments.get(1);
	await verb([], { end: true });
	const answer = await verb(["exp:1"], { reopen: true });
	expect(answer.exit).toBe(EXIT.done);
	expect(answer.text).toContain("reopened exp:1: q");
	const now = records.experiments.get(1);
	expect(now?.state).toBe("agreed");
	expect(now?.ended).toBeUndefined();
	expect(now?.mandate).toEqual(before?.mandate);
	expect(now?.rubrics).toEqual(before?.rubrics);
	expect(records.experimentEvents.of(1).at(-1)?.kind).toBe("reopened");
	expect(records.experiments.current()?.id).toBe(1);
});

test("--reopen is refused on a running one, without an address, and while another runs", async () => {
	const { verb, mandate } = await opened();
	const running = await verb(["exp:1"], { reopen: true });
	expect(running.exit).toBe(EXIT.refused);
	expect(running.text).toContain("only an ended one reopens");
	expect((await verb([], { reopen: true })).exit).toBe(EXIT.refused);
	await verb([], { end: true });
	await mandate("another question");
	const other = await verb(["exp:1"], { reopen: true });
	expect(other.exit).toBe(EXIT.refused);
	expect(other.text).toContain("exp:2 is running");
	expect(other.next).toContain("gbench experiment --end");
});
