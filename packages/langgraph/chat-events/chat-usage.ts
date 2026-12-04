// A chat model call's usage in LangChain's words (cost-cache plan §3 *chat-events*, D2, D10): read by its shape, not
// by its language, from the message's `usage_metadata` and the provider's own usage (`response_metadata.usage`).
// The shapes: Python unstreamed carries the write in `input_token_details.ephemeral_5m_input_tokens` and
// `ephemeral_1h_input_tokens` beside a `cache_creation` of 0; Python streamed the total in `cache_creation`, no split;
// JS `cache_creation`, its split in the provider usage's `cache_creation`; an OpenAI-shaped usage only `cache_read`.

export type UsageSplit = { fiveMin: number; oneHour: number } | "not reported";

export type Usage = {
	/** The whole input as reported (`input_tokens`): plain + read + written. */
	input: number | null;
	read: number;
	written: number;
	plain: number;
	output: number;
	split: UsageSplit;
	inferenceGeo: string | null;
	reported: "whole" | "none";
	outputFrom: "usage" | "provider";
};

type Fields = Record<string, unknown>;

const fieldsOrNull = (value: unknown): Fields | null =>
	typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Fields)
		: null;
const countOf = (value: unknown): number =>
	typeof value === "number" && Number.isFinite(value) ? value : 0;
const countOrNull = (value: unknown): number | null =>
	typeof value === "number" && Number.isFinite(value) ? value : null;

const NO_USAGE: Usage = {
	input: null,
	read: 0,
	written: 0,
	plain: 0,
	output: 0,
	split: { fiveMin: 0, oneHour: 0 },
	inferenceGeo: null,
	reported: "none",
	outputFrom: "usage",
};

/** The write's split: the provider's `cache_creation`, else the `ephemeral_*` fields when they carry all of it. */
function splitOf(
	details: Fields,
	provider: Fields | null,
	written: number,
): UsageSplit {
	const providerSplit = fieldsOrNull(provider?.cache_creation);
	if (providerSplit)
		return {
			fiveMin: countOf(providerSplit.ephemeral_5m_input_tokens),
			oneHour: countOf(providerSplit.ephemeral_1h_input_tokens),
		};
	const fiveMin = countOf(details.ephemeral_5m_input_tokens);
	const oneHour = countOf(details.ephemeral_1h_input_tokens);
	return fiveMin + oneHour === written ? { fiveMin, oneHour } : "not reported";
}

function usageOf(usageMetadata: unknown, providerUsage: unknown): Usage {
	const metadata = fieldsOrNull(usageMetadata);
	const provider = fieldsOrNull(providerUsage);
	if (!metadata || countOrNull(metadata.input_tokens) === null) return NO_USAGE;
	const details = fieldsOrNull(metadata.input_token_details) ?? {};
	const input = countOf(metadata.input_tokens);
	const read = countOf(details.cache_read);
	const written =
		countOf(details.cache_creation) +
		countOf(details.ephemeral_5m_input_tokens) +
		countOf(details.ephemeral_1h_input_tokens);
	const streamOutput = countOf(metadata.output_tokens);
	const providerOutput = countOrNull(provider?.output_tokens);
	const overCounted = providerOutput !== null && streamOutput > providerOutput;
	return {
		input,
		read,
		written,
		plain: Math.max(0, input - read - written),
		output: overCounted ? providerOutput : streamOutput,
		split: splitOf(details, provider, written),
		inferenceGeo:
			typeof provider?.inference_geo === "string"
				? provider.inference_geo
				: null,
		reported: "whole",
		outputFrom: overCounted ? "provider" : "usage",
	};
}

/**
 * The API's own usage (a Messages API answer's `usage`, call-labs#D16): `input_tokens` is the uncached part, so the
 * whole input is it plus the cache read and the cache creation.
 */
function usageOfProvider(apiUsage: unknown): Usage {
	const usage = fieldsOrNull(apiUsage);
	if (!usage || countOrNull(usage.input_tokens) === null) return NO_USAGE;
	const plain = countOf(usage.input_tokens);
	const read = countOf(usage.cache_read_input_tokens);
	const written = countOf(usage.cache_creation_input_tokens);
	const split = fieldsOrNull(usage.cache_creation);
	return {
		input: plain + read + written,
		read,
		written,
		plain,
		output: countOf(usage.output_tokens),
		split: split
			? {
					fiveMin: countOf(split.ephemeral_5m_input_tokens),
					oneHour: countOf(split.ephemeral_1h_input_tokens),
				}
			: written === 0
				? { fiveMin: 0, oneHour: 0 }
				: "not reported",
		inferenceGeo:
			typeof usage.inference_geo === "string" ? usage.inference_geo : null,
		reported: "whole",
		outputFrom: "provider",
	};
}

export const ChatUsage = { of: usageOf, ofProvider: usageOfProvider };
