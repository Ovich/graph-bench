// V1-4: a line said while a verb runs goes to stderr; the answer printed after does not begin with it again.
import { expect, test } from "bun:test";
import { answerIn } from ".";

const streamed = (...lines: object[]) =>
	new Response(lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
const answer = (text: string) => ({
	answer: {
		kind: "try",
		address: "",
		text,
		data: {},
		truncated: false,
		next: [],
		exit: 0,
	},
});

test("try's head, said as it starts, is printed once: not again at the top of its answer", async () => {
	const said = await answerIn(
		streamed(
			{ say: "v2 · shorter replies" },
			answer("v2 · shorter replies\n  6 replays"),
		),
	);
	expect(said.text).toBe("  6 replays");
	const unsaid = await answerIn(
		streamed({ say: "other" }, answer("v2 · x\n  y")),
	);
	expect(unsaid.text).toBe("v2 · x\n  y");
});
