// What a whole check (tools/check.mjs) has behind it, kept while the checkout stays as it was: `--again` goes on from
// there and runs only what was red or never reached. A test once red stays named, also when it passes the second time.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./git.mjs";

/** The checkout as it stands, what is not committed too: another content, another name. */
export function treeName(folder) {
	const read = (...args) => {
		const { isDone, output, refusal } = git(folder, ...args);
		if (!isDone) throw new Error(refusal);
		return output;
	};
	const name = createHash("sha256");
	name.update(read("diff", "HEAD", "--binary"));
	for (const file of read("ls-files", "--others", "--exclude-standard")
		.split("\n")
		.filter(Boolean))
		name.update(file).update(readFileSync(join(folder, file)));
	return `${read("rev-parse", "HEAD").trim()}-${name.digest("hex").slice(0, 12)}`;
}

/** The files a `bun test` run left red, by its junit report; undefined when the report does not account for them all. */
export function redFiles(report, log) {
	const red = [];
	for (const [, head, inside = ""] of report.matchAll(
		/<testcase ([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g,
	))
		if (/<(failure|error)/.test(inside))
			red.push(/\bfile="([^"]*)"/.exec(head)?.[1]?.replaceAll("\\", "/"));
	const counted = (word) =>
		Number(
			[...log.matchAll(new RegExp(`^ *(\\d+) ${word}s?$`, "gm"))].at(-1)?.[1] ??
				0,
		);
	const isWhole =
		red.length > 0 &&
		!red.includes(undefined) &&
		red.length === counted("fail") &&
		counted("error") === 0;
	return isWhole ? [...new Set(red)] : undefined;
}

/** The progress kept in `file` for the checkout named `tree`; with `isAgain`, what an earlier check of it left. */
export function progressIn(file, tree, isAgain) {
	const kept = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
	const isSame = kept.tree === tree;
	const parts = isSame ? kept.parts : {};
	const save = () => writeFileSync(file, JSON.stringify({ tree, parts }));
	return {
		/** Whether there was a check of this very checkout to go on from. */
		isGoingOn: isAgain && isSame,
		/** A part begins: forgotten, unless the check goes on from what it was. */
		begin(name) {
			if (!isAgain) delete parts[name];
			parts[name] ??= { isGood: false, good: [], wasRed: [] };
			save();
			return parts[name];
		},
		/** What was learnt of a part, kept at once: a check may be stopped any time. */
		note(name, said) {
			Object.assign(parts[name], said);
			save();
		},
		red(name, tests) {
			parts[name].wasRed = [...new Set([...parts[name].wasRed, ...tests])];
			save();
		},
		of: (name) => parts[name],
	};
}

/** The files a run of tools/e2e.mjs saw through, green: one line each in the file it was given. */
export const greenIn = (file) =>
	existsSync(file)
		? readFileSync(file, "utf8")
				.split("\n")
				.filter(Boolean)
				.map((line) => JSON.parse(line))
				.filter(({ isGood }) => isGood)
				.map(({ name }) => name)
		: [];
