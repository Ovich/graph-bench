// The Activity and the commands, answered by the page's thread as the records say them, a lab's row to its lab.
import { expect, test } from "bun:test";
import type { AgentCommand } from "@graph-bench/contracts";
import { Records } from "../records";
import { threadServed } from "./thread.fixture";

test("the Activity after a row, the commands typed and what one was answered, with nothing asked of the machinery", async () => {
	const { at, records, asked } = await threadServed();
	const read = async <T>(path: string) =>
		(await fetch(`${at}${path}`)).json() as Promise<T>;
	const seq = records.activity.add({ kind: "event", act: false, text: "one" });
	records.activity.add({ kind: "event", act: false, text: "two" });
	expect(await read<unknown>("/api/activity")).toMatchObject([
		{ text: "one" },
		{ text: "two" },
	]);
	expect(await read<unknown>(`/api/activity?since=${seq}`)).toMatchObject([
		{ text: "two" },
	]);
	Records.keepCommand(records.project.recordsFolder, {
		command: "gbench lab lab:tone",
		output: "opened it",
		exit: 0,
		address: "gbench://shop/lab:tone",
		isAct: true,
	});
	const [typed] = await read<AgentCommand[]>("/api/commands");
	expect(typed).toMatchObject({
		command: "gbench lab lab:tone",
		act: true,
		lab: "tone",
		tokens: 3,
	});
	expect(await read<unknown>(`/api/commands/${typed?.id}`)).toEqual({
		output: "opened it",
	});
	const gone = await fetch(`${at}/api/commands/none`);
	expect([gone.status, await gone.text()]).toEqual([
		404,
		"its answer is kept no more",
	]);
	const posted = await fetch(`${at}/api/commands`, { method: "POST" });
	expect([posted.status, posted.headers.get("allow")]).toEqual([
		405,
		"GET, HEAD",
	]);
	expect(asked).toEqual([]);
});
