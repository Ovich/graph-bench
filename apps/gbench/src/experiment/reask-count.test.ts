// m2 (round 2): one re-ask, one count: the dry run's judgments asked again, start's, and the progress the page shows.
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Compare } from "../compare";
import { Overview } from "./overview";
import { FILE, shopWith } from "./shop.fixture";

test("m2: after a reader changed, the dry run, start and the progress count the same judgments", async () => {
	const shop = shopWith();
	mkdirSync(join(shop.folder, "readers"), { recursive: true });
	const reader = (body: string) =>
		writeFileSync(
			join(shop.folder, "readers", "own.mjs"),
			`export default ({ nodes: [{ output }] }) => ${body};`,
		);
	reader("output.reply ?? output");
	shop.write(`${FILE}  read: ./readers/own.mjs\n`);
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	reader('"says: " + (output.reply ?? output)');
	const dry = Number(
		/reader changed: (\d+) judgments asked again/.exec(
			(await shop.start({ "dry-run": true })).text,
		)?.[1],
	);
	shop.context.notes = [];
	const line = shop.start();
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		if (running && Compare.filesToJudge(shop.records, running.n).length) break;
	}
	const progress = Overview.of(shop.records).experiments[0]?.stage?.of;
	await shop.judged(line);
	const asked = Number(
		/asked again on the kept replays: (\d+)/.exec(
			shop.context.notes.join("\n"),
		)?.[1],
	);
	delete shop.context.notes;
	expect({ dry, asked, progress }).toEqual({ dry, asked: dry, progress: dry });
}, 60_000);
