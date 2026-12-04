// Anthropic's Messages API, in Anthropic's own words (call labs plan §3, D10): one request sent streamed, its message
// assembled from the events, its first content timed. The key (`ANTHROPIC_API_KEY`) and the base URL
// (`ANTHROPIC_BASE_URL`, default https://api.anthropic.com) are read from the process's environment at each send,
// never stored, printed or logged. No SDK: the wire is small and read here.

export { type Answer, AnthropicClient, type SendOptions } from "./client";
export { STREAM_IDLE_LIMIT_MS } from "./consts";
