// The page's Calls on a captured call (capture-hook#D8, US3, US4, US5, US6): the tag, the request as sent, the real
// cache markers, the words for a call the hook did not see.
import { expect, test } from "bun:test";
import { REQUEST_NOT_CAPTURED } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CallView } from "./call-view";
import { CaptureTag } from "./capture-tag";
import {
	capturedCall,
	capturedCallWithoutTools,
	failedCapturedCall,
	hookOnlyCall,
	notCapturedCall,
} from "./captured-call.fixture";
import { requestParametersOf } from "./captured-request";

const htmlOf = (call: Parameters<typeof CallView>[0]["call"]) =>
	renderToStaticMarkup(<CallView call={call} />);

test("a captured call's header says captured, and its facts carry the answer's status and the SDK's retry", () => {
	const html = htmlOf(capturedCall());
	expect(html).toContain('data-testid="capture-tag"');
	expect(html).toMatch(/tg cap captured[^>]*>exact</);
	expect(html).toContain("status<b>200</b>");
	expect(html).toContain("retries<b>1</b>");
});

test("the tools are listed with their definitions, name and description first", () => {
	const html = htmlOf(capturedCall());
	expect(html).toContain("tools: 1 defined in the request");
	expect(html).toContain('data-testid="tool-definitions"');
	expect(html).toContain("get_weather");
	expect(html).toContain('<span class="f">Weather for a city.</span>');
	// the whole definition is the tool's opened body, in the JSON viewer
	expect(html).toContain("input_schema");
});

test("the real cache markers: the block's own cache_control and a prefix end that is not inferred", () => {
	const html = htmlOf(capturedCall());
	expect(html).toContain("cache marker · 5 min");
	expect(html).toContain("cached prefix ends here");
	expect(html).not.toContain("inferred from token counts");
});

test("the request's own parameters are rows of the parameters panel, absent ones left out", () => {
	const rows = requestParametersOf(capturedCall().parameters);
	expect(rows).toEqual([
		["tool_choice", '{"type":"auto"}'],
		["thinking", '{"type":"enabled","budget_tokens":2000}'],
		["effort", "high"],
		["top_p", "0.9"],
		["stream", "true"],
	]);
	// the panel draws these rows for a captured call only
	expect(htmlOf(notCapturedCall())).not.toContain("not set in the request");
});

test("a call the hook did not see says what its request lacks, and draws no definitions", () => {
	const html = htmlOf(notCapturedCall());
	expect(html).toMatch(
		/tg cap uncaptured[^>]*>from stream \(tools, tool_choice, thinking unknown\)</,
	);
	expect(html).toContain(REQUEST_NOT_CAPTURED);
	expect(html).not.toContain('data-testid="tool-definitions"');
	expect(html).toContain("inferred from token counts");
	expect(html).not.toContain("retries");
});

test("a call only the hook saw is exact, and is read like any captured call", () => {
	const html = htmlOf(hookOnlyCall());
	expect(html).toMatch(/tg cap captured[^>]*>exact</);
	expect(html).toContain('data-testid="tool-definitions"');
	expect(html).not.toContain('data-testid="request-not-captured"');
});

test("every source has its label, on a Calls row as in a call's header", () => {
	const label = (capture: Parameters<typeof CaptureTag>[0]["capture"]) =>
		renderToStaticMarkup(<CaptureTag capture={capture} />);
	expect(label("exact")).toContain(">exact<");
	expect(label("stream")).toContain(
		">from stream (tools, tool_choice, thinking unknown)<",
	);
	expect(label("state")).toContain(">from state (no request)<");
	expect(label(undefined)).toBe("");
});

test("a captured request that set no tool_choice, thinking or effort says so, never leaves the rows out (US3)", () => {
	const rows = requestParametersOf(capturedCallWithoutTools().parameters);
	expect(rows).toEqual([
		["tool_choice", "not set in the request"],
		["thinking", "not set in the request"],
		["effort", "not set in the request"],
	]);
});

test("a captured call with no tools says none in the request, never the not-captured words (US3, US6)", () => {
	const html = htmlOf(capturedCallWithoutTools());
	expect(html).toContain("tools: none in the request");
	expect(html).not.toContain("definitions not captured");
	expect(htmlOf(notCapturedCall())).toContain("definitions not captured");
});

test("a failed captured call shows its status and the API's error where the response goes", () => {
	const html = htmlOf(failedCapturedCall());
	expect(html).toContain('data-testid="call-error"');
	expect(html).toContain("status 400");
	expect(html).toContain("max_tokens too large");
	expect(html).not.toContain("no response");
});
