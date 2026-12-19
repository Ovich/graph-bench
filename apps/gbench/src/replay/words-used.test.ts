// Whether what a later step was given holds words the replayed step wrote, and not words it had anyway.
import { expect, test } from "bun:test";
import { isUsed } from "./words-used";

const reply = "Your parcel leaves tomorrow and arrives on Monday morning";

test("several words in a row of what was written, wherever they are read", () => {
	const read = [{ role: "user", content: `Polish this: ${reply}.` }];
	expect(isUsed({ wrote: [{ reply }], given: [], read })).toBe(true);
	expect(
		isUsed({
			wrote: [{ reply }],
			given: [],
			read: "on Monday morning your parcel is there",
		}),
	).toBe(false);
});

test("words the step was given itself prove nothing", () => {
	expect(
		isUsed({ wrote: [{ reply }], given: [{ draft: reply }], read: { reply } }),
	).toBe(false);
});
