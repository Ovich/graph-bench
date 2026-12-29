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
	keyFile: "/home/.graph-bench/projects/shop/.env",
	langgraphConfig: null,
	captureWriters: [],
	anyServerDown: false,
	next: [],
});

test("lab sends is on or off as a send from this shell would go, whatever the bench runs, and is the last line, with the file", () => {
	const on = doctorText(reportWith({ port: 1, state: "not-running" }, "set"));
	expect(on.split("\n").at(-1)).toBe(
		"lab sends: on (GBENCH_ANTHROPIC_API_KEY is in this shell or in /home/.graph-bench/projects/shop/.env)",
	);
	const off = doctorText(reportWith(null));
	expect(off.split("\n").at(-1)).toBe(
		"lab sends: off · no GBENCH_ANTHROPIC_API_KEY in this shell or in /home/.graph-bench/projects/shop/.env",
	);
});

test("a newer version adds the update hint", () => {
	expect(doctorText({ ...reportWith(null), newerVersion: "9.9.9" })).toContain(
		"graph-bench 9.9.9 is out (this is ",
	);
});
