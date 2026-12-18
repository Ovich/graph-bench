// A model call as the person names it (GP1): its label, else `<node> · call #n`; never a model's class name, which a run
// LangChain names after its model carries (`ChatAnthropic`, `CachedChatAnthropic`, `ChatOpenAI`) and which older
// records kept as a label.
const CLASS_NAME =
	/^(?=[A-Z])[A-Za-z0-9]*(Chat|Runnable|Fake|Anthropic|OpenAI|Ollama|Bedrock|Gemini|VertexAI|Mistral|Groq|Cohere)[A-Za-z0-9]*$/;

/** The call's own label, or none when it is missing or a class name. */
export const callLabelOf = (call: { label?: string }): string | undefined =>
	call.label && !CLASS_NAME.test(call.label) ? call.label : undefined;

/** `at` counts from 0 in the sample's calls. */
export const callNameOf = (
	call: { label?: string; node: string },
	at: number,
): string => callLabelOf(call) ?? `${call.node} · call #${at + 1}`;
