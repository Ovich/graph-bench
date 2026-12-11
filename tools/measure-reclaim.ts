// Measures what a clear or a purge gives back to the disk (recording-storage#1241), on a COPY of a records file:
//   bun tools/measure-reclaim.ts <copy of records.sqlite> [<scratch folder>]
// The copy is copied again into a scratch home and opened there: a store older than schema 8 is cleared by the blocks
// upgrade, a newer one is purged with `purgeEverything`; the sizes before and after are printed. Never point it at a
// live store: it writes to what it opens.
import { copyFileSync, mkdirSync, mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderHash } from "../apps/gbench/src/lib/folder-hash";
import { Records } from "../apps/gbench/src/records";

const [copy, scratch] = process.argv.slice(2);
if (!copy)
	throw new Error(
		"usage: bun tools/measure-reclaim.ts <copy of records.sqlite> [<scratch folder>]",
	);
const home = scratch ?? mkdtempSync(join(tmpdir(), "gbench-reclaim-"));
const folder = join(home, "project");
const path = join(
	home,
	".graph-bench",
	"projects",
	folderHash(folder),
	"records.sqlite",
);
mkdirSync(folder, { recursive: true });
mkdirSync(join(path, ".."), { recursive: true });
copyFileSync(copy, path);
const before = statSync(path).size;
const started = performance.now();
const records = Records.open(folder, { home, clock: () => new Date() });
const upgraded = records.clearedBeforeBlocks;
if (!upgraded) records.purgeEverything();
const ms = Math.round(performance.now() - started);
records.close();
const after = statSync(path).size;
console.log(
	JSON.stringify({
		by: upgraded ? "upgrade clear" : "purge --all",
		before,
		after,
		ms,
	}),
);
