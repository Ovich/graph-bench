// CLI decision 10: `run --seed <file>`'s file, a JSON array of items, made the seed file the hook's private store reads.
import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitEnvironment } from "../lib/git-environment";
import { Records } from "../records";
import { Versions } from "../versions";
import { STAND_IN_HOOK } from "../versions/fixtures/stand-in-hook";
import { seedOfText, startSeededRun } from "./seeded-run";

const root = mkdtempSync(join(tmpdir(), "gbench-seeded-run-"));
const opened: Records[] = [];
afterAll(async () => {
	for (const records of opened) {
		await Versions.stop({ records, folder: "" }, "all").catch(() => {});
		records.close();
	}
	rmSync(root, { recursive: true, force: true });
});

test("a seed file's items, each namespace taken whole; key null a namespace taken empty; anything else refused", () => {
	expect(
		seedOfText(
			JSON.stringify([
				{ namespace: ["documents", "u1"], key: "cv", value: { text: "…" } },
				{
					namespace: ["documents", "u1"],
					key: "letter",
					value: 1,
					updated_at: "2026-12-01T00:00:00Z",
				},
				{ namespace: ["profile_writes", "u1"], key: null },
			]),
			"intake-gap",
		),
	).toEqual({
		case: "intake-gap",
		namespaces: [
			["documents", "u1"],
			["profile_writes", "u1"],
		],
		items: [
			{ namespace: ["documents", "u1"], key: "cv", value: { text: "…" } },
			{
				namespace: ["documents", "u1"],
				key: "letter",
				value: 1,
				updated_at: "2026-12-01T00:00:00Z",
			},
		],
	});
	expect(seedOfText("{bad", "c")).toHaveProperty("refused");
	expect(
		seedOfText(JSON.stringify({ namespaces: [], items: [] }), "c"),
	).toHaveProperty("refused");
	expect(
		seedOfText(JSON.stringify([{ namespace: "documents", key: "a" }]), "c"),
	).toHaveProperty("refused");
});

test("CLI decision 10: run --seed starts the original's hooked server, writes the seed file it reads, and runs there", async () => {
	const fixtures = join(
		import.meta.dir,
		"..",
		"versions",
		"fixtures",
	).replaceAll("\\", "/");
	const bun = process.execPath.replaceAll("\\", "/");
	const repo = join(root, "app");
	const git = (...args: string[]) =>
		spawnSync(
			"git",
			["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", ...args],
			{
				env: gitEnvironment(),
				windowsHide: true,
			},
		);
	spawnSync("git", ["init", "-q", "-b", "main", repo], {
		env: gitEnvironment(),
		windowsHide: true,
	});
	writeFileSync(
		join(repo, "gbench.json"),
		JSON.stringify({
			versions: {
				serve: `"${bun}" "${fixtures}/fake-agent-server.ts" {port} answers`,
			},
		}),
	);
	git("add", ".");
	git("commit", "-qm", "one");
	const records = Records.open(repo, {
		home: join(root, "home"),
		clock: () => new Date(),
	});
	opened.push(records);
	const seed = seedOfText(
		JSON.stringify([{ namespace: ["documents", "u1"], key: "cv", value: 1 }]),
		"gap",
	);
	if ("refused" in seed) throw new Error(seed.refused);
	const started = await startSeededRun(
		{ records, folder: repo },
		"shop",
		{ topic: "x" },
		seed,
		STAND_IN_HOOK,
	);
	await started.ended;
	expect(started.id).toStartWith("seeded-run:");
	const file = join(
		Versions.storeSeedsFolderOf(records),
		`${encodeURIComponent(started.id)}.json`,
	);
	expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(seed);
	const startedWith = join(
		Versions.captureFolderOf(records, "original"),
		"started-with.json",
	);
	expect(existsSync(startedWith)).toBe(true);
	expect(JSON.parse(readFileSync(startedWith, "utf8")).GBENCH_STORE_SEEDS).toBe(
		Versions.storeSeedsFolderOf(records),
	);
}, 120_000);
