// Every project's experiments and its budget, for the index: read from its records as they are, whether its bench runs or
// not, so the index starts none. Worked out again only when a project's records changed.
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
		const mark = Overview.markOf(records);
		const before = kept.get(homeDir);
		if (before?.mark === mark) return before.shown;
		const shown = shownOf(records);
		kept.set(homeDir, { mark, shown });
		return shown;
	} catch {
		// records an older gbench wrote: its bench upgrades them once it is opened
		return undefined;
	} finally {
		reader.close();
	}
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
