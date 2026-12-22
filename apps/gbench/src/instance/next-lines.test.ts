// A `next:` never leads into a refusal (experience-fixes#D8, T74): each answer's `next:` lines, parsed by their verb's
// row, need no yes of the person's, and a reading verb's line, run on the same records, is answered without a refusal.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { lineKindOf } from "../lib/command-lines";
import { scratchRepository } from "../lib/git-fixture";
import { okRefusalOf, parseCommand } from "../lib/verb-table";
import { Project } from "../project";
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

test("T68c: at the root of a repository of several servers, refused with one next: per server, run from where the agent is", () => {
	const { scratch, main } = scratchRepository();
	for (const server of ["packages/graph", "packages/my app"]) {
		mkdirSync(join(main, server), { recursive: true });
		writeFileSync(
			join(main, server, "langgraph.json"),
			JSON.stringify({ graphs: { agent: "./graph.ts:graph" } }),
		);
	}
	try {
		const line = "gbench run agent --input @example";
		const atRoot = Project.fromEachServer(main, main, line);
		expect(atRoot).toEqual({
			refused:
				"this repository serves graphs from packages/graph and packages/my app: run gbench from one of them",
			next: [`cd packages/graph; ${line}`, `cd 'packages/my app'; ${line}`],
		});
		const docs = join(main, "docs");
		mkdirSync(docs);
		expect(Project.fromEachServer(main, docs, line)?.next).toEqual([
			`cd ../packages/graph; ${line}`,
			`cd '../packages/my app'; ${line}`,
		]);
		for (const each of atRoot?.next ?? []) {
			const { kind } = lineKindOf(each);
			expect(kind).toBe("next");
			const [, gbench = ""] = each.split("; ");
			const [, ...typed] = wordsOf(gbench);
			expect(parseCommand(typed)).not.toHaveProperty("refused");
		}
		// a server's own folder opens its project: nothing refused there
		expect(
			Project.fromEachServer(join(main, "packages/graph"), main, line),
		).toBeUndefined();
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
});
