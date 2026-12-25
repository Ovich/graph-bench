// What a run's answer adds of its own: a model key refused named where it is fixed, and a busy instance told by itself.
import { expect, test } from "bun:test";
import {
	instanceBusyWords,
	instanceLagMs,
	missingKeyHint,
	refusedKeyHint,
} from "./run-verbs";

test("a model API refusing the graph server's key is named where it is fixed, never the key", () => {
	const [hint] = refusedKeyHint(
		'Error: 401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
	);
	expect(hint).toBe(
		"the model API refused the graph server's own key or access: fix it in that server's environment, then restart the server",
	);
	expect(
		refusedKeyHint("403 permission_error: not allowed on this model"),
	).toHaveLength(1);
	expect(refusedKeyHint("400 invalid_request_error: max_tokens")).toEqual([]);
	expect(refusedKeyHint("the run failed after 401 tokens")).toEqual([]);
});

test("C3 #10: a server that found no model key is named, with where the person puts it; the agent never handles it", () => {
	expect(missingKeyHint("Error: Anthropic API key not found")).toEqual([
		"hint: the graph's server has no ANTHROPIC_API_KEY: the person puts it in the project's .env (or that server's environment) and restarts the server; the agent never handles a key",
	]);
	expect(missingKeyHint("400 invalid_request_error: max_tokens")).toEqual([]);
});

test("an instance whose timers fire late is said busy, its server not blamed", async () => {
	const sample = instanceLagMs(50);
	const until = performance.now() + 1_200;
	while (performance.now() < until) {
		// the instance at work, holding its loop
	}
	expect(await sample).toBeGreaterThanOrEqual(1_000);
	expect(await instanceLagMs(10)).toBeLessThan(1_000);
	const words = instanceBusyWords("http://localhost:2024", 1_234);
	expect(words).toBe(
		"the bench's own instance is too busy to check http://localhost:2024 (a short timer fired 1.2 s late): its server may well answer",
	);
	expect(words).not.toContain("can't reach");
});
