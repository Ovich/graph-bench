// U12: a run the bench did not start (another client on the same server): is it seen through the runs and threads
// API, and how soon? Per server (js-graph, py-graph examples; the stub answers slowly so the run lasts ~2 s): the
// "bench" polls POST /threads/search (newest first) every POLL_MS; "another client" creates a thread and starts a run.
// Measured from the other client's run-create answer: when the bench first sees the thread busy, when it lists the
// run (GET /threads/<id>/runs) running, and when it sees the thread idle again. Free: stub only.
// usage: bun probes/u12/probe.mjs [js|py]...
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { MESSAGE_INPUT, getJson, postJson, startServer, startStub, stopAll, wait } from "../lib/served-graph-stack.mjs";

const STUB = 4112;
const POLL_MS = 50;
const LIMIT_MS = 20_000;
const TARGETS = { js: 2024, py: 2025 };
const dir = `${import.meta.dir}/captures`;
mkdirSync(dir, { recursive: true });

/** Polls as the bench would, knowing nothing of the run, until the other client's thread is idle again. */
async function benchWatch(url, isTheirs, createdAt) {
	const seen = { busyAfterMs: null, runListedAfterMs: null, runStatusFirstSeen: null, idleAfterMs: null, searchOrder: null };
	const startedAt = Date.now();
	while (Date.now() - startedAt < LIMIT_MS) {
		const threads = await postJson(`${url}/threads/search`, { limit: 10, sort_by: "updated_at", sort_order: "desc" });
		const theirs = threads.find((t) => isTheirs(t.thread_id));
		if (theirs && createdAt() !== null) {
			const since = Date.now() - createdAt();
			if (theirs.status === "busy" && seen.busyAfterMs === null) {
				seen.busyAfterMs = since;
				seen.searchOrder = threads.findIndex((t) => t.thread_id === theirs.thread_id);
			}
			if (seen.runListedAfterMs === null) {
				const runs = await getJson(`${url}/threads/${theirs.thread_id}/runs`);
				if (runs.status === 200 && runs.body.length) {
					seen.runListedAfterMs = Date.now() - createdAt();
					seen.runStatusFirstSeen = runs.body[0].status;
				}
			}
			if (theirs.status === "idle" && seen.busyAfterMs !== null) {
				seen.idleAfterMs = since;
				return seen;
			}
		}
		await wait(POLL_MS);
	}
	return seen;
}

// a run of some targets keeps what an earlier run wrote for the others
const summary = existsSync(`${dir}/summary.json`) ? JSON.parse(readFileSync(`${dir}/summary.json`, "utf8")) : {};
try {
	await startStub(STUB, dir, { env: { STUB_FIRST_MS: "1500", STUB_TOKEN_MS: "100" } });
	for (const [language, port] of Object.entries(TARGETS).filter(([t]) => process.argv.length < 3 || process.argv.slice(2).includes(t))) {
		const server = await startServer(language, port, { stubPort: STUB, log: `${dir}/${language}-server.log` });
		try {
			let theirThreadId = null;
			let theirCreatedAt = null;
			const watching = benchWatch(server.url, (id) => id === theirThreadId, () => theirCreatedAt);
			const thread = await postJson(`${server.url}/threads`, {});
			theirThreadId = thread.thread_id;
			const run = await postJson(`${server.url}/threads/${thread.thread_id}/runs`, { assistant_id: "agent", input: MESSAGE_INPUT });
			theirCreatedAt = Date.now();
			const seen = await watching;
			const finished = await getJson(`${server.url}/threads/${thread.thread_id}/runs/${run.run_id}`);
			summary[language] = { pollMs: POLL_MS, ...seen, runStatusAtEnd: finished.body?.status, runCreatedBy: finished.body?.metadata ?? null };
		} finally {
			server.stop();
		}
	}
} finally {
	stopAll();
}
writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 1));
process.exit(0); // an open socket to a stopped server would otherwise keep the probe alive
