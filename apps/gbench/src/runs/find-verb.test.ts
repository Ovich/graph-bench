// `find` and the call form's whole answer (trace#1264), on an app run made from captured calls.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import type { VerbRequest } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { callLines, folderWith, NOW } from "../calls/capture-fixture-files";
import { usageText } from "../lib/verb-table";
import { keepAppRun } from "./app-runs";
import { findVerb } from "./find-verb";
import { showVerb } from "./run-show";

const LONG = "x".repeat(9_000);

/** The second call's answer: text by default, or the content blocks given (a tool call, C3-2-8). */
function appRun(
	secondAnswer:
		| string
		| object[] = `He has 20 years of experience in Java. ${LONG}`,
) {
	const setup = folderWith();
	const { records, file } = setup;
	// as the instance of an app project starts it: its intake carries the app hook a verb's own read reuses
	Calls.captured
		.startIntake(records, {
			...setup.intake,
			app: {
				kept: (each) => keepAppRun(records, records.project.folder, each),
			},
		})
		.stop();
	const call = (n: number, user: string, answer: string | object[]) =>
		callLines(
			7,
			n,
			NOW - 900 + n * 10,
			{ node: `n${n}`, root_run_id: "inv-1", graph_id: "application" },
			{
				request: JSON.stringify({
					model: "m",
					system: "You write CVs.",
					messages: [{ role: "user", content: user }],
				}),
				contentType: "application/json",
				body: new TextEncoder().encode(
					JSON.stringify({
						type: "message",
						role: "assistant",
						content:
							typeof answer === "string"
								? [{ type: "text", text: answer }]
								: answer,
						usage: { input_tokens: 10, output_tokens: 5 },
					}),
				),
			},
		);
	writeFileSync(
		file(7),
		`${[
			...call(1, `Brief: 20 years\nof experience ${LONG}`, "a plain summary"),
			...call(2, "Write the summary", secondAnswer),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, { folder: records.project.captureFolder });
	const context = {
		folder: setup.folder,
		clock: () => new Date(NOW),
		authHeader: undefined,
		records,
	};
	const request = (
		verb: "find" | "show",
		args: string[],
		flags: VerbRequest["flags"] = {},
	): VerbRequest => ({ verb, args, flags, folder: setup.folder });
	return { context, request };
}

test("find lists the calls whose answer holds the text before any request hit, with next: show", async () => {
	const { context, request } = appRun();
	const answer = await findVerb(
		context,
		request("find", ["20 YEARS of experience"], { in: "application/r1" }),
	);
	expect(answer.text).toContain("application/r1/0002");
	expect(answer.text).toContain("in answer");
	expect(answer.text).not.toContain("0001");
	expect(answer.next[0]).toContain("show application/r1/0002:response");
	expect(answer.data).toMatchObject({ scope: { run: "application/r1" } });
	const request2 = await findVerb(
		context,
		request("find", ["Brief: 20 years of"], { in: "application/r1" }),
	);
	expect(request2.text).toContain("in request · messages[0].content[0]");
	expect(request2.next[0]).toContain("messages[0].content[0]");
	expect(request2.next[0]).toContain("--full");
	expect(
		(
			await findVerb(
				context,
				request("find", ["nowhere"], { in: "application/r1" }),
			)
		).text,
	).toContain("no call");
});

test("show <call> prints the answer whole and cuts the request; :response and :system", async () => {
	const { context, request } = appRun();
	const call = (
		await showVerb(context, request("show", ["application/r1/0002"]))
	).text;
	expect(call).toContain(`20 years of experience in Java. ${LONG}`);
	expect(call).not.toMatch(/response:[\s\S]*cut:/);
	const response = await showVerb(
		context,
		request("show", ["application/r1/0002:response"]),
	);
	expect(response.text).toContain(LONG);
	expect(response.truncated).toBe(false);
	expect(
		(await showVerb(context, request("show", ["application/r1/0001:system"])))
			.text,
	).toContain("You write CVs.");
});

test("C3-2-8: :response of an answer that is a tool call shows the call, its name and input, exit 0", async () => {
	const { context, request } = appRun([
		{ type: "text", text: "Looking it up." },
		{ type: "tool_use", id: "tu1", name: "search_jobs", input: { q: "java" } },
	]);
	const mixed = await showVerb(
		context,
		request("show", ["application/r1/0002:response"]),
	);
	expect(mixed.exit).toBe(0);
	expect(mixed.text).toContain("Looking it up.");
	expect(mixed.text).toContain('search_jobs {"q":"java"}');
	const onlyTool = appRun([
		{ type: "tool_use", id: "tu1", name: "search_jobs", input: { q: "java" } },
	]);
	const tool = await showVerb(
		onlyTool.context,
		onlyTool.request("show", ["application/r1/0002:response"]),
	);
	expect(tool.exit).toBe(0);
	expect(tool.text).toContain('search_jobs {"q":"java"}');
});

test("gbench --help lists one line per verb", () => {
	expect(
		usageText()
			.split("\n")
			.filter((line) => line.startsWith("  gbench find")),
	).toHaveLength(1);
	expect(usageText()).not.toContain("addresses:");
});
