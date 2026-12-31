// Records given to a proof without the project they are of (dev tooling, never shipped): what a replay needs of it, made
// from what the records hold. Its versions stand on the commit the copy has; the experiment replayed has its file again,
// without the programs that were beside it. Writes in the copy alone.
import { Database } from "bun:sqlite";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readExperimentFile } from "../../apps/gbench/src/experiment/experiment-file";
import { git } from "../../apps/gbench/src/lib/git-fixture";
import type { ExperimentFile, RubricCriterion } from "../../packages/contracts";
import { type Place, recordsFolderOf } from "./bench";

/** A check or a reader named by its path is a file of the project's; the bench's own go by a bare name. */
const isProgram = (named: string | undefined) => /[\\/]/.test(named ?? "");

const inJson = (value: unknown) => JSON.stringify(value);

/** A criterion as its line asks it, its reader left out. */
function criterionLine({
	name,
	asks,
	grader,
	scale = [],
}: RubricCriterion): string {
	const asked = {
		pairwise: () => asks,
		programmatic: () => ({ check: asks }),
		"yes or no": () => ({ "yes or no": asks }),
		single: () => ({
			grade: asks,
			...Object.fromEntries(scale.map((means, at) => [at + 1, means])),
		}),
	}[grader]();
	return `    ${name}: ${inJson(asked)}`;
}

/** An experiment's file written from what was read of it, and the programs it named, left out: they were the project's. */
export function fileWritten(read: ExperimentFile): {
	text: string;
	leftOut: string[];
} {
	const { workOn, final, atFinal, mustNotWorsen } = read;
	const stepText = ({ graph, step }: { graph: string; step?: string }) =>
		step ? `${graph}/${step}` : graph;
	const isKept = ({ check }: RubricCriterion) => !isProgram(check);
	const criteria = (
		title: string,
		those: readonly RubricCriterion[] = [],
	): string[] => {
		const kept = those.filter(isKept);
		return kept.length ? [`  ${title}:`, ...kept.map(criterionLine)] : [];
	};
	const deeper = (lines: string[]) => lines.map((line) => `  ${line}`);
	const ofFinal = [
		...criteria("better", atFinal?.better),
		...criteria("must not worsen", atFinal?.mustNotWorsen),
	];
	const all = [
		...read.better,
		...mustNotWorsen,
		...(atFinal ? [...atFinal.better, ...atFinal.mustNotWorsen] : []),
	];
	const named = [
		read.read,
		read.readAtFinal,
		read.references,
		...all.map(({ reader }) => reader),
		...all.filter((each) => !isKept(each)).map(({ check }) => check),
	];
	return {
		leftOut: [...new Set(named.flatMap((each) => each ?? []))],
		text: [
			"person:",
			`  see: ${inJson(read.see)}`,
			`  work_on: ${inJson(stepText(workOn))}`,
			...(final ? [`  final: ${inJson(stepText(final))}`] : []),
			"  cases:",
			...Object.entries(read.cases).map(
				([name, asked]) => `    ${name}: ${inJson(asked)}`,
			),
			...criteria("better", read.better),
			...criteria("must not worsen", mustNotWorsen),
			...(ofFinal.length ? ["  at the final step:", ...deeper(ofFinal)] : []),
			`  safe to replay: ${inJson(read.safeToReplay)}`,
			`  disputed: ${inJson(read.disputed)}`,
			"",
		].join("\n"),
	};
}

/** The copy at `place` made ready to replay experiment `n`; what of it could not be made, by name. */
export function projectMadeUp(place: Place, n: number): string[] {
	const project = realpathSync.native(place.project);
	const path = join(project, "experiments", `exp-${n}.yaml`);
	const database = new Database(join(recordsFolderOf(place), "records.sqlite"));
	try {
		const held = database
			.query<{ setup: string }, [number]>(
				"SELECT setup FROM experiments WHERE n = ?",
			)
			.get(n);
		if (!held) throw new Error(`no exp:${n} in these records`);
		const setup = JSON.parse(held.setup);
		const { text, leftOut } = fileWritten(setup.file.read);
		const { file, faults } = readExperimentFile(text);
		if (!file || faults.length)
			throw new Error(
				`exp:${n}'s file, written from its records, does not read: line ${faults[0]?.line}: ${faults[0]?.why}`,
			);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, text);
		git(project, "add", ".");
		git(project, "commit", "-qm", "the experiment's file");
		const commit = git(project, "rev-parse", "HEAD");
		database.run("UPDATE experiments SET setup = ? WHERE n = ?", [
			inJson({ ...setup, original: commit, file: { path, read: file } }),
			n,
		]);
		database.run("UPDATE versions SET commit_sha = ?", [commit]);
		for (const { key, value } of database
			.query<{ key: string; value: string }, []>(
				"SELECT key, value FROM meta WHERE key LIKE 'versions_in:%'",
			)
			.all()) {
			const { original, ...kept } = JSON.parse(value);
			database.run("UPDATE meta SET value = ? WHERE key = ?", [
				inJson({
					...kept,
					...(original ? { original: { ...original, commit } } : {}),
				}),
				key,
			]);
		}
		return leftOut;
	} finally {
		database.close();
	}
}
