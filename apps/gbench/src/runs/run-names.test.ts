// D14: run names; D15: next lines quote @ values.
import { expect, test } from "bun:test";
import { gbenchLine } from "../lib/command-lines";
import { aboutAddress } from "../lib/verb-answers";
import { fileHint } from "./next-lines";
import { labelRefusal, nextRunName, validLabelLike } from "./run-names";
import { cappedText } from "./run-show";
import { sameRunRelabelled } from "./run-verbs";

test("a label that reads as a number, r<n>, a graph_id, @… or a taken name is refused; r<n> counts per graph", () => {
	const graphs = ["review_js", "agent_js"];
	for (const label of ["42", "r7", "review_js", "@last", "first"])
		expect(labelRefusal(label, graphs, ["first"])).toBeDefined();
	expect(labelRefusal("first-try", graphs, ["first"])).toBeUndefined();
	expect(nextRunName([])).toBe("r1");
	expect(nextRunName(["r1", "first", "r3"])).toBe("r4");
});

test("a next line single-quotes values starting with @", () => {
	expect(gbenchLine("run", "review_js", "--input", "@example")).toBe(
		"gbench run review_js --input '@example'",
	);
	expect(gbenchLine("show", "@interrupted")).toBe("gbench show '@interrupted'");
});

test("malformed inline JSON's file form is a hint line, never a gbench next: with a file that may not exist (v1-F3)", () => {
	const hint = fileHint("run review_js", "--input-file");
	expect(hint.startsWith("gbench")).toBe(false);
	expect(hint).toBe(
		"give JSON from a file: gbench run review_js --input-file <path>",
	);
});

test("an answer about a run carries the run's canonical address, and prints it (v1-F5, D14)", () => {
	const context = {
		records: { project: { name: "shop" } },
	} as unknown as Parameters<typeof aboutAddress>[0];
	const answer = aboutAddress(
		context,
		{
			kind: "run",
			address: "gbench://shop",
			data: {},
			truncated: false,
			next: [],
			text: "review_js/r1  success",
			exit: 0,
		},
		"review_js/r1",
	);
	expect(answer.address).toBe("gbench://shop/review_js/r1");
	expect(answer.text.endsWith("address: gbench://shop/review_js/r1")).toBe(
		true,
	);
});

test("--max cuts at a line boundary and says what was left (v1-F6)", () => {
	const capped = cappedText(
		["first line", "second line", "third line"].join("\n"),
		4,
	);
	expect(capped.truncated).toBe(true);
	expect(capped.text.split("\n")).toEqual([
		"first line",
		"… 2 more lines: narrow with --read <path> or a higher --max",
	]);
});

test("a refused label's next: is the same command with only its label changed (v1-F13); a graph_id label is refused (v1-F12)", () => {
	expect(
		labelRefusal("review_py", ["review_js", "review_py"], []),
	).toBeDefined();
	const request = {
		verb: "run" as const,
		args: ["review_js"],
		flags: { input: "@last", label: "7", background: true },
		folder: "/project",
	};
	expect(sameRunRelabelled(request, "review_js", "7-2")).toBe(
		"gbench run review_js --input '@last' --background --label 7-2",
	);
});

test("a refused label's suggestion is itself a valid label (v3-F3)", () => {
	const graphs = ["review_js"];
	for (const [refused, taken] of [
		["@x", []],
		["@x", ["x"]],
		["r7", []],
		["42", []],
		["review_js", []],
		["first", ["first", "first-2"]],
	] as const) {
		const suggested = validLabelLike(refused, graphs, [...taken]);
		expect(labelRefusal(suggested, graphs, [...taken])).toBeUndefined();
	}
});
