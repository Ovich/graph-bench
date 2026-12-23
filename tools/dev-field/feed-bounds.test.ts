// The dev field's loops end: a judging that never settles, a file handed out again and again, a step that never exits,
// each ends with an error naming it, never a hang.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stepRun, stubPortOfProject } from "./feed";
import { judgeWhile } from "./scripted-judge";

const never = new Promise<never>(() => undefined);

test("a judge file handed out again after its answers were written ends the judging, naming the file", async () => {
	const folder = mkdtempSync(join(tmpdir(), "dev-field-judge-"));
	const file = join(folder, "pairwise-tone-1-1.txt");
	writeFileSync(
		file,
		`${join(folder, "pairwise-tone-1-1.jsonl")}\n{"pair":"<the pair's id>","pick":"<A|tie|B>"}\n\n## case 1\np-1\n  output A:\n    a\n  output B:\n    b\n`,
	);
	await expect(
		judgeWhile(never, async () => [file], { waitMs: 1 }),
	).rejects.toThrow(file);
});

test("a judging past its deadline ends with an error that says so", async () => {
	await expect(
		judgeWhile(never, async () => [], { deadlineMs: 50, waitMs: 1 }),
	).rejects.toThrow(/still judging after/);
});

test("a step still running at its timeout is stopped and ends with an error naming it", async () => {
	const place = {
		cwd: tmpdir(),
		gbench: [process.execPath, "-e", "setTimeout(() => {}, 60000)", "--"],
		env: { ...process.env },
		appEnv: {},
	};
	const started = Date.now();
	await expect(stepRun(place, ["run", "agent"], false, 300)).rejects.toThrow(
		/gbench run agent.*still running/,
	);
	expect(Date.now() - started).toBeLessThan(10_000);
});

test("a JS project whose .env names no stand-in URL is an error naming the .env", () => {
	const devHome = mkdtempSync(join(tmpdir(), "dev-field-home-"));
	mkdirSync(join(devHome, "js-app"));
	writeFileSync(join(devHome, "js-app", ".env"), "OTHER=1\n");
	expect(() => stubPortOfProject(devHome)).toThrow(
		join(devHome, "js-app", ".env"),
	);
});
