// Anthropic's Messages API, in Anthropic's own words (call labs plan §3, D10): one request sent streamed, its message
// assembled from the events, its first content timed. The key and the base URL (default https://api.anthropic.com)
// come from the caller with each send (experience-fixes#D25), never read from the environment here, never stored,
// printed or logged. No SDK: the wire is small and read here.

export { ASKED_INSTEAD, askedBody } from "./asked";
export {
	type Answer,
	AnthropicClient,
	AnthropicMessages,
	type ReadMessage,
	type SendOptions,
} from "./client";
export { STREAM_IDLE_LIMIT_MS } from "./consts";
