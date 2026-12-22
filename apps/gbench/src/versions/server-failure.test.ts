// V1-51: a run failed on a bench server says its log's first error, and the environment's rule where a key was missing.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	benchServersEnvironmentHint,
	serverFailureLines,
} from "./server-failure";

const root = mkdtempSync(join(tmpdir(), "gbench-server-failure-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function logOf(name: string, text: string): string {
	const log = join(root, name);
	writeFileSync(
		log,
		`# 2026-12-22T10:00:00.000Z npx @langchain/langgraph-cli dev\n${text}`,
	);
	return log;
}

test("a JS server's missing key: its line, coloured or not, and the rule", async () => {
	const log = logOf(
		"js.log",
		"\u001b[32minfo\u001b[39m: Server running\n\u001b[31merror\u001b[39m: Error: Anthropic API key not found\n    at new ChatAnthropic\n",
	);
	expect(await serverFailureLines(log, "run failed")).toEqual([
		"  its server's log says: error: Error: Anthropic API key not found",
		benchServersEnvironmentHint("ANTHROPIC_API_KEY"),
	]);
});

test("a Python server's KeyError of a variable, after an earlier unrelated error line, is the one said", async () => {
	const log = logOf(
		"py.log",
		"WARNING: tracing error ignored\nTraceback (most recent call last):\nKeyError: 'OPENAI_API_KEY'\n",
	);
	expect(await serverFailureLines(log, "KeyError")).toEqual([
		"  its server's log says: KeyError: 'OPENAI_API_KEY'",
		benchServersEnvironmentHint("OPENAI_API_KEY"),
	]);
});

test("another error: its first line, no rule; one the failure already says is not said twice", async () => {
	const log = logOf(
		"other.log",
		"ready\nTypeError: x is not a function\nError: later\n",
	);
	expect(await serverFailureLines(log, "run failed")).toEqual([
		"  its server's log says: TypeError: x is not a function",
	]);
	expect(
		await serverFailureLines(log, "TypeError: x is not a function"),
	).toEqual([]);
});

test("the stream's own words of a missing key give the rule without a log", async () => {
	expect(
		await serverFailureLines(
			undefined,
			"Error: The OPENAI_API_KEY environment variable is missing or empty",
		),
	).toEqual([benchServersEnvironmentHint("OPENAI_API_KEY")]);
	expect(await serverFailureLines(join(root, "none.log"), "boom")).toEqual([]);
});

test("the session's words: the variable named and the three ways to give it, the key said in words named by its provider", async () => {
	const [line] = await serverFailureLines(
		undefined,
		"GraphValueError: Anthropic API key not found",
	);
	expect(line).toStartWith(
		"hint: ANTHROPIC_API_KEY is not in the bench's server's environment",
	);
	for (const way of [
		"in that env file",
		'{"versions": {"copy": [".env"]}}',
		"in the shell gbench runs in",
	])
		expect(line).toContain(way);
	expect(
		await serverFailureLines(undefined, "Error: credentials missing"),
	).toEqual([benchServersEnvironmentHint("the key it lacked")]);
});
