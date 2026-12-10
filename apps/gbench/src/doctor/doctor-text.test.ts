import { expect, test } from "bun:test";
import type { CaptureState } from "../capture";
import { type DoctorReport, doctorText } from ".";
import { CALLS_CAPTURED_LINE, CALLS_NOT_SEEN_LINE } from "./consts";

const reportWith = (capture: CaptureState | undefined): DoctorReport => ({
	servers: [
		{
			finding: {
				kind: "unreachable",
				asked: "http://localhost:2024",
				tried: [],
				why: "refused",
			} as never,
			alsoServes: [],
			gone: [],
			...(capture ? { capture } : {}),
		},
	],
	auth: "auth: none",
	prices: "prices: table",
	instance: null,
	langgraphConfig: null,
	captureWriters: [],
	anyServerDown: false,
	next: [],
});

test("in the pre-call state (hook loaded, no call yet) doctor prints the capture line and never the outside-LangChain line", () => {
	const text = doctorText(reportWith({ kind: "loaded" }));
	expect(text).toContain("capture loaded, no model call yet");
	expect(text).not.toContain("outside LangChain");
	expect(text).not.toContain(CALLS_NOT_SEEN_LINE);
	expect(text).not.toContain(CALLS_CAPTURED_LINE);
});

test("an active hook says its calls are captured, and no hook tells the stream's limit", () => {
	expect(doctorText(reportWith({ kind: "active" }))).toContain(
		CALLS_CAPTURED_LINE,
	);
	expect(doctorText(reportWith({ kind: "off" }))).toContain(
		CALLS_NOT_SEEN_LINE,
	);
});
