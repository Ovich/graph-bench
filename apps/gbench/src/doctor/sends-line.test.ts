// field-019#D5: doctor says lab sends from the running instance, else unknown.
import { expect, test } from "bun:test";
import { type DoctorReport, doctorText } from ".";

const reportWith = (instance: DoctorReport["instance"]): DoctorReport => ({
	servers: [],
	auth: "a",
	prices: "p",
	instance,
	langgraphConfig: null,
	captureWriters: [],
	anyServerDown: false,
	next: [],
});

test("lab sends is on, off with its reason, or unknown with no running bench", () => {
	expect(
		doctorText(
			reportWith({
				port: 1,
				running: true,
				sends: { available: true, reason: null },
			}),
		),
	).toContain("lab sends: on");
	expect(
		doctorText(
			reportWith({
				port: 1,
				running: true,
				sends: { available: false, reason: "no key" },
			}),
		),
	).toContain("lab sends: off · no key");
	expect(doctorText(reportWith(null))).toContain(
		"lab sends: unknown (no running bench)",
	);
	expect(doctorText(reportWith({ port: 1, running: false }))).toContain(
		"lab sends: unknown (no running bench)",
	);
});

test("a newer version adds the update hint", () => {
	expect(doctorText({ ...reportWith(null), newerVersion: "9.9.9" })).toContain(
		"graph-bench 9.9.9 is out (this is ",
	);
});
