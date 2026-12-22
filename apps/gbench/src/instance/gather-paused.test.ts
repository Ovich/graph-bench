// T119: a gather stopped by a file in use (EBUSY at a step after the move) is paused, never a broken bench: exit 3,
// the same line again once the file is free, its journal going on from where it stopped (T92).
import { expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import { GatherPaused } from "../records";
import { gatherOrPaused } from "../records/gather-checkouts";
import { verbFailureAnswer } from "./verb-failure-answer";

const inUse = (code: string) =>
	Object.assign(new Error(`${code}: resource busy or locked`), {
		code,
		path: "C:\\home\\projects\\ab\\capture\\hook.json",
	});

test("a file in use pauses the gather, said as such with the same line, exit 3; anything else is not hidden", () => {
	expect(() =>
		gatherOrPaused(() => {
			throw inUse("EBUSY");
		}),
	).toThrow(GatherPaused);
	const answer = verbFailureAnswer(
		new GatherPaused("C:\\home\\projects\\ab\\capture\\hook.json"),
		"gbench://app",
		["record"],
	);
	expect(answer.exit).toBe(EXIT.stillRunning);
	expect(answer.text).toBe(
		"records gather paused (C:\\home\\projects\\ab\\capture\\hook.json is in use by another program); run the same line again once it's free",
	);
	expect(answer.next).toEqual(["gbench record"]);
	expect(() =>
		gatherOrPaused(() => {
			throw inUse("ENOSPC");
		}),
	).toThrow("ENOSPC");
	expect(gatherOrPaused(() => 7)).toBe(7);
});
