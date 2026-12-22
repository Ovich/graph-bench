import { expect, test } from "bun:test";
import type { CaptureState } from "../capture";
import { type DoctorReport, doctorText, keylessLinesOf, oncePerNews } from ".";
import { CALLS_CAPTURED_LINE, CALLS_NOT_SEEN_LINE } from "./consts";

const reportWith = (capture: CaptureState | undefined): DoctorReport => ({
	servers: [
		{
			finding: {
				kind: "unreachable",
				asked: "http://localhost:2024",
				tried: [],
				why: "refused",
			} as never,
			alsoServes: [],
			gone: [],
			...(capture ? { capture } : {}),
		},
	],
	auth: "auth: none",
	prices: "prices: table",
	instance: null,
	langgraphConfig: null,
	captureWriters: [],
	anyServerDown: false,
	next: [],
});

test("in the pre-call state (hook loaded, no call yet) doctor prints the capture line and never the outside-LangChain line", () => {
	const text = doctorText(reportWith({ kind: "loaded" }));
	expect(text).toContain("capture on · no graph call since it started");
	expect(text).not.toContain("outside LangChain");
	expect(text).not.toContain(CALLS_NOT_SEEN_LINE);
	expect(text).not.toContain(CALLS_CAPTURED_LINE);
});

test("an active hook says its calls are captured, and no hook tells the stream's limit", () => {
	expect(doctorText(reportWith({ kind: "active" }))).toContain(
		CALLS_CAPTURED_LINE,
	);
	expect(doctorText(reportWith({ kind: "off" }))).toContain(
		CALLS_NOT_SEEN_LINE,
	);
});

test("T125: 2024 checked on both loopbacks, each meeting nothing at the same three addresses, is said once; another finding stays", () => {
	const unreachable = (asked: string, tried: string[]) => ({
		finding: { kind: "unreachable", asked, tried, why: "refused" } as never,
		alsoServes: [],
		gone: [],
	});
	const both = [
		unreachable("http://127.0.0.1:2024", [
			"http://127.0.0.1:2024",
			"http://localhost:2024",
			"http://[::1]:2024",
		]),
		unreachable("http://[::1]:2024", [
			"http://[::1]:2024",
			"http://localhost:2024",
			"http://127.0.0.1:2024",
		]),
		unreachable("http://127.0.0.1:2025", ["http://127.0.0.1:2025"]),
	];
	expect(
		oncePerNews(both).map(
			({ finding }) => (finding as { asked: string }).asked,
		),
	).toEqual(["http://127.0.0.1:2024", "http://127.0.0.1:2025"]);
});

test("C3 #10: a graph whose newest run failed on its server's missing key is named under that server", () => {
	const failures = [
		{
			graphId: "agent",
			url: "http://localhost:2024",
			error: "Error: Anthropic API key not found",
		},
		{ graphId: "other", url: "http://localhost:2024", error: "boom" },
		{
			graphId: "far",
			url: "http://localhost:2025",
			error: "Error: Anthropic API key not found",
		},
	];
	const lines = keylessLinesOf(failures, "http://localhost:2024");
	expect(lines).toEqual([
		"  agent: its newest run failed: the graph's server has no ANTHROPIC_API_KEY: the person puts it in the project's .env (or that server's environment) and restarts the server; the agent never handles a key",
	]);
	const report = reportWith(undefined);
	const servers = report.servers.map((server) => ({
		...server,
		keyless: lines,
	}));
	expect(doctorText({ ...report, servers })).toContain(lines[0] as string);
});
