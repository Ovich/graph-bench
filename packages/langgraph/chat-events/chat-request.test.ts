// The rebuild against what each example's own call sent (D11, D29): real-shapes/requests/ holds an
// on_chat_model_start's raw input messages and params beside the body the stand-in received for that very call.
// `tools` and `stream` are not in the stream (the lab's tools.json; D10's insertion), so they are set aside.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ChatMessages, ChatRequest } from "./index";

const folder = join(import.meta.dir, "real-shapes", "requests");
const shapes = readdirSync(folder).map((file) => ({
	file,
	...JSON.parse(readFileSync(join(folder, file), "utf8")),
}));

const withoutUnstreamed = (sent: Record<string, unknown>) => {
	const { tools: _tools, stream: _stream, ...rest } = sent;
	return rest;
};

describe("ChatRequest.anthropicBodyOf", () => {
	test.each(shapes)("$file: the body the example's call sent", (shape) => {
		const { body, spans } = ChatRequest.anthropicBodyOf(
			shape.rawMessages,
			shape.params,
			shape.language,
		);
		expect(JSON.parse(body)).toEqual(withoutUnstreamed(shape.sent));
		const bytes = Buffer.from(body, "utf8");
		for (const span of spans) {
			const held = JSON.parse(
				bytes.subarray(span.start, span.end).toString("utf8"),
			);
			expect(typeof held === "string" ? "text" : held.type).toBe(span.type);
		}
	});

	test("decoded messages rebuild the tool loop, minus what decoding drops", () => {
		const shape = shapes.find(
			(each) => each.file === "agent-py-tool-loop.json",
		);
		const decoded = ChatMessages.of(shape.rawMessages);
		const { body } = ChatRequest.anthropicBodyOfDecoded(
			decoded,
			shape.params,
			"python",
		);
		const sent = withoutUnstreamed(shape.sent) as {
			messages: { content: unknown }[];
		};
		const rebuilt = JSON.parse(body) as typeof sent;
		expect(rebuilt.messages[1]).toEqual(sent.messages[1]);
		expect(rebuilt.messages[0]?.content).toEqual([
			{ type: "text", text: "count the quick brown fox" },
		]);
	});
});
