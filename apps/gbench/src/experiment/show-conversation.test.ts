// sequential-testing §4.1 item 6 (SQ15 parity): `show <version>/<case>` says the case's conversation as the page's
// ConversationHead heads it: its label, its turns and when it was recorded, in the one words of contracts.
import { expect, test } from "bun:test";
import { conversationHeadWordsOf } from "@graph-bench/contracts";
import { shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

test("SQ15: show <version>/<case> heads its conversation as the page does: label, turns, recorded", async () => {
	const shop = shopWith({
		conversations: 36,
		threadOf: (n) => `thread-${Math.ceil(n / 3)}`,
	});
	await shop.judged(shop.start());
	await shop.tryIt(shop.worktree("a", "Monday it comes, thank you"), {
		until: "replays",
	});
	const [name = ""] = shop.cases();
	const answer = showExperiment(shop.context, {
		verb: "show",
		args: [`v1/${name}`],
		flags: {},
		folder: shop.folder,
	});
	const { conversation } = answer.data as {
		conversation: {
			key: string;
			label: string;
			turns: number;
			recordedAt: string;
		};
	};
	expect(conversation.key).toMatch(/^thread-\d+$/);
	expect(typeof conversation.label).toBe("string");
	expect(conversation.turns).toBe(3);
	expect(Number.isNaN(Date.parse(conversation.recordedAt))).toBe(false);
	expect(answer.text.split("\n")).toContain(
		`  conversation: ${conversation.label}${conversationHeadWordsOf(conversation)}`,
	);
	expect(conversationHeadWordsOf(conversation)).toMatch(
		/^ · 3 turns · recorded \d{1,2} [A-Z][a-z]{2}$/,
	);
});
