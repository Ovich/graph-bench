import { expect, test } from "bun:test";
import {
	attachSourceWordsOf,
	captureStatusWordsOf,
} from "./server-status-words";

test("a server says how and when it was attached, in the human's words", () => {
	const at = new Date(2026, 11, 10, 9, 58).toISOString();
	expect(attachSourceWordsOf({ attachedAt: at, attachedBy: "probe" })).toBe(
		"attached 09:58 by the start probe",
	);
	expect(attachSourceWordsOf({ attachedAt: at, attachedBy: "argument" })).toBe(
		"attached 09:58 by the URL the bench was started with",
	);
	expect(attachSourceWordsOf({ attachedAt: at, attachedBy: "attach" })).toBe(
		"attached 09:58 by your agent",
	);
});

test("a server attached before 0.1.9 says so", () => {
	expect(attachSourceWordsOf({})).toBe("attached before 0.1.9");
});

test("capture states read in doctor's words", () => {
	expect(captureStatusWordsOf({ capture: "off" })).toBe("capture off");
	expect(captureStatusWordsOf({ capture: "active" })).toBe("capture active");
	expect(captureStatusWordsOf({})).toBeUndefined();
});

test("each capture state has the word doctor and bare gbench print, from the one source (SH3-13)", () => {
	expect(captureStatusWordsOf({ capture: "active" })).toBe("capture active");
	expect(captureStatusWordsOf({ capture: "loaded" })).toBe(
		"capture on · no graph call since it started",
	);
	expect(
		captureStatusWordsOf({ capture: "bypass", captureReason: "raw fetch" }),
	).toBe("capture bypass: raw fetch");
	expect(captureStatusWordsOf({ capture: "off" })).toBe("capture off");
	// V3-2c: set but never loaded, and can't be told, never "capture on"
	expect(captureStatusWordsOf({ capture: "not-loaded" })).toBe(
		"capture set, but this server never loaded the hook: restart it with the hook's variables set",
	);
	expect(
		captureStatusWordsOf({
			capture: "cant-tell",
			captureReason: "a hook from an older build: restart the server",
		}),
	).toBe("capture can't tell: a hook from an older build: restart the server");
	expect(captureStatusWordsOf({})).toBeUndefined();
});
