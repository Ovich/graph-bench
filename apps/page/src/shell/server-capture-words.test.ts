import { expect, test } from "bun:test";
import { serverCaptureWordsOf } from "./server-capture-words";

test("each capture state has the word doctor and bare gbench print, from the one source (SH3-13)", () => {
	expect(serverCaptureWordsOf({ capture: "active" })).toBe("capture active");
	expect(serverCaptureWordsOf({ capture: "loaded" })).toBe(
		"capture on · no graph call since it started",
	);
	expect(
		serverCaptureWordsOf({ capture: "bypass", captureReason: "raw fetch" }),
	).toBe("capture bypass: raw fetch");
	expect(serverCaptureWordsOf({ capture: "off" })).toBe("capture off");
	expect(serverCaptureWordsOf({})).toBeUndefined();
});
