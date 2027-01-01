// The labs answered by the page's thread as the machinery answers them, what is being sent and held read from the records
// (page-apart#D4): whether Run may go changes with both, and the app's key is in no answer (#D8).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LabPage } from "@graph-bench/contracts";
import { setDailyBudget } from "../cost/daily-budget";
import { labVerb } from "../lab";
import { LabReading } from "../lab/reading";
import { RunReading } from "../runs/reading";
import { threadServed } from "./thread.fixture";

const KEY = "sk-fake-app-key-0123456789";

test("the labs, one of them and its copy, as the machinery answers; Run stopped by what is sent and held now, the key in no answer", async () => {
	const { at, folder, records, asked } = await threadServed();
	writeFileSync(join(folder, "langgraph.json"), '{"graphs":{},"env":".env"}');
	writeFileSync(join(folder, ".env"), `ANTHROPIC_API_KEY=${KEY}\n`);
	const opened = await labVerb(
		{ folder, clock: () => new Date(), authHeader: undefined, records },
		{
			verb: "lab",
			args: [],
			flags: { "from-request": "r.json", as: "tone" },
			folder,
			inputText: JSON.stringify({
				model: "claude-haiku-5-5",
				max_tokens: 64,
				messages: [{ role: "user", content: "How many?" }],
			}),
		},
	);
	expect(opened.exit).toBe(0);
	const read = async (path: string) => {
		const text = await (await fetch(`${at}${path}`)).text();
		expect(text).not.toContain(KEY);
		return text;
	};
	const stopNow = async () =>
		(JSON.parse(await read("/api/labs/tone")) as LabPage).columns[0]?.stop;

	expect(await read("/api/labs")).toBe(
		JSON.stringify(LabReading.list({ records })),
	);
	expect(await read("/api/labs/tone")).toBe(
		JSON.stringify(LabReading.page({ records }, "tone", RunReading.withReplay)),
	);
	const copy = "/api/labs/tone/copy?of=recorded&block=messages[0].content[0]";
	expect(await read(copy)).toBe(
		JSON.stringify(
			LabReading.columnCopy(
				{ records },
				"tone",
				"recorded",
				"messages[0].content[0]",
			),
		),
	);

	// its first samples are free: three may go, and no more than two once one is on its way
	expect(await stopNow()).toBeUndefined();
	records.now.keepLab("tone", { inFlight: { tone: 1 } });
	expect(await stopNow()).toBe(
		"No daily budget yet. Tell your agent one to run more.",
	);
	setDailyBudget(records, 5, "yes", new Date().toISOString());
	expect(await stopNow()).toBeUndefined();
	records.now.keepHeld({ dollars: 5 });
	expect(await stopNow()).toContain("3 runs could pass today's budget");

	const statusOf = async (path: string) =>
		(await fetch(`${at}/api/labs/${path}`)).status;
	expect(await statusOf("none")).toBe(404);
	expect(await statusOf("tone/copy?of=neither&block=x")).toBe(400);
	expect(await statusOf("tone/copy?of=recorded&block=nowhere")).toBe(404);
	expect(asked).toEqual([]);
});
