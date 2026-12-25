// A command line embedded in a printed line (a capture line's restart, doctor's start line) runs as printed too: in the
// form gbench was invoked with, as the `next:` lines are; a word `gbench` in prose stays.
import { expect, test } from "bun:test";
import { invokedText } from "./cli-output";

const NPX = "npx -y graph-bench@0.3.0";

test("an embedded restart line, after `: ` and its `cd`, takes the invoked form", () => {
	expect(
		invokedText(
			"  capture on · hook of an older gbench: restart the server: cd 'my app'; gbench record -- npx @langchain/langgraph-cli dev",
			NPX,
		),
	).toBe(
		`  capture on · hook of an older gbench: restart the server: cd 'my app'; ${NPX} record -- npx @langchain/langgraph-cli dev`,
	);
	expect(
		invokedText(
			"server http://127.0.0.1:2024: hook 0.2.2, no store capture: start it with gbench record npx @langchain/langgraph-cli dev",
			NPX,
		),
	).toBe(
		`server http://127.0.0.1:2024: hook 0.2.2, no store capture: start it with ${NPX} record npx @langchain/langgraph-cli dev`,
	);
	expect(
		invokedText(
			"store capture: off (no server here loads the hook: gbench capture on, or gbench record <your app's command>)",
			NPX,
		),
	).toBe(
		`store capture: off (no server here loads the hook: ${NPX} capture on, or ${NPX} record <your app's command>)`,
	);
	expect(
		invokedText(
			"restart your server at http://x:1 in its project, then: gbench",
			NPX,
		),
	).toBe(`restart your server at http://x:1 in its project, then: ${NPX}`);
});

test("a line led by gbench as before; prose and the header's name stay", () => {
	expect(invokedText("next: gbench show agent", NPX)).toBe(
		`next: ${NPX} show agent`,
	);
	// `--version`'s answer names the bench, and `gbench 2024` types a server's port
	expect(invokedText("gbench 2024", NPX)).toBe(`${NPX} 2024`);
	for (const prose of [
		"gbench 0.3.0",
		"  capture on · hook of an older gbench",
		"graph-bench 0.3.0 · store capture: on",
		"records from a newer gbench (0.4.0)",
		"gbench-dev show agent",
	])
		expect(invokedText(prose, NPX)).toBe(prose);
	expect(invokedText("cd 'a'; gbench record -- x", "gbench")).toBe(
		"cd 'a'; gbench record -- x",
	);
});

test("V3-18: the page's status says its restart lines in the form the bench was invoked with, as bare gbench and doctor do", async () => {
	const { invokedStatusOf } = await import("../instance/cli-status");
	const restart =
		"capture on · hook of an older gbench: restart the server: gbench record -- npx @langchain/langgraph-cli dev";
	const status = invokedStatusOf(
		{
			recording: "case tags: failed · gbench record",
			storeCapture: "store capture: on",
			servers: {
				"http://127.0.0.1:2024": { state: "up", capture: restart },
			},
		},
		NPX,
	);
	expect(status.servers["http://127.0.0.1:2024"]?.capture).toBe(
		invokedText(restart, NPX),
	);
	expect(status.servers["http://127.0.0.1:2024"]?.capture).toEndWith(
		`${NPX} record -- npx @langchain/langgraph-cli dev`,
	);
	expect(status.recording).toBe(`case tags: failed · ${NPX} record`);
	expect(status.servers["http://127.0.0.1:2024"]?.state).toBe("up");
});
