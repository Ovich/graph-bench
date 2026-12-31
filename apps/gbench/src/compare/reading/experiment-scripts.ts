// Where an experiment's own scripts are: the readers its outputs are read through, the checks that answer by program.
import { dirname } from "node:path";
import { selfCommand } from "../../lib/self-command";
import type { RecordsReader, ScriptPlaces } from "../../records/reader";

/** Where scripts are looked for, and the bench's own command, which runs them. */
export type Scripts = ScriptPlaces & { self: readonly string[] };

/** An experiment's own scripts: beside its file, or, by a bare name, in the bench's home. */
export function scriptsOf(records: RecordsReader, experiment: number): Scripts {
	const path = records.experiments.get(experiment)?.setup.file.path;
	return {
		recordsFolder: records.project.recordsFolder,
		...(path ? { beside: dirname(path) } : {}),
		self: selfCommand(),
	};
}
