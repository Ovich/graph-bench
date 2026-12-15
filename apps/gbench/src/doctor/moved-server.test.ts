// field-019#D15: a recorded 127.0.0.1 URL silent, the server answering on [::1]: doctor says moved, never up.
import { afterAll, expect, test } from "bun:test";
import { AgentServer } from "@graph-bench/langgraph";
import { type DoctorReport, doctorText, movedOf, type ServerFinding } from ".";

const stubs: Array<{ stop(force?: boolean): void }> = [];
afterAll(() => {
	for (const stub of stubs) stub.stop(true);
});

function stubOnLoopbackV6(port: number) {
	const stub = Bun.serve({
		hostname: "::1",
		port,
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/ok") return Response.json({ ok: true });
			if (path === "/info")
				return Response.json({ langgraph_js_version: "0.0.0" });
			if (path === "/assistants/search")
				return Response.json([{ graph_id: "agent_js", assistant_id: "a1" }]);
			return new Response("no", { status: 404 });
		},
	});
	stubs.push(stub);
	return stub;
}

test("a server recorded at 127.0.0.1 that answers on [::1] only is moved, with the attach line to run", async () => {
	const server4210 = stubOnLoopbackV6(0);
	const p4210 = server4210.port;
	const recorded = `http://127.0.0.1:${p4210}`;
	const connected = await AgentServer.connect(recorded, { timeoutMs: 1_000 });
	if (!connected.ok) throw new Error("the stub did not answer");
	const finding: ServerFinding = {
		kind: "up",
		asked: recorded,
		info: connected.info,
		graphs: await connected.graphs(),
	};
	const moved = await movedOf(finding, {}, ["agent_js"]);
	// `localhost` is tried before the literal hosts and resolves to [::1] here: the host that answered is named as it answered
	expect(moved?.recorded).toBe(recorded);
	expect(moved?.answering).toMatch(
		new RegExp(`^http://(localhost|\\[::1\\]):${p4210}$`),
	);
	const report: DoctorReport = {
		servers: [{ finding, moved, alsoServes: [], gone: [] }],
		auth: "auth: none needed",
		prices: "prices",
		instance: null,
		langgraphConfig: null,
		captureWriters: [],
		anyServerDown: true,
		next: [],
	};
	const text = doctorText(report);
	expect(text).toContain(
		`the server moved: ${recorded} silent, ${moved?.answering} answers`,
	);
	expect(text).not.toContain("up on");
});

test("a server answering on the host recorded says up on that host", () => {
	const report = {
		servers: [
			{
				finding: {
					kind: "up",
					asked: "http://localhost:2024",
					info: {
						url: "http://localhost:2024",
						language: "js",
						version: "1",
						liveness: "/ok",
					},
					graphs: [],
				},
				alsoServes: [],
				gone: [],
			},
		],
		auth: "a",
		prices: "p",
		instance: null,
		langgraphConfig: null,
		captureWriters: [],
		anyServerDown: false,
		next: [],
	} as unknown as DoctorReport;
	expect(doctorText(report)).toContain("up on localhost");
});
