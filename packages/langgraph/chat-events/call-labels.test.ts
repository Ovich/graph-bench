// from-runs labels: a model call's own run name and tags, LangChain's defaults left out.
import { expect, test } from "bun:test";
import { callLabelsOf } from "./index";

test("a call's labels: the run name the code gave and its tags; LangChain's own names and tags left out", () => {
	expect(
		callLabelsOf("section-review.rewrite", [
			"seq:step:1",
			"langsmith:hidden",
			"draft",
		]),
	).toEqual(["section-review.rewrite", "draft"]);
	expect(callLabelsOf("ChatAnthropic", ["graph:step:3"])).toEqual([]);
	expect(callLabelsOf(undefined, undefined)).toEqual([]);
	expect(callLabelsOf("x", ["x"])).toEqual(["x"]);
});
