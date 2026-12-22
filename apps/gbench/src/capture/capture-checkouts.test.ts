// `gbench capture` in a monorepo over several checkouts: the server found below the project's folder, one checkout's
// env file written and no other's, and `off` giving it back byte for byte.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, scratchRepository } from "../lib/git-fixture";
import { Project } from "../project";
import { Records } from "../records";
import { captureFolderOf } from "./hook-location";
import { Capture, type CaptureServices } from "./index";

const CONFIG = (graph: string) =>
	JSON.stringify({
		node_version: "22",
		graphs: { [graph]: "./g.ts:graph" },
		env: ".env",
	});

/** gbench.json at the root, the server in packages/graph; `more` adds others. */
function project(more: Record<string, string> = {}) {
	const { scratch, main, worktree } = scratchRepository();
	writeFileSync(join(main, "gbench.json"), "{}");
	for (const [folder, graph] of Object.entries({
		"packages/graph": "agent",
		...more,
	})) {
		mkdirSync(join(main, folder), { recursive: true });
		writeFileSync(join(main, folder, "langgraph.json"), CONFIG(graph));
	}
	git(main, "add", ".");
	git(main, "commit", "-qm", "servers");
	const hook = {
		nodeFile: join(
			scratch,
			".graph-bench",
			"capture",
			"9.9.9",
			"node",
			"capture.mjs",
		),
		pythonFolder: join(scratch, "python"),
	};
	const services: CaptureServices = {
		variables: {},
		home: scratch,
		hookPaths: () => hook,
		environmentOf: () => undefined,
		saysYes: async () => false,
		installHook: () => hook,
		selfTest: async () => ({ kind: "held", record: "" }),
	};
	const capture = (folder: string, from: string, ...args: string[]) =>
		Capture.answer(
			{ folder, from, address: "gbench://p", args, flags: { ok: "yes" } },
			services,
		);
	return { scratch, main, worktree, capture };
}

test("gbench.json at the root, the server in a package: found from the package, from the root and from a sibling", async () => {
	const { main, capture } = project();
	const server = join(main, "packages", "graph");
	mkdirSync(join(main, "docs"));
	for (const from of [server, main, join(main, "docs")]) {
		const status = await capture(main, from);
		expect(status.text).toContain(
			`capture: off (js, ${join(server, "langgraph.json")})`,
		);
		expect(status.text).not.toContain("project: app");
	}
	expect(Project.isApp(main)).toBe(false);
	expect(Project.startCommand(Project.find(main) as never, main)).toStartWith(
		"cd ",
	);
});

test("several servers: the one the command runs in, else the attached one's, else each is named", async () => {
	const { scratch, main, capture } = project({ "packages/other": "other" });
	const refused = await capture(main, main, "on");
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain(join("packages", "graph"));
	expect(refused.text).toContain(join("packages", "other"));
	for (const name of ["graph", "other"])
		expect(existsSync(join(main, "packages", name, ".env"))).toBe(false);
	const other = join(main, "packages", "other");
	expect((await capture(main, other)).text).toContain(
		join(other, "langgraph.json"),
	);
	const records = Records.open(main, {
		home: scratch,
		clock: () => new Date(),
	});
	records.graphs.upsert({
		graphId: "other",
		url: "http://x",
		language: "js",
		state: "up",
	});
	records.close();
	expect((await capture(main, main)).text).toContain(
		join(other, "langgraph.json"),
	);
	// several is no app either, and a worktree kept inside the repository is another checkout's
	expect(Project.isApp(main)).toBe(false);
});

test("a nested worktree, node_modules and a folder outside git are not searched", () => {
	const { scratch, main } = project();
	git(main, "worktree", "add", "-q", "-b", "in", join(main, "wt", "in"));
	mkdirSync(join(main, "node_modules", "x"), { recursive: true });
	writeFileSync(join(main, "node_modules", "x", "langgraph.json"), CONFIG("x"));
	expect(Project.find(main)?.folder).toBe(join(main, "packages", "graph"));
	expect(Project.find(scratch)).toBeNull();
	expect(Project.isApp(scratch)).toBe(true);
});

test("on in one checkout writes its env file alone; off gives it back byte for byte", async () => {
	const { scratch, main, worktree, capture } = project();
	const [one, two] = [worktree("one"), worktree("two")];
	const envOf = (folder: string) => join(folder, "packages", "graph", ".env");
	const text = {
		[main]: 'A=1\r\nNODE_OPTIONS="--import ./hooks/register.mjs"\r\nB=2',
		[one]: "# keep\nNODE_OPTIONS=\nA=1  \n\n",
		[two]: "A=2\n",
	};
	for (const [folder, held] of Object.entries(text))
		writeFileSync(envOf(folder), held);
	const read = (folder: string) => readFileSync(envOf(folder), "utf8");
	const on = await capture(one, join(one, "packages", "graph"), "on");
	expect(on.exit).toBe(0);
	expect(read(one)).toContain(
		`GBENCH_CAPTURE_DIR=${captureFolderOf(one, scratch)}`,
	);
	expect([read(main), read(two)]).toEqual([text[main], text[two]] as string[]);
	expect((await capture(one, one)).text).toContain("capture: on");
	expect((await capture(two, two)).text).toContain("capture: off");
	await capture(main, main, "on");
	// T15b: every checkout's hook writes in the project's one folder
	expect(captureFolderOf(main, scratch)).toBe(captureFolderOf(one, scratch));
	// off in one leaves the other on
	await capture(one, one, "off");
	expect(read(one)).toBe(text[one] as string);
	expect((await capture(main, main)).text).toContain("capture: on");
	await capture(main, main, "off");
	expect(read(main)).toBe(text[main] as string);
});

test("off restores every shape of an env file, and takes away one that on made", async () => {
	const { main, capture } = project();
	const env = join(main, "packages", "graph", ".env");
	const shapes = [
		"",
		"A=1\n",
		"A=1",
		"A=1\n\n",
		"A=1\r\nB=2\r\n",
		"A=1\r\nB=2",
		"A=1\r\nB=2\nC=3\r\n",
		"NODE_OPTIONS=--trace-warnings\nA=1\n",
		"export NODE_OPTIONS = --trace-warnings  \nA=1\n",
		"NODE_OPTIONS=\nA=1\n",
		"A=1\nNODE_OPTIONS=",
		"# NODE_OPTIONS=x\n  \nA=1 # c\n",
	];
	for (const shape of shapes) {
		writeFileSync(env, shape);
		// twice: a second on changes nothing more
		for (let times = 0; times < 2; times++) await capture(main, main, "on");
		expect((await capture(main, main)).text).toContain("capture: on");
		await capture(main, main, "off");
		expect(readFileSync(env, "utf8")).toBe(shape);
	}
	(await import("node:fs")).rmSync(env);
	await capture(main, main, "on");
	expect(existsSync(env)).toBe(true);
	await capture(main, main, "off");
	expect(existsSync(env)).toBe(false);
});
