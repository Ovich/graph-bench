// Every project's experiments and its budget, for the index: read from its records as they are, whether its bench runs or
// not, so the index starts none. Worked out again only when a project's records changed. What cannot be read is said, never
// shown as none (F8).
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ProjectsExperiments } from "@graph-bench/contracts";
import { CostReading, spendingOf } from "../cost/reading";
import { ExperimentReading } from "../experiment/reading";
import { Records, type RecordsReader } from "../records";
import { projectKeys, projectsFolder, readListedRecord } from "./projects";

type Shown = ProjectsExperiments[string];

/** Each home's, with the records' mark it was worked out at. */
const kept = new Map<string, { mark: string; shown: Shown }>();

/** Its budget and its experiments, each read apart: one that fails leaves the other. */
function shownOf(records: RecordsReader): Shown {
	const unreadable: Shown["unreadable"] = {};
	const readApart = <T>(half: keyof typeof unreadable, read: () => T) => {
		try {
			return read();
		} catch (error) {
			unreadable[half] = String(error);
			return undefined;
		}
	};
	const spending = readApart("budget", () => spendingOf(records));
	const experiments = readApart("experiments", () =>
		ExperimentReading.lines(records),
	);
	return {
		experiments: experiments ?? [],
		...(spending
			? {
					budget: {
						spent: spending.spent.total,
						aDay: spending.aDay,
						extension: spending.extension,
					},
				}
			: {}),
		...(Object.keys(unreadable).length ? { unreadable } : {}),
	};
}

/** Records there are, that did not open: neither half can be said. */
const unopened = (why: string): Shown => ({
	experiments: [],
	unreadable: { budget: why, experiments: why },
});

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

/** What a home's records say; none where it holds none. */
function experimentsAt(homeDir: string, folder: string): Shown | undefined {
	if (!existsSync(join(homeDir, "records.sqlite"))) return undefined;
	let records: RecordsReader | null;
	try {
		records = Records.readHome(homeDir, folder);
	} catch (error) {
		return unopened(String(error));
	}
	if (!records)
		return unopened("an earlier gbench's, or damaged: only its bench opens it");
	try {
		// the settings file and the day too: the budget is read from both
		const mark = `${filesMarkOf(homeDir)}|${CostReading.pricesStamp(folder)}|${records.today().startedAt}`;
		const before = kept.get(homeDir);
		if (before?.mark === mark) return before.shown;
		const shown = shownOf(records);
		// what failed is read again the next time
		if (!shown.unreadable) kept.set(homeDir, { mark, shown });
		return shown;
	} finally {
		records.close();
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
