// Every project's experiments and its budget, for the index: read from its records as they are, whether its bench runs or
// not, so the index starts none. Worked out again only when a project's records changed.
import { statSync } from "node:fs";
import { join } from "node:path";
import type { ProjectsExperiments } from "@graph-bench/contracts";
import { spendingOf } from "../cost";
import { Overview } from "../experiment";
import { Records } from "../records";
import { projectKeys, projectsFolder, readListedRecord } from "./projects";

type Shown = ProjectsExperiments[string];

/** Each home's, with the records' mark it was worked out at. */
const kept = new Map<string, { mark: string; shown: Shown }>();

function shownOf(records: Records): Shown {
	const spending = spendingOf(records);
	return {
		experiments: Overview.of(records).experiments.map(Overview.lineOf),
		...(spending
			? {
					budget: {
						spent: spending.spent.total,
						dollars: spending.cap.dollars,
					},
				}
			: {}),
	};
}

/** The records' files as they stand: any process's write changes them, which a connection opened anew never shows (V2-14). */
function filesMarkOf(homeDir: string): string {
	return ["records.sqlite", "records.sqlite-wal"]
		.map((name) => {
			try {
				const { mtimeMs, size } = statSync(join(homeDir, name));
				return `${mtimeMs}:${size}`;
			} catch {
				return "-";
			}
		})
		.join(" ");
}

function experimentsAt(homeDir: string, folder: string): Shown | undefined {
	let reader: ReturnType<typeof Records.readHome>;
	try {
		reader = Records.readHome(homeDir, folder);
		if (!reader) return undefined;
	} catch {
		return undefined;
	}
	try {
		// what an overview asks of the records is only read
		const records = reader as unknown as Records;
		const mark = filesMarkOf(homeDir);
		const before = kept.get(homeDir);
		if (before?.mark === mark) return before.shown;
		const shown = shownOf(records);
		kept.set(homeDir, { mark, shown });
		return shown;
	} catch {
		// one that cannot be read now: the others are listed
		return undefined;
	} finally {
		reader.close();
	}
}

/** The experiment under way in a project, by its number, as the index lists it; none with none (W-11). */
export function runningExperimentOf(
	benchHome: string,
	key: string,
): number | undefined {
	return experimentsAt(
		join(projectsFolder(benchHome), key),
		readListedRecord(benchHome, key)?.folder ?? "",
	)?.experiments.find(({ phase }) => phase === "running")?.n;
}

export function projectsExperiments(benchHome: string): ProjectsExperiments {
	return Object.fromEntries(
		projectKeys(benchHome).flatMap((key) => {
			const shown = experimentsAt(
				join(projectsFolder(benchHome), key),
				readListedRecord(benchHome, key)?.folder ?? "",
			);
			return shown ? [[key, shown]] : [];
		}),
	);
}
