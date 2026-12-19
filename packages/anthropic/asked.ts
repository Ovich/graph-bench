// A question put to a message already answered: the request as it was sent, the answer as the assistant's turn, the question
// as the user's. A tool the answer called is answered as not run, as the API asks a result of each call.

type Block = { type?: string; id?: string };

/** What the result of a call never run says. */
export const ASKED_INSTEAD = "not run: asked instead";

export function askedBody(
	request: Readonly<Record<string, unknown>>,
	answer: readonly Block[],
	question: string,
): { body: Record<string, unknown>; dropped: string[] } {
	const { tool_choice, output_config, messages, ...kept } = request;
	const { format, ...output } = (output_config ?? {}) as Record<
		string,
		unknown
	>;
	const results = answer
		.filter((block) => block.type === "tool_use")
		.map((block) => ({
			type: "tool_result",
			tool_use_id: block.id,
			content: ASKED_INSTEAD,
		}));
	return {
		body: {
			...kept,
			...(Object.keys(output).length ? { output_config: output } : {}),
			messages: [
				...((messages as unknown[] | undefined) ?? []),
				{ role: "assistant", content: answer },
				{
					role: "user",
					content: [...results, { type: "text", text: question }],
				},
			],
		},
		dropped: [
			...(tool_choice === undefined ? [] : ["tool_choice"]),
			...(format === undefined ? [] : ["the format"]),
			...(results.length
				? [`${results.length} tool_use answered "${ASKED_INSTEAD}"`]
				: []),
		],
	};
}
