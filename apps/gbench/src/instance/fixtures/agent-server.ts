// An Agent Server in miniature for the tests of several checkouts: one graph, runs that end at once or when told, and a
// count of the runs it was sent, which says whose server a `gbench run` reached.
interface FakeRun {
	run_id: string;
	thread_id: string;
	status: "running" | "success";
	metadata: Record<string, unknown>;
}

export function serveAgent(
	graphId: string,
	options: { holds?: boolean; port?: number } = {},
) {
	const runs: FakeRun[] = [];
	/** A server at work on a heavy run: its liveness answers late. */
	let isBusy = false;
	const threads = new Map<string, string>();
	let release = () => {};
	const released = new Promise<void>((done) => {
		release = done;
	});
	const now = () => new Date().toISOString();
	const threadOf = (id: string) => ({
		thread_id: id,
		status: runs.some((run) => run.thread_id === id && run.status === "running")
			? "busy"
			: "idle",
		created_at: threads.get(id) ?? now(),
		updated_at: now(),
		metadata: { graph_id: graphId },
		values: {},
	});
	const runOf = (run: FakeRun) => ({
		...run,
		assistant_id: "a1",
		created_at: now(),
		updated_at: now(),
	});
	const streamed = (run: FakeRun) => {
		const part = (event: string, data: unknown) =>
			new TextEncoder().encode(
				`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
			);
		return new Response(
			new ReadableStream({
				async start(controller) {
					controller.enqueue(part("metadata", { run_id: run.run_id }));
					if (options.holds) await released;
					run.status = "success";
					controller.enqueue(part("values", { done: true }));
					controller.close();
				},
			}),
			{ headers: { "content-type": "text/event-stream" } },
		);
	};
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: options.port ?? 0,
		idleTimeout: 0,
		async fetch(request) {
			const [, area, id = "", under, runId] = new URL(
				request.url,
			).pathname.split("/");
			const body = (await request.json().catch(() => ({}))) as {
				metadata?: Record<string, unknown>;
			};
			if (area === "ok") {
				if (isBusy) await Bun.sleep(3_000);
				return Response.json({ ok: true });
			}
			if (area === "info")
				return Response.json({ langgraph_js_version: "0.0.0" });
			if (area === "assistants")
				return Response.json(
					id === "search"
						? [{ graph_id: graphId, assistant_id: "a1" }]
						: under === "graph"
							? { nodes: [], edges: [] }
							: { input_schema: { type: "object", properties: {} } },
				);
			if (area !== "threads") return new Response("no route", { status: 404 });
			if (id === "search")
				return Response.json([...threads.keys()].map(threadOf));
			if (!id) {
				const made = crypto.randomUUID();
				threads.set(made, now());
				return Response.json(threadOf(made));
			}
			if (!under) return Response.json(threadOf(id));
			if (under === "state")
				return Response.json({
					values: { done: true },
					next: [],
					tasks: [],
					checkpoint: { thread_id: id, checkpoint_ns: "", checkpoint_id: "c1" },
					metadata: {},
					created_at: now(),
				});
			if (under === "history") return Response.json([]);
			if (runId === "stream") {
				const run: FakeRun = {
					run_id: crypto.randomUUID(),
					thread_id: id,
					status: "running",
					metadata: body.metadata ?? {},
				};
				runs.push(run);
				return streamed(run);
			}
			const onThread = runs.filter((run) => run.thread_id === id).map(runOf);
			return Response.json(
				runId ? onThread.find((run) => run.run_id === runId) : onThread,
			);
		},
	});
	return {
		url: `http://127.0.0.1:${server.port}`,
		runCount: () => runs.length,
		release,
		busy: (on: boolean) => {
			isBusy = on;
		},
		stop: () => server.stop(true),
	};
}
