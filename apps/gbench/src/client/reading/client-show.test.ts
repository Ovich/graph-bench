// `show <run> --client` (one-design#D5), the trace without custom events, and the page-API route (one-design#D14),
// on a run whose stream carried custom events.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VerbRequest } from "@graph-bench/contracts";
import { Calls } from "../../calls";
import { CallReading } from "../../calls/reading";
import { clientResponse } from "../../instance/read-api";
import { Records } from "../../records";
import { showVerb } from "../../runs/run-show";
import { Client } from ".";

const clock = () => new Date("2026-12-04T10:00:00Z");

function runWithCustomEvents(customs: unknown[]) {
	const home = mkdtempSync(join(tmpdir(), "gbench-client-show-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const run = { graphId: "agent", name: "r1" };
	records.runs.create({
		...run,
		threadId: "t1",
		runId: "run-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: clock().toISOString(),
	});
	const context = { records };
	const fold = Calls.follow(context, run);
	customs.forEach((data, index) => {
		fold.part(
			{ event: "custom", namespace: ["draft:1"], data },
			clock().getTime() + index,
		);
		records.state.addCustomEvent(run, {
			namespace: "draft:1",
			step: 1,
			value: data,
		});
	});
	fold.end({ status: "success" });
	return { context, run, records };
}

const EVENTS = [
	{ kind: "text", text: "Hel" },
	{ kind: "text", text: "lo" },
	{ kind: "change", channel: "notes", value: 1 },
];

test("show --client prints IN, OUT and the output, a change with no state write marked", () => {
	const { context, run } = runWithCustomEvents(EVENTS);
	const answer = Client.showRun(context, run);
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain("OUT  3 events in 2 rows");
	expect(answer.text).toContain("text ×2  Hello");
	expect(answer.text).toContain("⚠ no write of notes in this run");
	expect(answer.next).toContain("gbench show agent/r1/client/out/1");
	expect((answer.data as { out: unknown[] }).out).toHaveLength(2);
});

test("--kind keeps the rows of those kinds; an unknown kind is refused with the kinds the run has", () => {
	const { context, run } = runWithCustomEvents(EVENTS);
	const only = Client.showRun(context, run, { kinds: ["change"] });
	expect(only.text).toContain("OUT  1 of 3 events in 1 of 2 rows");
	expect(only.text).not.toContain("Hello");
	const refused = Client.showRun(context, run, { kinds: ["step"] });
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("its kinds: text, change");
});

test("a bounded answer says what was left and where to read it", () => {
	const { context, run } = runWithCustomEvents(
		Array.from({ length: 50 }, (_, index) => ({
			kind: "step",
			label: `s${index}`,
		})),
	);
	const answer = Client.showRun(context, run, { maxChars: 600 });
	expect(answer.truncated).toBe(true);
	expect(answer.text).toMatch(/… \d+ more lines/);
});

test("client/out/<n> gives one event whole; a number out of range is refused", () => {
	const { context, run } = runWithCustomEvents(EVENTS);
	const whole = Client.showOut(context, run, "2");
	expect(whole.exit).toBe(0);
	expect(whole.text).toContain('"channel": "notes"');
	expect(Client.showOut(context, run, "9").exit).toBe(2);
});

test("a thread lists the client of each of its runs", () => {
	const { context } = runWithCustomEvents(EVENTS);
	const answer = Client.showThread(context, {
		graphId: "agent",
		threadId: "t1",
	});
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain("agent/r1  input");
	expect(
		Client.showThread(context, { graphId: "agent", threadId: "none" }).exit,
	).toBe(2);
});

test("the trace lists no custom event and points at the Client", () => {
	const { context, records, run } = runWithCustomEvents(EVENTS);
	const held = records.runs.get(run);
	if (!held) throw new Error("no run");
	const part = CallReading.runPart(context, held);
	expect(part.rows.filter((row) => row.kind === "custom")).toEqual([]);
	expect(part.lines).toContain(
		"3 custom events → gbench show agent/r1 --client",
	);
});

test("the page route answers the reading, 404 for an unknown run", async () => {
	const { records } = runWithCustomEvents(EVENTS);
	const found = clientResponse(records, { graphId: "agent", run: "r1" });
	const reading = (await found.json()) as {
		in: unknown[];
		out: { match: unknown }[];
		output: unknown;
	};
	expect(reading.out).toHaveLength(2);
	expect(reading.out[1]?.match).toBeNull();
	expect(clientResponse(records, { graphId: "agent", run: "r9" }).status).toBe(
		404,
	);
});

test("the show verb answers --client, --kind and client/out/<n> past its own cap", async () => {
	const { records } = runWithCustomEvents(EVENTS);
	const context = {
		folder: "",
		clock,
		authHeader: undefined,
		records,
	};
	const show = (args: string[], flags: Record<string, string | boolean>) =>
		showVerb(context, { verb: "show", args, flags, folder: "" } as VerbRequest);
	const all = await show(["agent/r1"], { client: true });
	expect(all.exit).toBe(0);
	expect(all.kind).toBe("client");
	const kind = await show(["agent/r1"], { client: true, kind: "change" });
	expect(kind.text).toContain("OUT  1 of 3 events in 1 of 2 rows");
	const one = await show(["agent/r1/client/out/1"], {});
	expect(one.kind).toBe("client-event");
	const trace = await show(["agent/r1"], {});
	expect(trace.text).toContain("custom events → gbench show agent/r1 --client");
	expect(trace.text).not.toContain("  custom ");
});
