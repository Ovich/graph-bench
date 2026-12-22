import { expect, test } from "bun:test";
import { startsSeenAfter } from "./use-restart-seen";

test("T26: a restart is seen when the bench's start time changes under the page, never at its first answer", () => {
	let seen = startsSeenAfter({}, undefined);
	expect(seen.again).toBeUndefined();
	seen = startsSeenAfter(seen, "2026-12-22T00:30:00Z");
	seen = startsSeenAfter(seen, "2026-12-22T00:30:00Z");
	expect(seen.again).toBeUndefined();
	seen = startsSeenAfter(seen, undefined);
	expect(seen.again).toBeUndefined();
	seen = startsSeenAfter(seen, "2026-12-22T00:41:00Z");
	expect(seen.again).toBe("2026-12-22T00:41:00Z");
});
