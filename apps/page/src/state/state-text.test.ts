import { expect, test } from "bun:test";
import type { ChannelWrite } from "@graph-bench/contracts";
import { eachWriteOnce } from "./state-text";

const write = (run: string, turn: number, step: number): ChannelWrite =>
	({ address: `g/${run}/state@${step}`, run, turn, step }) as ChannelWrite;

test("a channel's log lists each write once, in thread then step order, the run by its name", () => {
	const shown = eachWriteOnce([
		write("r4", 2, 2),
		write("r3", 1, 0),
		write("r4", 2, 2),
		write("r3", 1, 0),
		write("r4", 2, 1),
	]);
	expect(shown.map((each) => `${each.run}@${each.step}`)).toEqual([
		"r3@0",
		"r4@1",
		"r4@2",
	]);
});
