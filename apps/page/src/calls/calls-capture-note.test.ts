import { expect, test } from "bun:test";
import { callsCaptureNoteOf } from "./calls-capture-note";

test("with the hook active or loaded the footer says the capture, never that calls outside LangChain are not seen", () => {
	expect(callsCaptureNoteOf("active")).toContain("capture on");
	expect(callsCaptureNoteOf("loaded")).toBe(
		"capture loaded, no model call yet",
	);
});

test("with the hook off, in bypass or unreported the footer tells the stream's limit", () => {
	for (const capture of ["off", "bypass", undefined] as const)
		expect(callsCaptureNoteOf(capture)).toContain("outside LangChain");
});
