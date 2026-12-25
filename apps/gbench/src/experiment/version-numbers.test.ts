// T16, T51: each experiment numbers its own versions from v1; the kept names stay the project's, addresses unique by exp:<n>/.
import { expect, test } from "bun:test";
import {
	type ExperimentRecord,
	type Records,
	versionNumbersOf,
} from "../records";
import { inOwnNumbers } from "./version-numbers";

const experiment = (n: number, versions: string[]) =>
	({ n, setup: { versions: ["original", ...versions] } }) as ExperimentRecord;
const one = experiment(1, ["v1", "v2"]);
const two = experiment(2, ["v3", "v4"]);
const records = {
	project: { recordsFolder: "no folder" },
	versions: {
		get: (name: string) => ({
			original: name === "original",
			commit: `${{ v5: "8016cab", v6: "2b1e857" }[name] ?? "0000000"}9faecaf5`,
		}),
		// v6: a look under way, or one whose server never answered: held by no experiment yet
		list: () =>
			["original", "v1", "v2", "v3", "v4", "v5", "v6"].map((name) => ({
				name,
			})),
	},
	experiments: {
		get: (n: number) => [one, two].find((each) => each.n === n),
		// exp:2 only looked at v5 (`--only`)
		heldVersions: (n: number) => (n === 2 ? ["original", "v3", "v5"] : []),
		running: () => two,
		current: () => two,
		list: () => [two, one],
	},
	comparisons: { get: () => ({ setup: { experiment: 1 } }) },
	// no line of it has stopped
	meta: { get: () => undefined },
} as unknown as Records;

test("exp:2's first version is its v1, read and written so; exp:1's stay as they were kept", () => {
	const second = versionNumbersOf(records, two);
	expect(second.shown("v3 · built on v4 · exp:2/v4/r3")).toBe(
		"v1 · built on v2 · exp:2/v2/r3",
	);
	expect(["v1", "v2/r1", "exp:2/v1/r3", "v9", "r2"].map(second.kept)).toEqual([
		"v3",
		"v4/r1",
		"exp:2/v3/r3",
		"v9",
		"r2",
	]);
	// C3-1: a version only looked at takes no number: its short commit, both ways
	expect(second.shown("v5 · next: gbench try v5")).toBe(
		"8016cab · next: gbench try 8016cab",
	);
	expect(["8016cab", "8016cab/r1"].map(second.kept)).toEqual(["v5", "v5/r1"]);
	// V7-2: a look not held yet is its short commit too, in its head and its refusal alike
	expect(second.shown("v6 not ready: its server ended")).toBe(
		"2b1e857 not ready: its server ended",
	);
	expect(second.kept("2b1e857")).toBe("v6");
	// a path names a file as it is on disk: never renamed
	expect(
		second.shown(
			"v3 not ready; its log: C:\\h\\versions\\logs\\v3.log, or /h/logs/v3.log",
		),
	).toBe(
		"v1 not ready; its log: C:\\h\\versions\\logs\\v3.log, or /h/logs/v3.log",
	);
	const first = versionNumbersOf(records, one);
	expect(first.shown("v1 v2")).toBe("v1 v2");
	expect(first.kept("v1")).toBe("v1");
});

test("a verb's words and answer go through its experiment's numbering: the running one, or the one an address names", async () => {
	const asked: string[][] = [];
	const verb = inOwnNumbers(async (_context, request) => {
		asked.push(request.args);
		return {
			kind: "try",
			address: "",
			text: `${request.args[0]} better than v1`,
			data: { version: request.args[0] },
			truncated: false,
			next: [`gbench try ${request.args[0]}`],
			exit: 0,
		};
	});
	const context = { records } as Parameters<typeof verb>[0];
	const answer = await verb(context, {
		verb: "try",
		args: ["v2"],
		flags: {},
	} as never);
	expect(asked[0]).toEqual(["v4"]);
	expect(answer.text).toBe("v2 better than v1");
	expect(answer.data).toEqual({ version: "v2" });
	expect(answer.next).toEqual(["gbench try v2"]);
	const older = await verb(context, {
		verb: "show",
		args: ["exp:1/v2"],
		flags: {},
	} as never);
	expect(asked[1]).toEqual(["exp:1/v2"]);
	expect(older.text).toBe("exp:1/v2 better than v1");
});

test("V5-8: the word as typed and each flag's value are read in the experiment's numbering too", async () => {
	let asked: { typed?: string; flags: Record<string, string | boolean> } = {
		flags: {},
	};
	const verb = inOwnNumbers(async (_context, request) => {
		asked = request;
		return {
			kind: "finish",
			address: "",
			text: "",
			data: null,
			truncated: false,
			next: [],
			exit: 0,
		};
	});
	await verb(
		{ records } as Parameters<typeof verb>[0],
		{
			verb: "finish",
			args: ["/project/v1"],
			typed: "v1",
			flags: { against: "v2", wait: "3", json: true },
		} as never,
	);
	expect(asked.typed).toBe("v3");
	expect(asked.flags).toEqual({ against: "v4", wait: "3", json: true });
});
