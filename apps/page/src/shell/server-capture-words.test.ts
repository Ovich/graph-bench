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
	// V3-2c: set but never loaded, and can't be told, never "capture on"
	expect(serverCaptureWordsOf({ capture: "not-loaded" })).toBe(
		"capture set, but this server never loaded the hook: restart it with the hook's variables set",
	);
	expect(
		serverCaptureWordsOf({
			capture: "cant-tell",
			captureReason: "a hook from an older build: restart the server",
		}),
	).toBe("capture can't tell: a hook from an older build: restart the server");
	expect(serverCaptureWordsOf({})).toBeUndefined();
});
