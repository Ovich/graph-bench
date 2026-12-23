// D2-11: a read the agent runs again and again (`gbench record`, a bare `gbench`) tells the person's Activity what it
// already says once: no row repeats the newest one with its words while nothing was done since.
import { afterEach, beforeEach, expect, test } from "bun:test";
import type { VerbName } from "@graph-bench/contracts";
import { folderWith } from "../calls/capture-fixture-files";
import { answerVerb } from "./control-api";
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
	const ask = (verb: VerbName, ...args: string[]) =>
		answerVerb(context, verb, { verb, args, flags: {}, folder });
	const rowsOn = () =>
		records.activity
			.tail(100)
			.filter((row) => row.text.startsWith("recording on for"));
	return { records, ask, rowsOn };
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
