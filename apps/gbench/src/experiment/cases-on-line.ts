// The cases a line takes, said with their names before it sends anything.
import { Cases } from "../cases";
import { plural } from "../lib/plural";
import type { ExperimentRecord, Records } from "../records";
import type { CasesTyped } from "./reading/cases-listed";
import { finalStepOf } from "./reading/final-step";
import { replaysMissing } from "./reading/replays-missing";

/** Names listed on the line, a long list by its first ones. */
const NAMED = 20;

/**
 * `  10 cases in all: 6 done, 4 to run: r4, r12, r15, r16`; fewer than asked, why. `wanted`: the replays asked of the
 * version by case; `taken`: the cases this line runs.
 */
export function casesOnLineText(
	records: Records,
	{ n, setup }: Pick<ExperimentRecord, "n" | "setup">,
	version: string,
	{
		wanted,
		taken,
		typed,
		isConfirming,
	}: {
		wanted: ReadonlyMap<string, number>;
		taken: readonly string[];
		typed?: CasesTyped | undefined;
		/** On cases no version met: one looked at with --only was met too. */
		isConfirming?: true;
	},
): string {
	const through = finalStepOf(setup.file.read);
	const lacking = new Set(
		replaysMissing(records, {
			n,
			cases: Cases.named(records, n, [...wanted.keys()]),
			versions: [version],
			replaysOf: (_, name) => wanted.get(name) ?? 0,
			...(through ? { through } : {}),
		}).flatMap(({ found, reused }) => (reused ? [] : [found.name])),
	);
	const done = wanted.size - lacking.size;
	const toRun = taken.filter((name) => lacking.has(name));
	const inAll = done + toRun.length;
	const isShort = typeof typed === "number" && inAll < typed;
	const named =
		toRun.length > NAMED
			? `${toRun.slice(0, NAMED).join(", ")} and ${toRun.length - NAMED} more`
			: toRun.join(", ");
	const counts = [
		...(done ? [`${done} done`] : []),
		toRun.length ? `${toRun.length} to run: ${named}` : "none to run",
	].join(", ");
	const why = isConfirming
		? "a version ran on every other that has a run, or looked at it with --only"
		: "no other has a run";
	return `  ${plural(inAll, "case")} in all${isShort ? `, not ${typed}, ${why}` : ""}: ${counts}`;
}
