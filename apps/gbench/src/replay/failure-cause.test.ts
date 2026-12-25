// A replay crashed only when the version's own run raised the error: what the model's API refused, a broken connection and
// a cancelled run mean it never came back.
import { expect, test } from "bun:test";
import type { CapturedCallRecord } from "../records";
import { lostCauseOf, type RunError, rateLimitOf } from "./failure-cause";

const answered = (...statuses: (number | undefined)[]) =>
	statuses.map((status) => ({ status }) as CapturedCallRecord);
const of = (error: RunError, ...statuses: (number | undefined)[]) =>
	lostCauseOf(error, answered(...statuses))?.why;

test("what the version's own code raised, or a request the API found wrong, is its doing", () => {
	for (const error of [
		{ name: "TypeError", text: "Cannot read properties of undefined" },
		{ name: "GraphRecursionError", text: "Recursion limit of 25 reached" },
		{ name: "ValidationError", text: "draft: field required" },
		{ name: "BadRequestError", text: "400 prompt is too long" },
		{ name: "NotFoundError", text: "404 model: claude-nope" },
		{ name: "ValueError", text: "expected 512 tokens, got 700" },
		{ text: "boom" },
	])
		expect(of(error, 200), error.text).toBeUndefined();
	// the API's 400 is about what was sent
	expect(of({ name: "Error", text: "bad" }, 200, 400)).toBeUndefined();
	// a refusal it recovered from is no cause
	expect(of({ name: "TypeError", text: "x" }, 529, 200)).toBeUndefined();
});

test("the API's refusals, a broken connection and a cancelled run are not", () => {
	for (const status of [401, 403, 408, 429, 500, 529])
		expect(of({ name: "Error", text: "x" }, 200, status)).toBe(
			`the model's API answered ${status}`,
		);
	for (const [name, text] of [
		["RateLimitError", "x"],
		["OverloadedError", "x"],
		["InternalServerError", "x"],
		["ResourceExhausted", "429 Quota exceeded"],
		["ServiceUnavailable", "503 overloaded"],
		["ThrottlingException", "Too many requests"],
		["APIStatusError", "Overloaded"],
		// a tool's, though the model's own calls went well
		[
			"HTTPStatusError",
			"Server error '503 Service Unavailable' for url 'https://search.example'",
		],
		["Error", "Request failed with status code 502"],
		// what is a rate limit is outside too: one detector, isRateLimited
		["Error", "the model is at capacity"],
	] as const)
		expect(of({ name, text }, 200), `${name}: ${text}`).toBe(
			"a service was down or refused more",
		);
	for (const [name, text] of [
		["AuthenticationError", "invalid x-api-key"],
		["KeyError", "'TAVILY_API_KEY'"],
		["Error", "OPENAI_API_KEY is not set"],
	] as const)
		expect(of({ name, text }, 200), `${name}: ${text}`).toBe(
			"a key is missing or refused",
		);
	for (const error of [
		{ name: "APIConnectionError", text: "Connection error." },
		{ name: "APITimeoutError", text: "Request timed out." },
		{ name: "TypeError", text: "fetch failed" },
		{ name: "Error", text: "connect ECONNREFUSED 127.0.0.1:9" },
	])
		expect(of(error), error.text).toBe("a connection failed");
	expect(of({ name: "CancelledError", text: "" })).toBe(
		"the run was cancelled",
	);
});

test("a key missing or refused is told apart: it is to be put right", () => {
	const isKey = (error: RunError, ...statuses: number[]) =>
		lostCauseOf(error, answered(...statuses))?.isKey === true;
	const failed = { name: "Error", text: "x" };
	expect(isKey(failed, 401)).toBe(true);
	expect(isKey(failed, 403)).toBe(true);
	expect(isKey({ name: "KeyError", text: "'TAVILY_API_KEY'" }, 200)).toBe(true);
	expect(isKey(failed, 500)).toBe(false);
	expect(isKey({ name: "TypeError", text: "fetch failed" })).toBe(false);
});

test("a rate or capacity limit, by status or words, is a wait, with what the API asked", () => {
	const limited = (status: number, headers?: Record<string, string>) =>
		rateLimitOf({ name: "Error", text: "x" }, [
			{
				status,
				...(headers ? { responseHeaders: headers } : {}),
			} as CapturedCallRecord,
		]);
	expect(limited(429, { "retry-after": "7" })).toEqual({ retryAfterMs: 7000 });
	expect(limited(529)).toEqual({});
	expect(
		rateLimitOf(
			{
				name: "RateLimitCapacityError",
				text: "429 Number of concurrent requests across all models has exceeded your limit",
			},
			[],
		),
	).toEqual({});
	expect(limited(500)).toBeUndefined();
	expect(rateLimitOf({ name: "TypeError", text: "boom" }, [])).toBeUndefined();
});
