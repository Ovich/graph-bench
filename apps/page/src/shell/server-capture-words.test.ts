import { expect, test } from "bun:test";
import { serverCaptureWordsOf } from "./server-capture-words";

test("each capture state has the word doctor prints", () => {
	expect(serverCaptureWordsOf({ capture: "active" })).toBe("capture on");
	expect(serverCaptureWordsOf({ capture: "loaded" })).toBe(
		"capture loaded, no model call yet",
	);
	expect(
		serverCaptureWordsOf({ capture: "bypass", captureReason: "raw fetch" }),
	).toBe("capture bypass: raw fetch");
	expect(serverCaptureWordsOf({ capture: "off" })).toBe("capture off");
	expect(serverCaptureWordsOf({})).toBeUndefined();
});
