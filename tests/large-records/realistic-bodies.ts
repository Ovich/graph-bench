// Requests of 20 to 100 kB and replies mixing text and tool calls, the sizes of a real agent's, the words made up:
// a system prompt and tools shared by every call of a kind, and messages of its own. The same number gives the same body.
const WORDS =
	"the plan notes a change in what each section holds and why the reader asked for it before any other answer was kept or dropped from the draft that they sent back with one more question about dates places names and work".split(
		" ",
	);

/** A small repeatable generator (mulberry32). */
const randomOf = (seed: number) => {
	let state = (seed * 2654435761) >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
};

export function textOf(seed: number, chars: number): string {
	const random = randomOf(seed);
	const parts: string[] = [];
	for (let held = 0; held < chars; ) {
		const word = WORDS[Math.floor(random() * WORDS.length)] ?? "the";
		parts.push(word);
		held += word.length + 1;
	}
	return parts.join(" ");
}

const KINDS = 5;
const shared = Array.from({ length: KINDS }, (_, kind) => ({
	system: [
		{
			type: "text",
			text: textOf(1000 + kind, 9_000),
			cache_control: { type: "ephemeral" },
		},
	],
	tools: Array.from({ length: 6 }, (_, tool) => ({
		name: `tool_${kind}_${tool}`,
		description: textOf(2000 + kind * 10 + tool, 900),
		input_schema: {
			type: "object",
			properties: {
				note: { type: "string", description: textOf(3000 + tool, 120) },
			},
			required: ["note"],
		},
	})),
}));

export interface Message {
	role: "user" | "assistant";
	content: { type: "text"; text: string }[];
}

/** Between 20 and 100 kB in all, most of them near 40. */
export const bytesOfCall = (seed: number): number =>
	20_000 + Math.floor(randomOf(seed + 7)() ** 2 * 80_000);

/** A whole request of its own, its size set by its number. */
export function requestOf(seed: number) {
	const kind = shared[seed % KINDS] as (typeof shared)[number];
	const own = Math.max(4_000, bytesOfCall(seed) - 16_000);
	const turns = 1 + 2 * (seed % 4);
	const messages: Message[] = Array.from({ length: turns }, (_, turn) => ({
		role: turn % 2 === 0 ? "user" : "assistant",
		content: [
			{
				type: "text",
				text: textOf(seed * 100 + turn, Math.floor(own / turns)),
			},
		],
	}));
	return {
		model: "claude-haiku-4-5",
		max_tokens: 2048,
		system: kind.system,
		tools: kind.tools,
		messages,
	};
}

/** A reply's blocks: text alone, text and a tool call (two in five), or a tool call alone (one in ten). */
export function replyOf(seed: number) {
	const random = randomOf(seed + 99);
	const roll = random();
	const text = {
		type: "text",
		text: textOf(seed + 5_000_000, 300 + Math.floor(random() * 2_700)),
	};
	const tool = {
		type: "tool_use",
		id: `toolu_${seed}`,
		name: `tool_${seed % KINDS}_0`,
		input: { note: textOf(seed + 6_000_000, 400) },
	};
	return roll < 0.5 ? [text] : roll < 0.9 ? [text, tool] : [tool];
}

export const messageOf = (seed: number) => ({
	id: `msg_${seed}`,
	type: "message",
	role: "assistant",
	model: "claude-haiku-4-5",
	content: replyOf(seed),
	stop_reason: "end_turn",
	usage: usageOf(seed),
});

export const usageOf = (seed: number) => ({
	input_tokens: 800 + (seed % 700),
	cache_creation_input_tokens: seed % 4 === 0 ? 3_800 : 0,
	cache_read_input_tokens: seed % 4 === 0 ? 0 : 3_800,
	output_tokens: 90 + (seed % 400),
});
