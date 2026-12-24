// What is copied for the agent: whether the browser took it (D28).
import { expect, test } from "bun:test";
import { copyText } from "../lib/json-viewer";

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
