// D2-11: a read the agent runs again and again (`gbench record`, a bare `gbench`) tells the person's Activity what it
// already says once: no row repeats the newest one with its words while nothing was done since.
import { afterEach, beforeEach, expect, test } from "bun:test";
import type { VerbAnswer, VerbName, VerbRequest } from "@graph-bench/contracts";
import { folderWith } from "../calls/capture-fixture-files";
import { answerVerb, noteInActivity } from "./control-api";
import type { InstanceContext } from "./verb-routes";

const noDiscovery = process.env.GBENCH_NO_DISCOVER;
beforeEach(() => {
	process.env.GBENCH_NO_DISCOVER = "1";
});
afterEach(() => {
	if (noDiscovery === undefined) delete process.env.GBENCH_NO_DISCOVER;
	else process.env.GBENCH_NO_DISCOVER = noDiscovery;
});

function instanceOver() {
	const { records, folder } = folderWith();
	const context: InstanceContext = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
	const askWith = (
		verb: VerbName,
		args: string[],
		flags: VerbRequest["flags"],
	) => answerVerb(context, verb, { verb, args, flags, folder });
	const ask = (verb: VerbName, ...args: string[]) => askWith(verb, args, {});
	const rowsOn = () =>
		records.activity
			.tail(100)
			.filter((row) => row.text.startsWith("recording on for"));
	return { records, context, ask, askWith, rowsOn };
}

test("D2-11: the recording's status read 7 times is one Activity row; once something was done, it is a row again", async () => {
	const { records, ask, rowsOn } = instanceOver();
	records.recordings.start();
	for (let reads = 0; reads < 7; reads++) await ask("record");
	expect(rowsOn().filter((row) => row.kind === "verb")).toHaveLength(1);
	// another read between them does not make the same words new
	await ask("brief");
	await ask("record");
	expect(rowsOn().filter((row) => row.kind === "verb")).toHaveLength(1);
	// an act since: the read says something after it
	records.activity.add({ kind: "event", act: true, text: "a lab was sent" });
	await ask("record");
	expect(rowsOn().filter((row) => row.kind === "verb")).toHaveLength(2);
});

test("D3-2: one `record on` is one act in Activity: the bench's on line is said by the verb's, and the same status read after it is no new row", async () => {
	const { ask, askWith, rowsOn } = instanceOver();
	await askWith("record", ["on"], {});
	const [bench, agent, ...more] = rowsOn();
	expect(more).toHaveLength(0);
	// the page folds a row said by a verb into the verb's line that follows it (v2-F2 (b))
	expect(bench).toMatchObject({ kind: "event", act: true, saidByVerb: true });
	expect(agent?.kind).toBe("verb");
	expect(agent?.text).toEndWith(
		" · every run is kept until: gbench record off",
	);
	await ask("record");
	await ask("brief");
	expect(rowsOn()).toHaveLength(2);
});

test("V1-55: one `record off` is one act too, said by the verb's row", async () => {
	const { records, askWith } = instanceOver();
	await askWith("record", ["on"], {});
	await askWith("record", ["off"], {});
	const [bench, agent, ...more] = records.activity
		.tail(100)
		.filter(({ text }) => /^recording:? off/.test(text));
	expect(more).toHaveLength(0);
	expect(bench).toMatchObject({ kind: "event", act: true, saidByVerb: true });
	expect(agent).toMatchObject({ kind: "verb" });
});

test("V1-55: a line that joins its own work says nothing new in Activity; another act between, it does", async () => {
	const { records, context } = instanceOver();
	const answer: VerbAnswer = {
		kind: "try",
		address: "gbench://shop",
		data: {},
		truncated: false,
		next: [],
		text: "exp:7 · v6 · the day first · on 7 cases",
		exit: 3,
	};
	const rowsOf = () =>
		records.activity.tail(100).filter(({ text }) => text === answer.text);
	noteInActivity(context, "try", "gbench try ../work", answer);
	noteInActivity(context, "try", "gbench try ../work", {
		...answer,
		exit: 0,
	});
	expect(rowsOf()).toMatchObject([{ kind: "verb", act: true }]);
	records.activity.add({ kind: "verb", act: true, text: "exp:7 · v7" });
	noteInActivity(context, "try", "gbench try ../work", answer);
	expect(rowsOf()).toHaveLength(2);
});
