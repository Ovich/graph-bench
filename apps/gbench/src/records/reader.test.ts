// Whoever only reads the records (page-apart#D1): no write is reached from its entry, one tried fails aloud, and records no
// bench of this build opened are read as they are.
import { Database } from "bun:sqlite";
import { expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Records } from ".";
import { nowWritesOf } from "./now-records";
import { openReader } from "./reader";

/** The values a file imports, by the file each comes from: types alone are free. */
function valuesImportedBy(path: string): { from: string; names: string[] }[] {
	const imports = readFileSync(path, "utf8").matchAll(
		/^(?:import|export) (type )?(?:(\w+)|\{([^}]*)\}|\* as \w+|\*) from "(\.[^"]+)";/gm,
	);
	return [...imports].flatMap(
		([, isType, whole, named = "", specifier = ""]) => {
			const names = [
				...(whole ? [whole] : []),
				...named
					.split(",")
					.map((name) => name.trim())
					.filter((name) => name && !name.startsWith("type ")),
			];
			if (isType || !names.length) return [];
			const at = join(dirname(path), specifier);
			const from = [`${at}.ts`, join(at, "index.ts")].find(existsSync);
			if (!from) throw new Error(`${path} imports ${specifier}: not found`);
			return [{ from, names }];
		},
	);
}

test("no writing entry is reached from the reader's, followed to the end", () => {
	const reached = new Map<string, string[]>();
	const follow = (path: string, chain: string[]) => {
		if (reached.has(path)) return;
		reached.set(path, chain);
		for (const { from, names } of valuesImportedBy(path)) {
			const next = [...chain, `${names.join(", ")} of ${from}`];
			expect({ chain: next, writes: names.filter(isWriting) }).toEqual({
				chain: next,
				writes: [],
			});
			follow(from, next);
		}
	};
	const isWriting = (name: string) => /WritesOf$/.test(name);
	follow(join(import.meta.dir, "reader.ts"), []);
	expect(reached.size).toBeGreaterThan(20);
	expect([...reached.keys()]).not.toContain(join(import.meta.dir, "index.ts"));
});

function recordsMade() {
	const home = mkdtempSync(join(tmpdir(), "gbench-reader-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	const path = join(records.project.recordsFolder, "records.sqlite");
	return {
		records,
		path,
		of: { checkout: folder, project: folder },
		folder,
		home,
	};
}

/** Every function a value gives, by its path. */
function functionsOf(value: object, path: string): [string, string][] {
	return Object.entries(value).flatMap(([name, each]): [string, string][] => {
		const at = `${path}.${name}`;
		if (typeof each === "function") return [[at, each.toString()]];
		return each && typeof each === "object" ? functionsOf(each, at) : [];
	});
}

test("none of the functions a reader gives writes, where the writer's do", () => {
	const { records, path, of } = recordsMade();
	const reader = openReader(path, of);
	const writing = (value: object) =>
		functionsOf(value, "records")
			.filter(([, source]) => /database\s*\.run\(|\bkeep\(/.test(source))
			.map(([at]) => at);
	expect(writing(records)).toContain("records.structures.keep");
	expect(writing(reader ?? {})).toEqual([]);
	reader?.close();
	records.close();
});

test("a write through a reader fails aloud, and gives none of the writer's", () => {
	const { records, path, of } = recordsMade();
	const opened: Database[] = [];
	const asked = Database.prototype.run;
	const run = spyOn(Database.prototype, "run").mockImplementation(function (
		this: Database,
		...args: Parameters<Database["run"]>
	) {
		opened.push(this);
		return asked.apply(this, args);
	} as Database["run"]);
	const reader = openReader(path, of);
	run.mockRestore();
	const [connection] = opened;
	expect(() => nowWritesOf(connection as Database).now.clear()).toThrow(
		/readonly/,
	);
	expect(reader && Records.canWrite(reader)).toBe(false);
	expect(reader?.meta).not.toHaveProperty("set");
	expect(reader?.structures).not.toHaveProperty("keep");
	expect(reader?.now).not.toHaveProperty("keepLine");
	reader?.close();
	records.close();
});

test("what runs now is told to the bench's own page alone, never to a mere reader", () => {
	const { records, path, of } = recordsMade();
	records.now.keepLine("", { doing: "v1: 1 of 2", out: [], before: 0 });
	records.now.keepHeld({ dollars: 1 });
	const page = openReader(path, of, { isBenchUp: true });
	const mere = openReader(path, of);
	expect(page?.now.line("")?.doing).toBe("v1: 1 of 2");
	expect(page?.now.held()).toEqual({ dollars: 1 });
	expect(page?.now.line("another place")).toBeUndefined();
	expect(mere?.now.line("")).toBeUndefined();
	expect(mere?.now.held()).toBeUndefined();
	page?.close();
	mere?.close();
	records.close();
});

test("records of schema 12 with no such table: opened, and nothing runs", () => {
	const { records, path, of } = recordsMade();
	records.close();
	const raw = new Database(path);
	raw.run("DROP TABLE now");
	raw.run("UPDATE schema_version SET version = 12");
	raw.close();
	const reader = openReader(path, of, { isBenchUp: true });
	expect(reader?.now.line("")).toBeUndefined();
	expect(reader?.now.bench()).toBeUndefined();
	expect(reader?.now.lab("pace")).toBeUndefined();
	expect(reader?.now.mark()).toBe("");
	expect(reader?.runs.list({ limit: 1 })).toEqual([]);
	reader?.close();
});
