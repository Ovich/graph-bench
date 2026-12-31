// What changed in what the calls were sent, once for a version: what is gone from every request first, the change's own
// lines apart from a case's and from an earlier answer's.
import { expect, test } from "bun:test";
import { versionSentOf } from "./sent-by-version";
import type { SentPair } from "./sent-changes";

const call = (node: string, content: string, answer = "fine") => ({
	node,
	step: node,
	request: [{ role: "user", content }],
	response: { content: answer },
});
const pair = (against: object[], sample: object[]) =>
	({
		version: "v1",
		reference: "original",
		sample: { calls: sample },
		against: { calls: against },
	}) as unknown as SentPair;

test("a date lost from every request comes first, out of the middle of a line too; one reworded or moved is not lost", () => {
	const { gone, steps } = versionSentOf(
		["Ana", "Luc"].map((who) =>
			pair(
				[
					call(
						"write",
						`The year is 2026. Write kindly to the customer.\nAlways sign with the name of the shop.\nfor ${who}`,
					),
					call("check", "Check the tone of the reply"),
				],
				[
					call("write", `Write very kindly to the customer.\nfor ${who}`),
					call(
						"check",
						"Check the tone of the reply\nAlways sign with the name of the shop.",
					),
				],
			),
		),
	);
	expect(gone).toEqual(["The year is 2026."]);
	expect(steps.map(({ name, cases }) => [name, cases])).toEqual([
		["write", 2],
		["check", 2],
	]);
});

test("lines of one case's own and an earlier answer's words are counted, never shown as the version's change, nor as gone", () => {
	const side = (rule: string, who: string, answer: string) => [
		call("draft", `${rule}\nfor ${who}`, answer),
		call("write", `Use this draft:\n${answer}`),
	];
	const { gone, steps } = versionSentOf([
		pair(
			side("Be brief, always", "Ana", "Old words written for Ana"),
			side("Be kind at all times", "Ana", "New words written for Ana"),
		),
		pair(
			side("Be brief, always", "Luc", "Old words written for Luc"),
			side("Be kind at all times", "Luc", "New words written for Luc"),
		),
	]);
	expect(gone).toEqual(["Be brief, always"]);
	expect(steps[0]?.always.map(({ mark }) => mark).toSorted()).toEqual([
		"+",
		"-",
	]);
	expect(steps[1]).toMatchObject({ always: [], others: 4 });
});

test("a call one side alone made is said, in how many cases; no pair, nothing", () => {
	expect(
		versionSentOf([
			pair([call("write", "a")], [call("write", "a"), call("check", "b")]),
		]).alone,
	).toEqual([{ name: "check", only: "v1", cases: 1 }]);
	expect(versionSentOf([])).toEqual({
		cases: 0,
		gone: [],
		steps: [],
		alone: [],
	});
});
