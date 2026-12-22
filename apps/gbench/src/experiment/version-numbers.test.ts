// T16: each experiment numbers its own versions from v2; the kept names stay the project's, addresses unique by exp:<n>/.
import { expect, test } from "bun:test";
import type { ExperimentRecord, Records } from "../records";
import { inOwnNumbers, versionNumbersOf } from "./version-numbers";

const experiment = (n: number, versions: string[]) =>
	({ n, setup: { versions: ["original", ...versions] } }) as ExperimentRecord;
const one = experiment(1, ["v2", "v3"]);
const two = experiment(2, ["v4", "v5"]);
const records = {
	versions: { get: (name: string) => ({ original: name === "original" }) },
	experiments: {
		get: (n: number) => [one, two].find((each) => each.n === n),
		running: () => two,
		list: () => [two, one],
	},
	comparisons: { get: () => ({ setup: { experiment: 1 } }) },
} as unknown as Records;

test("exp:2's first version is its v2, read and written so; exp:1's stay as they were kept", () => {
	const second = versionNumbersOf(records, two);
	expect(second.shown("v4 · built on v5 · exp:2/v5/r3")).toBe(
		"v2 · built on v3 · exp:2/v3/r3",
	);
	expect(["v2", "v3/r1", "exp:2/v2/r3", "v9", "r2"].map(second.kept)).toEqual([
		"v4",
		"v5/r1",
		"exp:2/v4/r3",
		"v9",
		"r2",
	]);
	const first = versionNumbersOf(records, one);
	expect(first.shown("v2 v3")).toBe("v2 v3");
	expect(first.kept("v2")).toBe("v2");
});

test("a verb's words and answer go through its experiment's numbering: the running one, or the one an address names", async () => {
	const asked: string[][] = [];
	const verb = inOwnNumbers(async (_context, request) => {
		asked.push(request.args);
		return {
			kind: "try",
			address: "",
			text: `${request.args[0]} better than v2`,
			data: { version: request.args[0] },
			truncated: false,
			next: [`gbench try ${request.args[0]}`],
			exit: 0,
		};
	});
	const context = { records } as Parameters<typeof verb>[0];
	const answer = await verb(context, {
		verb: "try",
		args: ["v3"],
		flags: {},
	} as never);
	expect(asked[0]).toEqual(["v5"]);
	expect(answer.text).toBe("v3 better than v2");
	expect(answer.data).toEqual({ version: "v3" });
	expect(answer.next).toEqual(["gbench try v3"]);
	const older = await verb(context, {
		verb: "show",
		args: ["exp:1/v3"],
		flags: {},
	} as never);
	expect(asked[1]).toEqual(["exp:1/v3"]);
	expect(older.text).toBe("exp:1/v3 better than v2");
});
