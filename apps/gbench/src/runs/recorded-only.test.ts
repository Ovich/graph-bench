// A graph no server serves here any more, with runs recorded of it: listed from the records, no server asked.
import { expect, test } from "bun:test";
import { recordConversations, shopWith } from "../experiment/shop.fixture";
import { showVerb } from "./index";

test("show <graph> with no server attached lists its recorded runs, and one nobody recorded is refused as before", async () => {
	const { context, records, folder } = shopWith({ conversations: 3 });
	recordConversations(records, 1, { graph: "desk" });
	const show = (address: string) =>
		showVerb(context, { verb: "show", args: [address], flags: {}, folder });
	const answer = await show("shop");
	expect(answer.exit).toBe(0);
	expect(answer.text).toStartWith(
		"shop  no server attached\nits recorded runs, newest first:\n",
	);
	expect(answer.text.split("\n")).toHaveLength(5);
	expect(answer.next).toEqual(["gbench show shop/r3"]);
	expect((await show("shpo")).text).toContain("no graph shpo attached");
	// a run by its bare name, as a recording lists it
	expect(await show("r2")).toMatchObject({
		exit: 2,
		text: "r2 is a run of shop",
		next: ["gbench show shop/r2"],
	});
});
