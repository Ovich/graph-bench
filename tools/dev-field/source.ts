// The viewer's one contact with the source folder, and it only reads (dev tooling, never shipped).
// the field project's own instance writes that folder's WAL database: nothing here may checkpoint, vacuum, migrate or leave a
// file in it. The database is opened through a read-only connection only (SQLite's `mode=ro`, which Bun spells
// `readonly: true`), and only while its `-wal` and `-shm` already exist, so a read-only open never has to create them.
// Where that is not possible the files are copied (read, never written) and the copy is opened instead.
import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const DATABASE = "records.sqlite";
const COPY_ATTEMPTS = 5;

const sizeOf = (path: string): number =>
	existsSync(path) ? statSync(path).size : -1;
const statOf = (path: string): string =>
	existsSync(path) ? `${statSync(path).size}@${statSync(path).mtimeMs}` : "-";

export interface Source {
	/** How the last snapshot was taken (null before the first). */
	readonly mode: "backup" | "copy" | null;
	/** True when the source has changed since the last `snapshotInto`. */
	changed(): boolean;
	/** Writes a consistent copy of the source's records into `folder` (a scratch folder, never the source). */
	snapshotInto(folder: string): void;
	close(): void;
}

/** The one place a source database is opened: read-only; nothing else in the dev tooling opens it. */
export function openSourceReadOnly(file: string): Database {
	return new Database(file, { readonly: true, strict: true });
}

export function openSource(folder: string): Source {
	const database = join(folder, DATABASE);
	const wal = `${database}-wal`;
	const shm = `${database}-shm`;
	let reader: Database | null = null;
	let readerFailed = false;
	let seen: string | null = null;
	let mode: Source["mode"] = null;

	const dropReader = () => {
		reader?.close();
		reader = null;
		readerFailed = true;
	};
	const ensureReader = (): Database | null => {
		if (reader || readerFailed) return reader;
		if (!existsSync(wal) || !existsSync(shm)) return null;
		try {
			reader = openSourceReadOnly(database);
			reader.query("PRAGMA data_version").get();
		} catch {
			dropReader();
		}
		return reader;
	};
	const marker = (): string => {
		const open = ensureReader();
		if (open) {
			try {
				const row = open
					.query<{ data_version: number }, []>("PRAGMA data_version")
					.get();
				return `v${row?.data_version}`;
			} catch {
				dropReader();
			}
		}
		return `f${statOf(database)}:${statOf(wal)}`;
	};
	const copyInto = (folderOut: string) => {
		for (let attempt = 0; attempt < COPY_ATTEMPTS; attempt++) {
			const before = `${sizeOf(database)}:${sizeOf(wal)}`;
			copyFileSync(database, join(folderOut, DATABASE));
			if (sizeOf(wal) !== -1)
				copyFileSync(wal, join(folderOut, `${DATABASE}-wal`));
			if (before === `${sizeOf(database)}:${sizeOf(wal)}`) return;
		}
		throw new Error("the source kept changing while it was copied");
	};
	const fresh = (folderOut: string) => {
		rmSync(folderOut, { recursive: true, force: true });
		mkdirSync(folderOut, { recursive: true });
	};

	return {
		get mode() {
			return mode;
		},
		changed: () => marker() !== seen,
		snapshotInto(folderOut) {
			fresh(folderOut);
			const before = marker();
			const open = ensureReader();
			if (open) {
				try {
					// SQLite's online snapshot, taken through the read-only connection: it reads the source and writes the scratch file.
					const target = join(folderOut, DATABASE).replaceAll("'", "''");
					open.run(`VACUUM INTO '${target}'`);
					mode = "backup";
					seen = before;
					return;
				} catch {
					dropReader();
					fresh(folderOut);
				}
			}
			copyInto(folderOut);
			mode = "copy";
			seen = marker();
		},
		close() {
			reader?.close();
			reader = null;
		},
	};
}
