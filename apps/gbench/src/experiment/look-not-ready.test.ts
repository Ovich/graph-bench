// V7-2, V7-4: an `--only` look whose server ends at load is named by its short commit everywhere (its head said, the not
// ready line, its log), fails with exit 1 quoting the error, says to fix the code before the line again, and `show <commit>`
// reads it.
import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { EXIT, type VerbRequest } from "@graph-bench/contracts";
import { showAnyVerb } from "../instance/verb-forms";
import { git } from "../lib/git-fixture";
import type { VersionRecord } from "../records";
import { VersionNotReady, VersionServerEnded, Versions } from "../versions";
import { shopWith } from "./shop.fixture";
import { tryVerbOf } from "./try-verb";
import { inOwnNumbers } from "./version-numbers";

setDefaultTimeout(120_000);

/** A shop with v1 tried, and a commit whose server, as versions/ serves it, ends at load. */
async function brokenLook(
	logged = "Error: broken on purpose\n    at graph.ts:24",
) {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday it comes")));
	const firstCase = shop.cases()[0] as string;
	const broken = shop.worktree("broken", "it breaks", "a");
	const commit = git(broken, "rev-parse", "--short=7", "HEAD");
	shop.ways.sender = (records) => {
		const version = records.versions
			.list()
			.find((each) => each.commit.startsWith(commit)) as VersionRecord;
		const log = Versions.serverLogOf(records, version);
		mkdirSync(dirname(log), { recursive: true });
		writeFileSync(log, `${logged}\n`);
		throw new VersionServerEnded(
			version.name,
			`${version.name} not ready: its server ended before it answered: Error: broken on purpose; its log: ${log}`,
		);
	};
	return { shop, firstCase, broken, commit };
}

test("a look typed by its commit, its server ending at load: the next line tries its folder, where the fix is committed", async () => {
	const { shop, firstCase, commit } = await brokenLook();
	// it was made from its folder first, then typed by its commit
	await inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
		verb: "try",
		args: [resolve(shop.folder, "../broken")],
		typed: "../broken",
		flags: { only: firstCase },
		folder: shop.folder,
	} as VerbRequest);
	const again = await inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
		verb: "try",
		args: [resolve(shop.folder, commit)],
		typed: commit,
		flags: { only: firstCase },
		folder: shop.folder,
	} as VerbRequest);
	expect(again.exit).toBe(EXIT.failed);
	expect(again.next).toEqual([
		"fix the code its log names and commit, then:",
		`gbench try ../broken --only ${firstCase}`,
	]);
});

test("a look whose server ends at load: its short commit on every line, exit 1 with the error, show <commit> reads it", async () => {
	const { shop, firstCase, broken, commit } = await brokenLook();
	const said: string[] = [];
	const looked = await inOwnNumbers(tryVerbOf(shop.ways))(
		{ ...shop.context, say: (line) => said.push(line) },
		{
			verb: "try",
			args: [resolve(shop.folder, broken)],
			typed: "../broken",
			flags: { only: firstCase },
			folder: shop.folder,
		} as VerbRequest,
	);
	const everything = [looked.text, ...looked.next, ...said].join("\n");
	expect(everything).not.toMatch(/\bv2\b/);
	expect(
		said.some((line) => line.startsWith(`${commit} · it says: it breaks`)),
	).toBe(true);
	expect(looked.exit).toBe(EXIT.failed);
	expect(looked.text).toStartWith(
		`${commit} not ready: its server ended before it answered: Error: broken on purpose; its log: `,
	);
	expect(looked.text).toEndWith(`${commit}.log`);
	expect(looked.next).toEqual([
		"fix the code its log names and commit, then:",
		`gbench try ../broken --only ${firstCase}`,
	]);
	const shown = await showAnyVerb(shop.context, {
		verb: "show",
		args: [commit],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.exit).toBe(0);
	expect(shown.text).toStartWith(`${commit} · it says: it breaks`);
	expect(shown.text).toContain(
		"no replay kept: its server never answered; its log: ",
	);
	expect(shown.text).toContain(`${commit}.log`);
	// V8-7: the same fix and line as try's, its folder as the caller reaches it
	expect(shown.next).toEqual(looked.next);
});

test("a look whose server ended on langgraph's own start: show <commit> gives the line again, never says to fix the code", async () => {
	const { shop, firstCase, broken, commit } = await brokenLook(
		"PermissionError: [Errno 13] Permission denied: 'C:\\\\Temp\\\\langgraph-core-nvkqpz5q\\\\address'",
	);
	await inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
		verb: "try",
		args: [resolve(shop.folder, broken)],
		typed: "../broken",
		flags: { only: firstCase },
		folder: shop.folder,
	} as VerbRequest);
	const shown = await showAnyVerb(shop.context, {
		verb: "show",
		args: [commit],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.next).toEqual([`gbench try ../broken --only ${firstCase}`]);
});

test("V1-55: a try whose server never answered in time is refused, and an act all the same", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const slow = shop.worktree("slow", "it never answers");
	shop.ways.sender = () => {
		throw new VersionNotReady("v2", "v2 not ready: no answer in 60 s");
	};
	const tried = await inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
		verb: "try",
		args: [resolve(shop.folder, slow)],
		typed: "../slow",
		flags: { cases: "1" },
		folder: shop.folder,
	} as VerbRequest);
	expect(tried.text).toContain("not ready: no answer in 60 s");
	expect(tried).toMatchObject({ exit: EXIT.refused, acted: true });
});
