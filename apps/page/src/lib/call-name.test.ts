// A call as the person names it (GP1, NEW-21): its label, else its node and number; never a model's class name.
import { expect, test } from "bun:test";
import { budgetOf } from "./amount-words";
import { callLabelOf, callNameOf } from "./call-name";

test("a call's label, else its node and number; a class name is no label", () => {
	expect(callNameOf({ label: "offer.settle", node: "settle" }, 0)).toBe(
		"offer.settle",
	);
	expect(callNameOf({ label: "CachedChatAnthropic", node: "settle" }, 2)).toBe(
		"settle · call #3",
	);
	expect(callNameOf({ node: "settle" }, 0)).toBe("settle · call #1");
	expect(callLabelOf({ label: "ChatOpenAI" })).toBeUndefined();
	expect(callLabelOf({ label: "draft" })).toBe("draft");
});

test("GP1 GUI-12: a budget or a cap always with two decimals", () => {
	expect([0.5, 0.05, 20, 1.234].map(budgetOf)).toEqual([
		"$0.50",
		"$0.05",
		"$20.00",
		"$1.23",
	]);
});
