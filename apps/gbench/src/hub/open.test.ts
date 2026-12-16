// Opening a project from the index (index slice #1242 §4.2): running redirects, stopped starts then redirects, gone goes
// back to the index with a note, unknown is 404, a bench that cannot start says why.
import { expect, test } from "bun:test";
import { type ActionDeps, openProject } from "./hub-actions";
import { openUrlOf } from "./hub-record";
import { forgetSizes } from "./projects";
import { testHome } from "./test-homes";

const deps = (over: Partial<ActionDeps> = {}): ActionDeps => ({
	answers: async (record) => record.pid === 111,
	start: async () => "http://localhost:47999/",
	purge: async () => {
		throw new Error("not used");
	},
	...over,
});

test("running → its page; stopped → started, then its page; gone → index note; unknown → 404", async () => {
	forgetSizes();
	const home = testHome();
	const running = home.project("alpha", { pid: 111, port: 47_201 });
	const stopped = home.project("beta", { pid: null });
	const gone = home.project("gamma", { gone: true });
	const started: string[] = [];
	const d = deps({
		start: async (folder) => {
			started.push(folder);
			return "http://localhost:47202/";
		},
	});
	expect(await openProject(home.benchHome, running.key, d)).toEqual({
		redirect: "http://localhost:47201/",
	});
	expect(await openProject(home.benchHome, stopped.key, d)).toEqual({
		redirect: "http://localhost:47202/",
	});
	expect(started).toEqual([stopped.folder]);
	expect(await openProject(home.benchHome, gone.key, d)).toEqual({
		redirect: `/?note=folder-gone:${gone.key}`,
	});
	expect(await openProject(home.benchHome, "nope", d)).toEqual({
		notFound: "no project nope",
	});
});

test("a bench that cannot start says why", async () => {
	forgetSizes();
	const home = testHome();
	const stopped = home.project("beta", { pid: null });
	const outcome = await openProject(
		home.benchHome,
		stopped.key,
		deps({
			start: async () => {
				throw new Error("this folder's instance runs graph-bench 9.9.9");
			},
		}),
	);
	expect(outcome).toEqual({
		failed: "this folder's instance runs graph-bench 9.9.9",
	});
});

test("the page line's link is the index's for that project: the key the index opens it by", () => {
	forgetSizes();
	const home = testHome();
	const project = home.project("delta", { pid: null });
	expect(openUrlOf("http://localhost:4174/", project.folder)).toBe(
		`http://localhost:4174/open/${project.key}`,
	);
});
