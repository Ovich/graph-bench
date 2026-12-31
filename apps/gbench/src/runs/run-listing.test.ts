// T127: the run picker's rows say what the run's header and the CLI say. Its call count is the run's own, the calls of
// the invocations nested in it included (V2-7); a nested run's origin is its outermost run's, where it is nested named
// (V2-6).
import { expect, test } from "bun:test";
import { CallReading } from "../calls/reading";
import { runsResponse } from "../instance/read-api";
import { nestedProject } from "./nested-run.fixture";

test("a root run whose only call a nested graph made lists that call, as its header counts it", () => {
	const { records } = nestedProject();
	const root = records.runs.ofRunId("e1");
	expect(root?.graphId).toBe("intake");
	const header = CallReading.summary({ records }, root as never).calls;
	expect(header).toBe(1);
	const listed = records.runs
		.listings({ graphId: "intake", limit: 10 })
		.find((each) => each.name === root?.name);
	expect(listed?.calls).toBe(header);
});

test("a nested run's listing and summary carry the run it is nested in and the outermost run's origin", async () => {
	const { records } = nestedProject();
	const nested = {
		graphId: "intake",
		name: "r1",
		startedBy: "app",
		byBench: false,
	};
	const recording = records.recordings.current()?.id;
	for (const asked of ["/api/runs", `/api/runs?recording=${recording}`]) {
		const listed = (await runsResponse(
			records,
			new URL(`http://localhost${asked}`),
		).json()) as { graphId: string; nestedIn?: object }[];
		expect(listed.map((run) => [run.graphId, run.nestedIn])).toEqual([
			["profile_reading", nested],
			["intake", undefined],
		]);
	}
});
