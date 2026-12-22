// C1 checklist step 11: no key in any home. Verbs run from a shell that carries the bench's key and the examples' key;
// neither is written anywhere under the session's home afterwards.
import { afterAll, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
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

const BENCH_KEY = "sk-ant-r11-bench-key-never-written";
const APP_KEY = "sk-ant-r11-app-key-never-written";

/** Every file under `folder`, its bytes read as text. */
function filesUnder(folder: string): { path: string; text: string }[] {
	return readdirSync(folder).flatMap((name) => {
		const path = join(folder, name);
		if (statSync(path).isDirectory()) return filesUnder(path);
		return [{ path, text: readFileSync(path).toString("latin1") }];
	});
}

test.skipIf(skipped !== undefined)(
	skipped
		? `step 11: skipped, ${skipped}`
		: "step 11: a shell's keys are never written into the home",
	async () => {
		const keyed = {
			GBENCH_ANTHROPIC_API_KEY: BENCH_KEY,
			ANTHROPIC_API_KEY: APP_KEY,
		};
		const verb = (...args: string[]) => session.gbenchWith(keyed, args);
		expect((await verb("attach", url as string)).code).toBe(0);
		expect((await verb("record", "on", "--ok", "yes")).code).toBe(0);
		const ran = await verb(
			"run",
			"agent_js",
			"--input-file",
			session.agentInput(),
			"--ok",
			"the stand-in, nothing paid",
		);
		expect(ran.code, ran.out).toBe(0);
		await verb("show", "agent_js/@last");
		await verb("doctor");
		await verb();
		await session.stop();
		const holding = filesUnder(session.home)
			.filter(({ text }) => text.includes(BENCH_KEY) || text.includes(APP_KEY))
			.map(({ path }) => path);
		expect(holding).toEqual([]);
	},
	STEP_LIMIT_MS,
);
