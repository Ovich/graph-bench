import { expect, test } from "bun:test";
import { VERB_NAMES } from "./index";

// The instance serves only verbs in VERB_NAMES: a verb missing there answers 404 ("no verb …").
test("every verb the CLI sends is served by the instance, confirm included", () => {
	for (const verb of ["compare", "confirm", "decide", "experiment"] as const) {
		expect(VERB_NAMES).toContain(verb);
	}
	expect(new Set(VERB_NAMES).size).toBe(VERB_NAMES.length);
});
