// What is copied for the agent: one plain sentence, the address `gbench show` takes at its end (D28).
import { expect, test } from "bun:test";
import type { UntriedCase } from "@graph-bench/contracts";
import { copyText } from "../lib/json-viewer";
import { restAskOf } from "./agent-ask";

const place = { version: "v1", address: "gbench://shop/exp:7/v1" };
const untried = (count: number, original?: "judged"): UntriedCase[] =>
	Array.from({ length: count }, (_, at) => ({
		case: `r${at}`,
		...(original ? { original } : {}),
	}));

test("the cases the original is judged on first, then any not tried, then the judging alone; nothing left, nothing to say", () => {
	expect(
		restAskOf(place, [...untried(6, "judged"), ...untried(5)], undefined),
	).toBe(
		"Run v1 on the 6 cases the original is already judged on, and judge them: gbench://shop/exp:7/v1",
	);
	expect(restAskOf(place, untried(1), undefined)).toBe(
		"Run v1 on the 1 case not tried yet, and judge it: gbench://shop/exp:7/v1",
	);
	expect(
		restAskOf(place, [], { judged: 5, of: 7, untried: 0, unjudged: 2 }),
	).toBe("Judge v1's replays on 2 cases: gbench://shop/exp:7/v1");
	expect(restAskOf(place, [], undefined)).toBeUndefined();
});

test("a clipboard the browser refuses is told apart from one that took it", async () => {
	const { clipboard } = navigator;
	const given = (writeText: () => Promise<void>) =>
		Object.defineProperty(navigator, "clipboard", {
			value: { writeText },
			configurable: true,
		});
	given(async () => {});
	expect(await copyText("a")).toBe(true);
	given(async () => {
		throw new Error("refused");
	});
	expect(await copyText("a")).toBe(false);
	Object.defineProperty(navigator, "clipboard", {
		value: clipboard,
		configurable: true,
	});
});
