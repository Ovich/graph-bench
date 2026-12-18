// What a captured request asked of the model beyond its messages (node-replay T6): its model, and its effort as the provider
// was sent it. Anthropic: `output_config.effort`, `thinking` (`budget_tokens`, adaptive); OpenAI: `reasoning.effort`,
// `reasoning_effort`. A request with none of them has no effort: never a guess.
import type { CapturedCallRecord } from "../records";

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const textOf = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim() !== "" ? value : undefined;

export interface RequestSent {
	model?: string;
	/** `low`, `thinking 1024`, `high, thinking adaptive`; absent when the request asked none. */
	effort?: string;
}

/** The captured request's body whole, as the API received it: messages, tools and every parameter (GP1, GUI-9). */
export function sentBodyOfCaptured(call: CapturedCallRecord): unknown {
	if (!call.requestBody) return undefined;
	try {
		return JSON.parse(new TextDecoder().decode(call.requestBody));
	} catch {
		return undefined;
	}
}

/** The request body's model and effort, from its parsed JSON. */
export function sentOfBody(body: unknown): RequestSent {
	if (!isFields(body)) return {};
	const thinking = isFields(body.thinking) ? body.thinking : undefined;
	const thinkingWords =
		thinking?.type === "enabled" && typeof thinking.budget_tokens === "number"
			? `thinking ${thinking.budget_tokens}`
			: thinking?.type === "adaptive"
				? "thinking adaptive"
				: undefined;
	const words = [
		textOf(
			isFields(body.output_config) ? body.output_config.effort : undefined,
		),
		textOf(isFields(body.reasoning) ? body.reasoning.effort : undefined),
		textOf(body.reasoning_effort),
		thinkingWords,
	].filter((each): each is string => each !== undefined);
	const model = textOf(body.model);
	return {
		...(model ? { model } : {}),
		...(words.length ? { effort: words.join(", ") } : {}),
	};
}

/** A captured call's model and effort; nothing when its body was not caught or does not parse. */
export function sentOfCaptured(call: CapturedCallRecord): RequestSent {
	if (!call.requestBody) return {};
	try {
		return sentOfBody(JSON.parse(new TextDecoder().decode(call.requestBody)));
	} catch {
		return {};
	}
}
