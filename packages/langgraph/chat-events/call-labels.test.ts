// from-runs labels: a model call's own run name and tags, LangChain's defaults left out.
import { expect, test } from "bun:test";
import { ChatEvents, callLabelsOf } from "./index";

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

test("FIX10 NEW-13: a class-named run (CachedChatAnthropic) is no label; its metadata.label and tags are, seq:* left out, in order", () => {
	expect(
		callLabelsOf("CachedChatAnthropic", ["seq:step:1", "offer.settle"], {
			label: "offer.settle",
			langgraph_node: "settle",
		}),
	).toEqual(["offer.settle"]);
	expect(callLabelsOf("ChatOpenAI", [], { label: "draft" })).toEqual(["draft"]);
	expect(
		callLabelsOf("offer.settle", ["seq:step:2", "extra"], { label: "x" }),
	).toEqual(["offer.settle", "x", "extra"]);
	expect(callLabelsOf("RunnableSequence", undefined, undefined)).toEqual([]);
});

test("FIX10 NEW-13: the stream's on_chat_model_start gives a class-named run's labels from its metadata and tags", () => {
	const started = ChatEvents.of({
		event: "events",
		data: {
			event: "on_chat_model_start",
			run_id: "run-1",
			name: "CachedChatAnthropic",
			tags: ["seq:step:1", "offer.settle"],
			metadata: { label: "offer.settle", langgraph_node: "settle" },
			data: { input: { messages: [[]] } },
		},
	});
	expect(started).toMatchObject({ labels: ["offer.settle"] });
});

test("C3-7: a RunnableMap's own child tag (map:key:raw, withStructuredOutput's includeRaw) is no label: the call keeps its node", () => {
	expect(
		callLabelsOf("RunnableSequence", ["map:key:raw", "seq:step:1"]),
	).toEqual([]);
	expect(callLabelsOf("draft.reply", ["map:key:raw"])).toEqual(["draft.reply"]);
});
