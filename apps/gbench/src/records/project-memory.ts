// What a project keeps in memory beside its records (sends in flight, names given, a line under way, readings kept), by
// its records folder: every checkout's view and a records object opened again (an upgrade) find the same.

const memories = new Map<string, Map<string, unknown>>();

type OfProject = { project: { recordsFolder: string } };

/** The project's `key`, made by `make` the first time it is asked. */
export function memoryOf<T>(records: OfProject, key: string, make: () => T): T {
	const folder = records.project.recordsFolder;
	const memory = memories.get(folder) ?? new Map<string, unknown>();
	memories.set(folder, memory);
	if (!memory.has(key)) memory.set(key, make());
	return memory.get(key) as T;
}

/** The project's `key` gone, as a bench started anew finds it. */
export const forgetMemory = (records: OfProject, key: string): void => {
	memories.get(records.project.recordsFolder)?.delete(key);
};
