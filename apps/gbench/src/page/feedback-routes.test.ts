// The notes left about the bench itself, answered by the page's thread: the list, the poll's count, and the live feed,
// which tells an open page of a note left meanwhile.
import { expect, test } from "bun:test";
import type { FeedbackNotes } from "@graph-bench/contracts";
import { addNote, closeNote } from "../feedback/notes-log";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { recordedStateOf } from "./recorded-state";
import { threadServed } from "./thread.fixture";

useScratchBenchHome();
const left = (text: string) =>
	addNote({
		at: new Date().toISOString(),
		kind: "idea",
		version: "0.4.25",
		os: "Linux",
		text,
		left: {},
	});

test("the notes newest first and the open ones' count, an open page told of each change, nothing asked of the machinery", async () => {
	const { at, records, asked } = await threadServed();
	const notes = async () =>
		((await (await fetch(`${at}/api/feedback`)).json()) as FeedbackNotes).notes;
	expect(await notes()).toEqual([]);
	expect(recordedStateOf(records).feedback).toBeUndefined();

	const leaving = new AbortController();
	const feed = await fetch(`${at}/api/live`, { signal: leaving.signal });
	const reader = (feed.body as ReadableStream<Uint8Array>).getReader();
	const told = () =>
		Promise.race([
			reader.read().then(() => "told"),
			Bun.sleep(5_000).then(() => "not told"),
		]);
	// what it says as it opens
	expect(await told()).toBe("told");
	left("one");
	expect(await told()).toBe("told");
	left("two");
	expect(await told()).toBe("told");
	closeNote(1, "done");
	expect(await told()).toBe("told");
	leaving.abort();

	expect(await notes()).toMatchObject([
		{ n: 2, text: "two" },
		{ n: 1, closed: { why: "done" } },
	]);
	expect(recordedStateOf(records).feedback).toEqual({ open: 1 });
	expect(asked).toEqual([]);
}, 30_000);
