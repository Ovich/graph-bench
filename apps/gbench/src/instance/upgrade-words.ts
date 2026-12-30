// UP-2: what an upgrade of the records removed and where they are as they were, for the first answer after it.
import { existsSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { COPIES_KEPT_DAYS } from "@graph-bench/contracts";
import { localTimeText } from "../lib/local-time";
import { plural } from "../lib/plural";
import { Records, type UpgradeCopy } from "../records";

const DAY_MS = 86_400_000;

/** `2 experiments and 1 draft`: of these tables, those that lost rows. */
const lostWords = (
	lost: UpgradeCopy["lost"],
	words: readonly (readonly [table: string, word: string])[],
): string =>
	words
		.flatMap(([table, word]) =>
			lost[table] ? [plural(lost[table], word)] : [],
		)
		.join(" and ");

export function upgradeLines(
	{ fromSchema, path, lost }: UpgradeCopy,
	upgrade: string,
): string[] {
	const experiments = lostWords(lost, [
		["experiments", "experiment"],
		["experiment_setups", "draft"],
	]);
	const runs = lostWords(lost, [["runs", "run"]]);
	const removed = [experiments, runs].filter(Boolean).join(" and ");
	// before schema 8 nothing recorded could be kept either
	const stay =
		fromSchema < 8 ? "" : "runs, calls, recordings and labs stay, and ";
	const labs = Records.labsBeforeBlocksOf(dirname(path));
	const until = statSync(path).mtimeMs + COPIES_KEPT_DAYS.upgrade * DAY_MS;
	return [
		`records upgraded, schema ${upgrade}${removed ? `: ${removed} made before it are removed` : ""}${experiments ? `; ${stay}what the experiments cost today still counts on its budget` : ""}`,
		`the records as they were: ${path}${fromSchema < 8 && existsSync(labs) ? `, their lab folders: ${labs}` : ""}, kept until ${localTimeText(new Date(until).toISOString()).slice(0, 10)}`,
	];
}
