// A captured call as the instance serves it (capture-hook#D8), and the same call the hook did not see: the page's tests
// read them, so the page is built on the contract and not on what a server happens to send.
import type { CallDetail, CallRow } from "@graph-bench/contracts";

const WEATHER_TOOL = {
	name: "get_weather",
	description: "Weather for a city.\nReturns the temperature in celsius.",
	input_schema: {
		type: "object",
		properties: { city: { type: "string" } },
		required: ["city"],
	},
};

const rowOf = (over: Partial<CallRow> = {}): CallRow => ({
	seq: 1,
	kind: "model",
	n: 1,
	number: "0001",
	address: "agent_py/r1/0001",
	node: "agent",
	path: ["agent"],
	step: 1,
	model: "claude-sonnet-4-5",
	state: "ended",
	sentAt: "2026-12-07T10:00:00.000Z",
	tookMs: 812,
	firstTokenMs: 240,
	inputTokens: 1200,
	outputTokens: 40,
	tags: [],
	source: "live",
	capture: "exact",
	...over,
});

/** A captured call: tools with definitions, tool_choice, thinking, effort, a cache_control marker, one retry. */
export function capturedCall(): CallDetail {
	return {
		row: rowOf(),
		parameters: {
			model: "claude-sonnet-4-5",
			maxTokens: 1024,
			notInStream: [],
			toolChoice: { type: "auto" },
			thinking: { type: "enabled", budget_tokens: 2000 },
			effort: "high",
			otherParams: { top_p: 0.9, stream: true },
		},
		context: [
			{
				address: "system[0]",
				role: "system",
				type: "text",
				chars: 11,
				cacheControl: true,
				text: "You help.",
			},
			{
				address: "messages[0].content[0]",
				role: "user",
				type: "text",
				chars: 11,
				cacheControl: false,
				text: "Weather in Oslo?",
			},
		],
		response: [
			{
				address: "response.content[0]",
				role: "assistant",
				type: "text",
				chars: 4,
				cacheControl: false,
				text: "Cold.",
			},
		],
		tools: { from: "request", definitions: [WEATHER_TOOL] },
		cachedPrefixEnd: { address: "system[0]", inferred: false },
		timing: {},
		stopReason: "end_turn",
		capture: "exact",
		captured: {
			host: "api.anthropic.com",
			path: "/v1/messages",
			status: 200,
			attempts: [
				{
					retry: 0,
					status: 529,
					sentAt: "2026-12-07T10:00:00.000Z",
					tookMs: 90,
				},
				{
					retry: 1,
					status: 200,
					sentAt: "2026-12-07T10:00:01.000Z",
					tookMs: 812,
				},
			],
			sentAt: "2026-12-07T10:00:01.000Z",
			firstByteMs: 240,
			tookMs: 812,
			taskId: "task-1",
			requestHeaders: {
				"content-type": "application/json",
				"x-api-key": "[redacted]",
			},
			responseHeaders: { "request-id": "req_1" },
		},
	};
}

/** The same call with the hook off: the stream's view, its request's tools unknown. */
export function notCapturedCall(): CallDetail {
	const { captured: _captured, ...call } = capturedCall();
	return {
		...call,
		row: rowOf({ capture: "stream" }),
		parameters: {
			model: "claude-sonnet-4-5",
			maxTokens: 1024,
			notInStream: ["tools", "tool_choice", "thinking or effort"],
		},
		tools: { from: "tool_use", names: ["get_weather"] },
		cachedPrefixEnd: { address: "system[0]", inferred: true },
		capture: "stream",
	};
}

/** A call the hook saw and the stream did not carry. */
export function hookOnlyCall(): CallDetail {
	const call = capturedCall();
	return {
		...call,
		row: rowOf({ capture: "exact", number: "0004", n: 4 }),
		capture: "exact",
	};
}

/** A captured call whose request set no tools, no tool_choice, no thinking, no effort. */
export function capturedCallWithoutTools(): CallDetail {
	const call = capturedCall();
	const {
		toolChoice: _choice,
		thinking: _thinking,
		effort: _effort,
		otherParams: _other,
		...parameters
	} = call.parameters;
	return {
		...call,
		parameters,
		tools: { from: "tool_use", names: [] },
	};
}

/** A captured call the API refused: status 400, its error, no response blocks. */
export function failedCapturedCall(): CallDetail {
	const call = capturedCall();
	const { captured } = call;
	if (!captured) throw new Error("the captured call fixture holds its capture");
	return {
		...call,
		row: {
			...call.row,
			state: "failed",
			error: "invalid_request_error: max_tokens too large",
		},
		response: [],
		captured: {
			...captured,
			status: 400,
			attempts: [
				{
					retry: 0,
					status: 400,
					sentAt: "2026-12-07T10:00:00.000Z",
					tookMs: 90,
				},
			],
		},
	};
}
