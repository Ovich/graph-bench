import { expect, test } from "bun:test";
import type { ChannelWrite } from "@graph-bench/contracts";
import { channelLogRows } from "./channel-log-rows";

const write = (address: string, summary = "items added"): ChannelWrite =>
	({
		address,
		run: "r1",
		turn: 1,
		step: 1,
		writer: "think",
		seed: false,
		change: "items added",
		summary,
		shape: { kind: "set" },
		value: null,
	}) as unknown as ChannelWrite;

test("one row per write of the answer, two writes at one address included", () => {
	const answer = [
		write("a/r1/state@1"),
		write("a/r1/state@1"),
		write("a/r2/state@2"),
	];
	const rows = channelLogRows(answer, "");
	expect(rows).toHaveLength(answer.length);
	expect(new Set(rows.map((row) => row.key)).size).toBe(answer.length);
});

test("a filter keeps each matching write once, with its place in the answer", () => {
	const answer = [
		write("a/r1/state@1"),
		write("a/r2/state@2"),
		write("a/r2/state@3"),
	];
	expect(channelLogRows(answer, "r2").map((row) => row.key)).toEqual([1, 2]);
});
