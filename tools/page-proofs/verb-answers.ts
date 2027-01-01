// `bun run verbs:answers [<records>] --against <ref>` (dev tooling, never shipped): whether this checkout's commands that
// only read print what another build's do, word for word, on a copy of the same records at the same path; then whether one
// of each form takes longer. Exit 1 on a difference, or a slower one. With no records given it makes its own.
//   <records>            a records.sqlite, or the folder it is in; read, never written
//   --project <folder>   the repository those records are of; cloned
//   --show               the two lines of each difference: they may be a person's data, so never by default
//   --words              their words alone, not their times: a busy machine changes nothing of it
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
	type Build,
	benchStarted,
	buildOf,
	type Place,
	recordsFolderOf,
	removeScratch,
	STAND_IN_PORT,
	scratchFolder,
	snapshotOf,
	standInPortFree,
	standInServed,
} from "./bench";
import { commandsCompared } from "./commands-compared";
import { GRAPH, generatedPlace } from "./generated-place";
import { givenPlace } from "./given-place";
import { type ReadingLine, readingLines } from "./reading-lines";
import { firstApart } from "./words-alike";

/** What each line prints, its exit before it, in the order they are typed. */
async function saidBy(
	build: Build,
	place: Place,
	lines: readonly ReadingLine[],
): Promise<string[]> {
	const bench = await benchStarted(build, place);
	try {
		await bench.command("attach", `http://localhost:${STAND_IN_PORT}`);
		const said: string[] = [];
		for (const { args } of lines) {
			const { exit, text } = await bench.command(...args);
			said.push(`exit ${exit}\n${text}`);
		}
		return said;
	} finally {
		await bench.stop();
	}
}

/** Characters shown each side of where two lines part. */
const AROUND = 150;

/** The forms no line of which was answered on these records. */
const refusedForms = (
	lines: readonly ReadingLine[],
	said: readonly string[],
): string[] =>
	[
		...Map.groupBy(
			lines.map(({ form }, at) => ({
				form,
				isDone: said[at]?.startsWith("exit 0"),
			})),
			({ form }) => form,
		),
	].flatMap(([form, its]) => (its.some(({ isDone }) => isDone) ? [] : [form]));

const typed = (args: readonly string[]) => ["gbench", ...args].join(" ");

async function main(): Promise<number> {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			against: { type: "string" },
			project: { type: "string" },
			show: { type: "boolean", default: false },
			words: { type: "boolean", default: false },
		},
	});
	if (!values.against) {
		console.error(
			"which build to compare with? bun run verbs:answers [<records>] --against <ref>",
		);
		return 2;
	}
	const [given] = positionals;
	standInPortFree();
	const scratch = scratchFolder();
	let standInStopped = () => {};
	try {
		const other = buildOf(values.against, scratch);
		const build = buildOf(undefined, scratch);
		const place = given
			? givenPlace(given, values.project, scratch)
			: // made by the older build: its records are what the newer one opens on a person's machine
				await generatedPlace(other, scratch);
		standInStopped = await standInServed(GRAPH);
		const records = new Database(
			join(recordsFolderOf(place), "records.sqlite"),
			{ readonly: true },
		);
		const lines = readingLines(records);
		records.close();
		const restore = snapshotOf(place, scratch);
		restore();
		const was = await saidBy(other, place, lines);
		restore();
		const is = await saidBy(build, place, lines);
		const apart = lines.flatMap(({ args }, at) => {
			const first = firstApart(was[at] as string, is[at] as string);
			return first ? [{ args, ...first }] : [];
		});
		for (const each of apart) {
			console.log(`differs: ${typed(each.args)}, line ${each.line}`);
			if (values.show)
				console.log(
					`    ${partApart(each.was, each.is)}\n    ${partApart(each.is, each.was)}`,
				);
		}
		console.log(
			`${lines.length} commands typed on ${other.name} and on ${build.name}: ${apart.length} differ`,
		);
		const refused = refusedForms(lines, is);
		if (refused.length)
			console.log(
				`refused each time, so no reading of theirs is compared: ${refused.join("; ")}`,
			);
		if (values.words) return apart.length ? 1 : 0;
		const forms = [...Map.groupBy(lines, ({ form }) => form)].flatMap(
			([name, [first]]) => (first ? [{ name, args: first.args }] : []),
		);
		const { rows, slower } = await commandsCompared([build, other], {
			place,
			restore,
			lines: forms,
		});
		console.table(rows);
		for (const words of slower) console.log(`slower: ${words}`);
		return apart.length || slower.length ? 1 : 0;
	} finally {
		standInStopped();
		removeScratch(scratch);
	}
}

/** A line cut around where it stops being the other one: one in JSON is the whole answer. */
function partApart(line: string, other: string): string {
	const at = [...line].findIndex((char, i) => char !== other[i]);
	const from = Math.max(0, (at < 0 ? line.length : at) - AROUND);
	return `${from ? "…" : ""}${line.slice(from, from + 2 * AROUND)}`;
}

process.exit(await main());
