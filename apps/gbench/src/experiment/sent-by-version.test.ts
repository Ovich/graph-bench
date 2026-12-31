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
	expect(gone).toEqual([{ text: "The year is 2026", cases: 2 }]);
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
	expect(gone).toEqual([]);
	expect(steps[0]?.always.map(({ mark }) => mark).toSorted()).toEqual([
		"+",
		"-",
	]);
	expect(steps[1]).toMatchObject({ always: [], others: 4 });
});

test("a rule on one line with the case's own words is the version's change all the same", () => {
	const { steps } = versionSentOf(
		["stocked shelves", "drove a van"].map((did) =>
			pair(
				[call("read", `Say in a few words what they did: ${did}`)],
				[call("read", `Write one line on what they did: ${did}`)],
			),
		),
	);
	expect(steps[0]?.always).toEqual([
		{ mark: "-", text: "Say in a few words what they did:" },
		{ mark: "+", text: "Write one line on what they did:" },
	]);
	expect(steps[0]?.others).toBe(0);
});

test("words gone from the end of a line that changed elsewhere, and an age that is another number in each case", () => {
	const task = (verb: string, year: string) =>
		`${verb} the profile from the jobs below, plainly, for someone who hires. ${year}`;
	const { gone } = versionSentOf(
		[
			["Warehouse lead (2014-2018)", 8],
			["Care worker (2019-2023)", 3],
			["Site manager (2001-2005)", 21],
		].map(([job, years]) =>
			pair(
				[
					call(
						"write",
						`${task("Write", "The year is 2026.")}\n${job}, ended ${years} years ago`,
					),
				],
				[call("write", `${task("Draft", "")}\n${job}`)],
			),
		),
	);
	expect(gone).toEqual([
		{ text: "The year is 2026", cases: 3 },
		{ text: "ended 8 years ago", cases: 3 },
	]);
});

test("a field of the answer's format, added or removed, is named under its step", () => {
	const ask = (fields: object) => ({
		...call("write", "x"),
		request: {
			messages: [{ role: "user", content: "Write the profile" }],
			format: { properties: fields },
		},
	});
	const { steps } = versionSentOf([
		pair(
			[ask({ text: { type: "string" } })],
			[ask({ role: { type: "string" }, text: { type: "string" } })],
		),
	]);
	expect(steps[0]?.name).toBe("write");
	expect(steps[0]?.always.map(({ text }) => text).join("\n")).toContain(
		'"role"',
	);
});

test("a call one side alone made is said, in how many cases; no pair, nothing", () => {
	expect(
		versionSentOf([
			pair([call("write", "a")], [call("write", "a"), call("check", "b")]),
		]).alone,
	).toEqual([{ name: "check", only: "v1", cases: 1 }]);
	expect(versionSentOf([])).toEqual({
		cases: 0,
		wholeCases: 0,
		gone: [],
		steps: [],
		alone: [],
	});
});

test("a case with a request not recorded is no part of what gone counts in", () => {
	const dated = call("write", "The year is 2026. Write kindly.");
	const undated = call("write", "Write kindly.");
	const { cases, wholeCases, gone } = versionSentOf([
		pair([dated], [undated]),
		pair([dated], [{ ...undated, request: undefined }]),
	]);
	expect([cases, wholeCases]).toEqual([2, 1]);
	expect(gone).toEqual([{ text: "The year is 2026", cases: 1 }]);
});

test("a field of the answer's format reworded or dropped is no loss; one moved from the task into it neither", () => {
	const ask = (task: string, told: string) => ({
		...call("write", "x"),
		request: {
			messages: [{ role: "user", content: task }],
			format: { properties: { text: { description: told } } },
		},
	});
	const { gone } = versionSentOf([
		pair(
			[
				ask(
					"Write the profile. Name the last employer.",
					"Two plain sentences at most",
				),
			],
			[ask("Write the profile.", "Name the last employer")],
		),
	]);
	expect(gone).toEqual([]);
});

test("a line reworded stands right under the one it replaces", () => {
	const { steps } = versionSentOf([
		pair(
			[
				call(
					"write",
					"Say in a few words what they did\nNever mention their age at all",
				),
			],
			[
				call(
					"write",
					"Never mention their age or birthday\nSay in one line what they did",
				),
			],
		),
	]);
	expect(steps[0]?.always.map(({ mark, text }) => `${mark} ${text}`)).toEqual([
		"- Say in a few words what they did",
		"+ Say in one line what they did",
		"- Never mention their age at all",
		"+ Never mention their age or birthday",
	]);
});
