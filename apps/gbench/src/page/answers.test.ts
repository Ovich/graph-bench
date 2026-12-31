// What a routes file of the page answers with: the records read by who can't write them, the checkout the bench last worked
// in, and 503 while another program holds the file.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BenchNow, Records } from "../records";
import { openReader, type RecordsReader } from "../records/reader";
import { answersFrom } from "./answers";

const closes: (() => void)[] = [];
afterEach(() => {
	for (const close of closes.splice(0).reverse()) close();
});

function opened() {
	const folder = mkdtempSync(join(tmpdir(), "gbench-answers-"));
	const records = Records.open(folder, {
		home: join(folder, "home"),
		clock: () => new Date(),
	});
	const reader = openReader(
		join(records.project.recordsFolder, "records.sqlite"),
		{ checkout: folder, project: folder },
		{ isBenchUp: true },
	) as RecordsReader;
	closes.push(
		() => records.close(),
		() => reader.close(),
	);
	return { records, answers: answersFrom(reader) };
}

/** What a route answers, its request's time limit lifted as the server's is. */
const asked = async (
	route: (request: Request, server: Bun.Server<undefined>) => Promise<Response>,
) => {
	const lifted: number[] = [];
	const server = {
		timeout: (_: Request, seconds: number) => lifted.push(seconds),
	} as unknown as Bun.Server<undefined>;
	const response = await route(new Request("http://localhost/api/x"), server);
	expect(lifted).toEqual([0]);
	return { status: response.status, text: await response.text() };
};

test("the project's files are those of the checkout the bench last worked in", async () => {
	const { records, answers } = opened();
	const route = answers.forPage(
		() =>
			new Response(
				`${answers.records.project.folder} ${answers.records.project.name}`,
			),
	);
	const { folder, name } = records.project;
	expect((await asked(route)).text).toBe(`${folder} ${name}`);
	records.now.keepBench({
		folder: "/work/beside",
		project: { folder: "/work/beside", name: "shop" },
	} as BenchNow);
	expect((await asked(route)).text).toBe("/work/beside shop");
});

test("the records locked by another program: 503, asked again; any other fault is thrown", async () => {
	const { answers } = opened();
	const failing = (error: Error) =>
		answers.forPage(() => {
			throw error;
		});
	const busy = Object.assign(new Error("database is locked"), {
		code: "SQLITE_BUSY",
	});
	expect((await asked(failing(busy))).status).toBe(503);
	expect(asked(failing(new Error("a bug")))).rejects.toThrow("a bug");
});

test("a run is asked of the records as they are; a replay nobody has is 404", async () => {
	const { answers } = opened();
	const named = async (run: string) => {
		const answer = await answers.withRun(
			run,
			(records, name) => new Response(`${records === answers.records} ${name}`),
		);
		return [answer.status, await answer.text()];
	};
	expect(await named("turn/5")).toEqual([200, "true turn/5"]);
	const [status, text] = await named("exp:1~hello~v1~1");
	expect([status, text]).toEqual([404, "no replay exp:1/hello/v1/1"]);
});
