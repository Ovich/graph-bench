// C1 checklist step 10: every `next:` line a verb prints runs as printed: never refused (exit 2) for its own words.
// Lines that fill nothing (`<…>`) are run; `--stop` and `purge` lines are said, not run, as they end the walk.
import { afterAll, expect, test } from "bun:test";
import {
	nextLinesOf,
	regressionSession,
	STEP_LIMIT_MS,
	wordsOf,
} from "./regression-session";

const url = process.env.GBENCH_EXAMPLE_JS;
const skipped = !process.env.GBENCH_STUB
	? "GBENCH_STUB unset"
	: !url
		? "GBENCH_EXAMPLE_JS unset"
		: undefined;
const session = regressionSession();
afterAll(() => session.stop(), STEP_LIMIT_MS);

const ENDS_THE_WALK = /^gbench (--stop|purge|record off|capture (on|off))\b/;

test.skipIf(skipped !== undefined)(
	skipped
		? `step 10: skipped, ${skipped}`
		: "step 10: the next: lines of the CLI walk's verbs each run as printed",
	async () => {
		const { gbench } = session;
		const said = [
			await gbench("attach", url as string),
			await gbench("record", "on", "--ok", "yes"),
			await gbench(
				"run",
				"agent_js",
				"--input-file",
				session.agentInput(),
				"--ok",
				"the stand-in, nothing paid",
			),
			await gbench("show", "agent_js/@last"),
			await gbench("record"),
			await gbench("doctor"),
			await gbench(),
		];
		const lines = [
			...new Set(said.flatMap(({ out }) => nextLinesOf(out))),
		].filter((line) => !ENDS_THE_WALK.test(line));
		expect(lines.length).toBeGreaterThan(0);
		const refused: string[] = [];
		for (const line of lines) {
			const ran = await gbench(...wordsOf(line).slice(1));
			if (ran.code === 2) refused.push(`${line}\n${ran.out}`);
		}
		expect(refused).toEqual([]);
	},
	STEP_LIMIT_MS,
);
