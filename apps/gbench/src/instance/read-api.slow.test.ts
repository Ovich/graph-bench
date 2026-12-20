// `GET /api/state` on a store the size and shape of the field project's (field-019#D19, US13): skipped unless GBENCH_SLOW=1, it
// builds the fixture (tools/dev-field/field-sized-store.ts) and holds the first poll (cold: nothing kept yet) under 1 s and
// the median of the next ones (warm) under 200 ms.
import { expect, test } from "bun:test";
import { rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { Records } from "../records";
import { stateOf } from "./read-api";

const FIXTURE_SCRIPT = join(
	import.meta.dir,
	"..",
	"..",
	"..",
	"..",
	"tools",
	"dev-field",
	"field-sized-store.ts",
);
/** The human's gates (field-019#D21): the first poll after an instance start, and the median of those after it. */
const COLD_BUDGET_MS = 1_000;
const WARM_BUDGET_MS = 200;
const POLLS_MEASURED = 5;
const BUILD_AND_MEASURE_LIMIT_MS = 120_000;

const FIXTURE_MEGABYTES_AT_LEAST = 100;

const median = (values: number[]): number =>
	[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

test.skipIf(process.env.GBENCH_SLOW !== "1")(
	"the state poll answers the first time in under 1 s and in a median of under 200 ms, on a store the size of the field project's",
	() => {
		const built = Bun.spawnSync(["bun", FIXTURE_SCRIPT], { windowsHide: true });
		if (built.exitCode !== 0) throw new Error(built.stderr.toString());
		const { home, folder } = JSON.parse(built.stdout.toString()) as {
			home: string;
			folder: string;
		};
		const records = Records.open(folder, { home, clock: () => new Date() });
		try {
			const megabytes =
				statSync(join(records.project.recordsFolder, "records.sqlite")).size /
				1_000_000;
			expect(megabytes).toBeGreaterThan(FIXTURE_MEGABYTES_AT_LEAST);
			const poll = () => {
				const started = performance.now();
				stateOf({
					records,
					discovery: { assistantOf: () => undefined },
					instance: { port: 0, startedAt: "", version: "" },
				});
				return performance.now() - started;
			};
			const timings = Array.from({ length: POLLS_MEASURED }, poll);
			const [cold = Number.POSITIVE_INFINITY] = timings;
			console.log(
				`store ${Math.round(megabytes)} MB; state poll ms: ${timings.map((ms) => Math.round(ms)).join(", ")}; cold ${Math.round(cold)}, median ${Math.round(median(timings))}`,
			);
			expect(cold).toBeLessThan(COLD_BUDGET_MS);
			expect(median(timings)).toBeLessThan(WARM_BUDGET_MS);
		} finally {
			records.close();
			rmSync(home, { recursive: true, force: true });
		}
	},
	BUILD_AND_MEASURE_LIMIT_MS,
);
