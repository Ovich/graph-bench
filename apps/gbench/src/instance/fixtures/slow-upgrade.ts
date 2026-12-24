// Preloaded in a bench's processes (`BUN_OPTIONS=--preload=…`): the copy an upgrade makes first takes SLOW_UPGRADE_MS more.
import { Database } from "bun:sqlite";

const run = Database.prototype.run;
Database.prototype.run = function (this: Database, ...asked) {
	if (String(asked[0]).startsWith("VACUUM INTO"))
		Bun.sleepSync(Number(process.env.SLOW_UPGRADE_MS));
	return run.apply(this, asked);
} as typeof run;
