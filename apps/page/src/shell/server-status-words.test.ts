import { expect, test } from "bun:test";
import {
	attachSourceWordsOf,
	captureStatusWordsOf,
} from "./server-status-words";

test("a server says how and when it was attached, in the person's words", () => {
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

test("capture off carries the way to turn it on, the other states do not", () => {
	expect(captureStatusWordsOf({ capture: "off" })).toBe(
		"capture off · ask your agent to turn it on",
	);
	expect(captureStatusWordsOf({ capture: "active" })).toBe("capture on");
	expect(captureStatusWordsOf({})).toBeUndefined();
});

