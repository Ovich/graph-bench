// The records the proofs run on when none are given (dev tooling, never shipped): 20 experiments, 9 of them never ended,
// about 5,000 replays, made by the build's own code; then, through its bench, the runs of the stand-in's graph, the
// experiment that replays them, a call lab.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "../../apps/gbench/src/lib/git-fixture";
import {
	type Build,
	benchStarted,
	type Place,
	STAND_IN_PORT,
	standInServed,
} from "./bench";

const FILL_LIMIT_MS = 20 * 60_000;
/** The stand-in's graph, replayed whole. */
export const GRAPH = "desk";
const CASES = 12;
/** Twice the cases: each may be filled again by another run. */
const RUNS = 2 * CASES;
const RUNS_AT_ONCE = 6;
/** A model call of the stand-in: as quick as it goes while the records are made, then near a small model's. */
export const PACE = { filling: 5, measured: 700 };

export const SEED_FILE = "seed.json";
export const QUESTION = '{"question":"when does it come?"}';

const caseNames = Array.from(
	{ length: CASES },
	(_, at) => `question-${at + 1}`,
);

const experimentFile = `person:
  see: The desk says when it comes
  work_on: ${GRAPH}
agent:
  cases:
${caseNames.map((name) => `    ${name}: { shows: "what ${name} asked" }`).join("\n")}
  safe to replay: all
`;

/** The project's settings: its versions served by the stand-in, no judging panel but one that ends at once. */
export function settingsWritten(
	project: string,
	graph: string,
	paceMs: number,
	kept: Record<string, unknown> = {},
): void {
	const standIn = join(import.meta.dir, "stand-in-server.ts");
	writeFileSync(
		join(project, "gbench.json"),
		JSON.stringify({
			...kept,
			budget: { "dollars a day": 1_000 },
			versions: {
				install: "none",
				serve: `"${process.execPath}" --no-env-file "${standIn}" {port} ${graph} ${paceMs}`,
			},
			judges: { command: "git --version" },
		}),
	);
}

/** The same over the settings a project has: its own panel and servers are replaced, the rest is kept. */
export function standInSettled(project: string, graph: string): void {
	const settings = join(project, "gbench.json");
	settingsWritten(
		project,
		graph,
		PACE.measured,
		existsSync(settings) ? JSON.parse(readFileSync(settings, "utf8")) : {},
	);
}

async function experimentsFilled(
	build: Build,
	scratch: string,
	longOnes: number,
): Promise<{ root: string; folder: string }> {
	const filling = Bun.spawn(
		[
			process.execPath,
			"--no-env-file",
			join(import.meta.dir, "fill-experiments.ts"),
			build.root,
			String(longOnes),
		],
		{
			env: {
				...process.env,
				TEMP: scratch,
				TMP: scratch,
				TMPDIR: scratch,
				GBENCH_HOME: join(scratch, "filling"),
			},
			stdout: "pipe",
			stderr: "pipe",
			windowsHide: true,
			timeout: FILL_LIMIT_MS,
		},
	);
	const [out, errors, exit] = await Promise.all([
		new Response(filling.stdout).text(),
		new Response(filling.stderr).text(),
		filling.exited,
	]);
	if (exit !== 0) throw new Error(`the experiments were not made: ${errors}`);
	return JSON.parse(out.trim().split("\n").at(-1) as string);
}

/** The place filled, its bench stopped. `longOnes`: past experiments worked on for days, over a minute each to make. */
export async function generatedPlace(
	build: Build,
	scratch: string,
	longOnes = 0,
): Promise<Place> {
	// its port held from the first of the minutes this takes, so that no other proof begins meanwhile
	const standInStopped = await standInServed(GRAPH);
	try {
		return await placeFilled(build, scratch, longOnes);
	} finally {
		standInStopped();
	}
}

async function placeFilled(
	build: Build,
	scratch: string,
	longOnes: number,
): Promise<Place> {
	const { root, folder: project } = await experimentsFilled(
		build,
		scratch,
		longOnes,
	);
	const place: Place = { root, home: join(root, ".graph-bench"), project };
	const shop = { replay: { shop: { requires: ["configurable.shop"] } } };
	settingsWritten(project, GRAPH, PACE.filling, shop);
	writeFileSync(
		join(project, "langgraph.json"),
		JSON.stringify({
			graphs: { shop: "./shop.ts:graph", [GRAPH]: "./desk.ts:graph" },
		}),
	);
	writeFileSync(join(project, SEED_FILE), "[]");
	writeFileSync(join(project, "desk.yaml"), experimentFile);
	git(project, "add", ".");
	git(project, "commit", "-qm", "the desk");
	const bench = await benchStarted(build, place);
	try {
		const done = async (...args: string[]) => {
			const { exit, text } = await bench.command(...args);
			if (exit !== 0)
				throw new Error(`gbench ${args.join(" ")}: exit ${exit}: ${text}`);
			return text;
		};
		await done("attach", `http://localhost:${STAND_IN_PORT}`);
		const exp = /exp:(\d+) opened/.exec(
			await done("start", "desk.yaml", "--beside"),
		)?.[1];
		if (!exp) throw new Error("the desk's experiment did not open");
		for (let ran = 0; ran < RUNS; ran += RUNS_AT_ONCE)
			await Promise.all(
				Array.from({ length: RUNS_AT_ONCE }, () =>
					done("run", GRAPH, "--input", QUESTION, "--seed", SEED_FILE),
				),
			);
		await done(
			"case",
			...caseNames.map((name, at) => `${name}=${GRAPH}/r${at + 1}`),
			"--exp",
			exp,
		);
		await done("lab", `${GRAPH}/r1/0001`, "--as", "desk-reply");
	} finally {
		await bench.stop();
	}
	settingsWritten(project, GRAPH, PACE.measured, shop);
	return place;
}
