// A `next:` never leads into a refusal (experience-fixes#D8, T74): each answer's `next:` lines, parsed by their verb's
// row, need no yes of the person's, and a reading verb's line, run on the same records, is answered without a refusal.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { lineKindOf } from "../lib/command-lines";
import { okRefusalOf, parseCommand } from "../lib/verb-table";
import { Records } from "../records";
import { type InstanceContext, verbRoutes } from "./verb-routes";

/** The verbs a `next:` line is run with here: they read, never write or send. */
const READING_VERBS = new Set(["show", "find", "record", "why", "budget"]);

/** Shell words of a printed line: its quotes taken off, as sh and PowerShell pass them. */
const wordsOf = (line: string): string[] =>
	(line.match(/'[^']*'|"[^"]*"|\S+/g) ?? []).map((word) =>
		word.replace(/^(['"])(.*)\1$/, "$2"),
	);

/** Why each of the answer's `next:` lines would be refused, empty when none would. */
async function refusedNextLines(
	context: InstanceContext,
	answer: VerbAnswer,
): Promise<string[]> {
	const refusals: string[] = [];
	for (const each of answer.next) {
		const { kind, line } = lineKindOf(each);
		const [program, ...typed] = wordsOf(line);
		if (kind !== "next" || program !== "gbench") continue;
		const parsed = parseCommand(typed);
		if ("refused" in parsed) {
			refusals.push(`${line}: ${parsed.refused}`);
			continue;
		}
		const { verb } = parsed.entry;
		const withoutOk = okRefusalOf(verb, parsed.args, parsed.flags);
		if (withoutOk) refusals.push(`${line}: ${withoutOk.why}`);
		const route = verbRoutes[verb as keyof typeof verbRoutes];
		if (!route || !READING_VERBS.has(verb) || parsed.flags.help) continue;
		const followed = await route(context, {
			verb: verb as keyof typeof verbRoutes,
			args: parsed.args,
			flags: parsed.flags,
			folder: context.folder,
		});
		if (followed.exit === EXIT.refused)
			refusals.push(`${line}: ${followed.text}`);
	}
	return refusals;
}

function emptyProject(): InstanceContext {
	const home = mkdtempSync(join(tmpdir(), "gbench-next-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date();
	return {
		folder,
		clock,
		authHeader: undefined,
		records: Records.open(folder, { home, clock }),
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
}

/** What an agent types first on a project with nothing recorded yet. */
const FIRST_COMMANDS = [
	["find", "fox"],
	["show", "v1/c1"],
	["record"],
	["why"],
];

test("on a project with nothing recorded, no answer's next: line is refused", async () => {
	const context = emptyProject();
	for (const typed of FIRST_COMMANDS) {
		const parsed = parseCommand(typed);
		if ("refused" in parsed) throw new Error(parsed.refused);
		const verb = parsed.entry.verb as keyof typeof verbRoutes;
		const answer = await verbRoutes[verb](context, {
			verb,
			args: parsed.args,
			flags: parsed.flags,
			folder: context.folder,
		});
		expect({ typed, refused: await refusedNextLines(context, answer) }).toEqual(
			{ typed, refused: [] },
		);
	}
	context.records.close();
});

test("find with no recording says so and asks for the person's yes to record (V1-34)", async () => {
	const context = emptyProject();
	const answer = await verbRoutes.find(context, {
		verb: "find",
		args: ["fox"],
		flags: {},
		folder: context.folder,
	});
	expect(answer.text).toBe("no recording yet: no call was kept to search");
	expect(answer.next.map((each) => lineKindOf(each).kind)).toEqual(["ask"]);
	const missing = await verbRoutes.find(context, {
		verb: "find",
		args: ["fox"],
		flags: { in: "7" },
		folder: context.folder,
	});
	expect([missing.exit, missing.text]).toEqual([
		EXIT.refused,
		"no recording 7",
	]);
	context.records.close();
});
