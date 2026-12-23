// `GET /api/state` on a store the size and shape of the field project's (field-019#D19, US13): skipped unless GBENCH_SLOW=1, it
// builds the fixture (tools/dev-field/field-sized-store.ts) and holds the first poll (cold: nothing kept yet) under 1 s and
// the median of the next ones (warm) under 200 ms.
import { expect, test } from "bun:test";
import { rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { Cache } from "../cache";
import { Records } from "../records";
import { experimentsOverviewResponse } from "./experiments-route";
import {
	activityResponse,
	cacheResponse,
	callsResponse,
	clientResponse,
	costResponse,
	recordingsResponse,
	runDetailResponse,
	runsResponse,
	stateOf,
	stateViewResponse,
	storeResponse,
} from "./read-api";
import type { InstanceContext } from "./verb-routes";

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

const CLIENT_FIXTURE_SCRIPT = join(
	import.meta.dir,
	"..",
	"..",
	"..",
	"..",
	"tools",
	"dev-field",
	"client-sized-store.ts",
);

/**
 * P-2: each route's bound on the first client's shape (tools/dev-field/client-sized-store.ts), about 3× what it took there
 * on 2026-12-23 and far under what it took before (10 to 76 s on the client's own records): `first`, the first read after a
 * start, the project's calls read ahead; `poll`, the median of the reads after a write elsewhere in the records.
 */
const CLIENT_ROUTE_BOUNDS_MS: Record<string, { first: number; poll: number }> =
	{
		state: { first: 800, poll: 300 },
		experiments: { first: 700, poll: 550 },
		"activity since=0": { first: 100, poll: 100 },
		recordings: { first: 100, poll: 100 },
		"runs of a recording": { first: 150, poll: 150 },
		"run detail": { first: 100, poll: 100 },
		calls: { first: 200, poll: 100 },
		cache: { first: 100, poll: 100 },
		cost: { first: 100, poll: 100 },
		client: { first: 100, poll: 100 },
		store: { first: 100, poll: 100 },
		"state view": { first: 100, poll: 100 },
	};

/** P-2: the heap a start's reads of every route leave (about 3× the fixture's on 2026-12-23), and what polls may add. */
const HEAP_AFTER_FIRST_MOST_MB = 300;
const HEAP_GROWTH_OVER_POLLS_MOST_MB = 64;
const MEMORY_POLLS = 10;

/** The heap in use once collected, in MB. */
const heapMegabytes = (): number => {
	Bun.gc(true);
	return process.memoryUsage().heapUsed / 1_000_000;
};

test.skipIf(process.env.GBENCH_SLOW !== "1")(
	"P-2: on a store the first client's shape, every page route answers its first read and its polls within its bound",
	async () => {
		const built = Bun.spawnSync(["bun", CLIENT_FIXTURE_SCRIPT], {
			windowsHide: true,
		});
		if (built.exitCode !== 0) throw new Error(built.stderr.toString());
		const { home, folder, opened } = JSON.parse(built.stdout.toString()) as {
			home: string;
			folder: string;
			opened: { graphId: string; name: string };
		};
		// the first start after an upgrade prices the cap's runs once and keeps them: this test is every start after it
		const upgraded = Records.open(folder, { home, clock: () => new Date() });
		stateOf({
			records: upgraded,
			discovery: { assistantOf: () => undefined },
			instance: { port: 0, startedAt: "", version: "" },
		});
		upgraded.close();
		const records = Records.open(folder, { home, clock: () => new Date() });
		try {
			await Cache.readAhead({ records });
			const [recording] = (await recordingsResponse(records).json()) as {
				id: number;
			}[];
			const runParams = { graphId: opened.graphId, run: opened.name };
			const routes: Record<string, () => Response | unknown> = {
				state: () =>
					stateOf({
						records,
						discovery: { assistantOf: () => undefined },
						instance: { port: 0, startedAt: "", version: "" },
					}),
				experiments: () => experimentsOverviewResponse(records),
				"activity since=0": () =>
					activityResponse(
						{ records } as InstanceContext,
						new URL("http://bench/api/activity?since=0"),
					),
				recordings: () => recordingsResponse(records),
				"runs of a recording": () =>
					runsResponse(
						records,
						new URL(`http://bench/api/runs?recording=${recording?.id}`),
					),
				"run detail": () =>
					runDetailResponse(records, opened.graphId, opened.name),
				calls: () => callsResponse(records, runParams),
				cache: () =>
					cacheResponse(records, runParams, new URL("http://bench/")),
				cost: () => costResponse(records, runParams),
				client: () => clientResponse(records, runParams),
				store: () => storeResponse(records, runParams),
				"state view": () => stateViewResponse(records, runParams),
			};
			const timed = async (read: () => Response | unknown) => {
				const started = performance.now();
				const answer = read();
				if (answer instanceof Response) {
					expect(answer.ok).toBe(true);
					await answer.text();
				}
				return performance.now() - started;
			};
			const over: string[] = [];
			for (const [route, read] of Object.entries(routes)) {
				const first = await timed(read);
				const polls: number[] = [];
				for (let poll = 0; poll < POLLS_MEASURED; poll++) {
					records.meta.set("client-sized poll", String(poll));
					polls.push(await timed(read));
				}
				const bound = CLIENT_ROUTE_BOUNDS_MS[route] ?? { first: 0, poll: 0 };
				console.log(
					`${route}: first ${Math.round(first)} ms, poll median ${Math.round(median(polls))} ms`,
				);
				if (first > bound.first || median(polls) > bound.poll)
					over.push(
						`${route} ${Math.round(first)}/${Math.round(median(polls))} ms`,
					);
			}
			expect(over).toEqual([]);
			// what the reads keep stays bounded: polls after writes, every route each time, leave the heap where it was
			const heapAfterFirst = heapMegabytes();
			for (let poll = 0; poll < MEMORY_POLLS; poll++) {
				records.meta.set("client-sized memory poll", String(poll));
				for (const read of Object.values(routes)) await timed(read);
			}
			const heapAfterPolls = heapMegabytes();
			console.log(
				`heap after the first reads ${Math.round(heapAfterFirst)} MB, after ${MEMORY_POLLS} polls ${Math.round(heapAfterPolls)} MB`,
			);
			expect(heapAfterFirst).toBeLessThan(HEAP_AFTER_FIRST_MOST_MB);
			expect(heapAfterPolls - heapAfterFirst).toBeLessThan(
				HEAP_GROWTH_OVER_POLLS_MOST_MB,
			);
		} finally {
			records.close();
			rmSync(home, { recursive: true, force: true });
		}
	},
	BUILD_AND_MEASURE_LIMIT_MS,
);
