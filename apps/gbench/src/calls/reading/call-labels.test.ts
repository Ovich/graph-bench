import { expect, test } from "bun:test";
import { labelsOfCall } from "./call-labels";

test("V3-5: LangChain's own runnable names (`<runnable_lambda>`) are not a call's label; the person's are kept", () => {
	expect(
		labelsOfCall({ labels: ["<runnable_lambda>", "profile.draft", 3] }),
	).toEqual(["profile.draft"]);
	expect(labelsOfCall({ labels: ["<runnable_lambda>"] })).toEqual([]);
});
