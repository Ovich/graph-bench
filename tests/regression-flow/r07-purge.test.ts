// C1 checklist step 7: purge in every form on the JS example's runs (the stand-in, $0): a run, a thread, a graph,
// --older-than, --versions, --all; a blank thread refused; the store's tables empty after --all and recording still on;
// --stop leaves the app's server answering. `projects` shows the size split. `exp:<n>` needs an ended experiment: step 4's.
import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { regressionSession, STEP_LIMIT_MS } from "./regression-session";

const url = process.env.GBENCH_EXAMPLE_JS;
const skipped = !process.env.GBENCH_STUB
	? "GBENCH_STUB unset"
	: !url
		? "GBENCH_EXAMPLE_JS unset"
		: undefined;
const session = regressionSession();
afterAll(() => session.stop(), STEP_LIMIT_MS);

/** The rows of the store's tables in every project home of the session. */
function storeRows(): number {
	const projects = join(session.home, "projects");
	let rows = 0;
	for (const key of readdirSync(projects)) {
		const database = new Database(join(projects, key, "records.sqlite"), {
			readonly: true,
		});
		for (const table of ["entries", "store_ops", "snapshots", "items"])
			rows += (
				database.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
					n: number;
				}
			).n;
		database.close();
	}
	return rows;
}

test.skipIf(skipped !== undefined)(
	skipped
		? `step 7: skipped, ${skipped}`
		: "step 7: every purge form, as the checklist walks them",
	async () => {
		const { gbench } = session;
		expect((await gbench("attach", url as string)).code).toBe(0);
		expect((await gbench("record", "on", "--ok", "yes, record it")).code).toBe(
			0,
		);
		// a graph's second paid run goes within a cap (CLI decision 2): the stand-in's, $0
		expect(
			(await gbench("budget", "1", "--ok", "yes, up to $1 on the stand-in"))
				.code,
		).toBe(0);
		const run = async () => {
			const ran = await gbench(
				"run",
				"agent_js",
				"--input-file",
				session.agentInput(),
				"--ok",
				"the stand-in, nothing paid",
			);
			expect(ran.code, ran.out).toBe(0);
			return /^agent_js\/(r\d+)/m.exec(ran.out)?.[1] as string;
		};
		const first = await run();
		await run();
		const sized = await gbench("projects");
		expect(sized.code).toBe(0);
		expect(sized.out).toMatch(/records/);
		expect((await gbench("purge", `agent_js/${first}`)).code).toBe(0);
		const shown = await gbench("show", "agent_js/@last");
		const thread = /thread[: ]+([0-9a-f-]{36})/i.exec(shown.out)?.[1];
		expect(thread).toBeDefined();
		expect((await gbench("purge", `agent_js/thread:${thread}`)).code).toBe(0);
		expect((await gbench("purge", "agent_js/thread:")).code).toBe(2);
		await run();
		expect((await gbench("purge", "agent_js")).code).toBe(0);
		expect((await gbench("purge", "--older-than", "1w")).code).toBe(0);
		expect((await gbench("purge", "--versions")).code).toBe(0);
		await run();
		const all = await gbench("purge", "--all", "--ok", "yes, purge it all");
		expect(all.code).toBe(0);
		expect(storeRows()).toBe(0);
		expect((await gbench("record")).out).toMatch(/^recording on /m);
		expect((await gbench("--stop")).code).toBe(0);
		expect((await fetch(`${url}/ok`)).ok).toBe(true);
	},
	STEP_LIMIT_MS,
);
