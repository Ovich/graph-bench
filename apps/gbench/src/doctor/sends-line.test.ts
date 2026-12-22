// key-per-send#1251: doctor says lab sends from its own shell's environment, as its last line.
import { expect, test } from "bun:test";
import { type DoctorReport, doctorText } from ".";

const reportWith = (
	instance: DoctorReport["instance"],
	labSends: DoctorReport["labSends"] = "not set",
): DoctorReport => ({
	servers: [],
	auth: "a",
	prices: "p",
	instance,
	labSends,
	langgraphConfig: null,
	captureWriters: [],
	anyServerDown: false,
	next: [],
});

test("lab sends is on or off from this shell, whatever the bench runs, and is the last line", () => {
	const on = doctorText(reportWith({ port: 1, state: "not-running" }, "set"));
	expect(on.split("\n").at(-1)).toBe(
		"lab sends: on (this shell has GBENCH_ANTHROPIC_API_KEY)",
	);
	const off = doctorText(reportWith(null));
	expect(off.split("\n").at(-1)).toBe(
		"lab sends: off · no GBENCH_ANTHROPIC_API_KEY in this shell",
	);
});

test("a newer version adds the update hint", () => {
	expect(doctorText({ ...reportWith(null), newerVersion: "9.9.9" })).toContain(
		"graph-bench 9.9.9 is out (this is ",
	);
});
