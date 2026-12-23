// Budget parity (final walk, SQ13 P7): the budget's spend and cap, said alike by bare gbench, gbench budget and the page's
// corner.
import { afterEach, expect, test } from "bun:test";
import {
	budgetLineWordsOf,
	type ProjectSpending,
	spendKeptWordsOf,
} from "@graph-bench/contracts";
import { budgetVerb } from "../cost/budget-verb";
import { countUnkept, setCap } from "../cost/spending-cap";
import { Discovery } from "../discovery";
import { purgeVerb } from "./purge-verb";
import { stateOf } from "./read-api";
import {
	both,
	contextAt,
	folderWith,
	parity,
	stopAll,
} from "./status-parity.fixture";

afterEach(stopAll);

test("final-walk parity: the budget's spend, kept after purges or counted from $0 since purge --all, said alike by bare gbench and the page (/api/state)", async () => {
	const context = contextAt(folderWith());
	setCap(context.records, 5, "five dollars", "2026-12-22T20:00:00.000Z");
	const pageState = () =>
		stateOf({
			records: context.records,
			discovery: Discovery.open(context.records, context),
			instance: { port: 0, startedAt: "", version: "" },
		});
	const said = async () => {
		const { lines } = await both(context);
		const { spending } = pageState();
		const words = spendKeptWordsOf(spending as ProjectSpending);
		parity(lines, "the budget's spend", words);
		return words;
	};
	expect(await said()).toBe("kept after purges");
	await purgeVerb(context, {
		verb: "purge",
		args: [],
		flags: { all: true, ok: "delete it all" },
		folder: context.folder,
	});
	expect(pageState().spending?.countedFrom).toEqual(expect.any(String));
	expect(await said()).toBe("counted from $0 since purge --all");
});

test("SQ13 P7 parity (sequential-testing#D16): the budget, no cap, under, near and over it, said by gbench budget in the words the page's corner draws from /api/state", async () => {
	const context = contextAt(folderWith());
	const pageWords = () => {
		const { spending } = stateOf({
			records: context.records,
			discovery: Discovery.open(context.records, context),
			instance: { port: 0, startedAt: "", version: "" },
		});
		// as the page's BudgetLine reads it: no cap set, nothing paid was sent
		return budgetLineWordsOf({
			spent: spending?.spent.total ?? 0,
			cap: spending?.cap.dollars,
		}).words;
	};
	const cliSays = async () =>
		(
			await budgetVerb(context, {
				verb: "budget",
				args: [],
				flags: {},
				folder: context.folder,
			})
		).text;
	const said = async () => {
		const words = pageWords();
		expect(await cliSays()).toStartWith(words);
		return words;
	};
	expect(await said()).toBe("no cap set");
	// a $0 cap: nothing paid is sent, never near it
	setCap(context.records, 0, "nothing paid", "2026-12-22T19:00:00.000Z");
	expect(await said()).toBe("$0.00 of $0.00 · nothing paid is sent");
	setCap(context.records, 5, "five dollars", "2026-12-22T20:00:00.000Z");
	countUnkept(context.records, "experiments", 0.38);
	expect(await said()).toBe("$0.38 of $5.00");
	countUnkept(context.records, "experiments", 3.72);
	expect(await said()).toBe("$4.10 of $5.00 · near the cap");
	countUnkept(context.records, "experiments", 1.1);
	expect(await said()).toBe("$5.20 of $5.00 · over the cap");
});
