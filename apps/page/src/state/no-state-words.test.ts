// L-9: State says of an app run with no checkpoint what Graph says of it.
import { expect, test } from "bun:test";
import { APP_RUN_NOTE } from "../runs/app-run";
import { noStateWordsOf } from "./state-tool";

test("L-9: an app run with no checkpoint says the app-run wording; another run says no checkpoint was recorded", () => {
	expect(noStateWordsOf({ startedBy: "app" })).toBe(APP_RUN_NOTE);
	expect(noStateWordsOf({ startedBy: "seeded" })).toBe(APP_RUN_NOTE);
	expect(noStateWordsOf({ startedBy: "graph-bench" })).toBe(
		"No checkpoint was recorded for this run.",
	);
});
