// Made-up labs for the page's tests: an agent that answers a library's readers.
import type {
	Block,
	LabColumn,
	LabList,
	LabPage,
} from "@graph-bench/contracts";

const block = (
	address: string,
	role: Block["role"],
	text: string,
	more: Partial<Block> = {},
): Block => ({
	address,
	role,
	type: "text",
	chars: text.length,
	text,
	...more,
});

const TOOL = {
	name: "find_book",
	description:
		"Looks a book up in the library's catalogue by its title or its author, and says on which shelf it stands and whether a copy is in today.",
	input_schema: {
		type: "object",
		properties: { title: { type: "string" } },
		required: ["title"],
	},
};
const FORMAT = {
	type: "json_schema",
	schema: {
		type: "object",
		properties: { reply: { type: "string" }, books: { type: "array" } },
		required: ["reply", "books"],
	},
};
const SHELVES = Array.from({ length: 60 }, (_, at) => ({
	shelf: `S${at + 1}`,
	holds: `novels of the ${1900 + at}s, returned and new, the large print ones last`,
}));
const SYSTEM = `You answer the readers of a town library.

Say only what the catalogue says. A book that is out is said to be out, with the day it is due.

# shelves
${JSON.stringify(SHELVES)}

# today
\`\`\`json
${JSON.stringify({ date: "2026-03-02", open: "09:00 to 18:00", closed: ["Sunday"] })}
\`\`\``;

export const BLOCKS: Block[] = [
	block("tools[0]", "tool", JSON.stringify(TOOL), {
		type: "json",
		toolName: "find_book",
	}),
	block("system[0]", "system", SYSTEM, { cacheMarker: { ttl: "1h" } }),
	block("output_config.format", "answer format", JSON.stringify(FORMAT), {
		type: "json",
	}),
	block("messages[0].content[0]", "user", "Is the lighthouse novel in?"),
	block(
		"messages[1].content[0]",
		"assistant",
		'find_book {"title":"the lighthouse"}',
		{ type: "tool_use", toolName: "find_book" },
	),
	block(
		"messages[2].content[0]",
		"user",
		"Shelf S27. One copy of two is in.\n".repeat(30),
		{
			type: "tool_result",
			toolName: "find_book",
			cacheMarker: { ttl: "5m", isAutomatic: true },
		},
	),
];

const replyOf = (n: number) =>
	JSON.stringify({
		reply: `Yes: one copy is in, on shelf S27, as of this morning (${n}).`,
		books: [{ id: "b-027", title: "The lighthouse", copies_in: 1 }],
	});

export const COLUMN: LabColumn = {
	lab: "lighthouse",
	of: "recorded",
	node: "answer_reader",
	address: "library/run-7/0002",
	isEdited: false,
	href: "library/run-7/0002",
	request: {
		model: "claude-haiku-5-5",
		max_tokens: 1000,
		output_config: { effort: "low", format: FORMAT },
		tools: [TOOL],
		system: [{ type: "text", text: SYSTEM }],
		messages: [{ role: "user", content: "Is the lighthouse novel in?" }],
	},
	parameters: { model: "claude-haiku-5-5", max_tokens: 1000, effort: "low" },
	blocks: BLOCKS,
	answers: [
		{
			name: "recorded in the run",
			status: "answered",
			parts: [{ type: "text", text: replyOf(0) }],
			cost: 0.0012,
			tokensOut: 61,
		},
		{
			name: "run 1",
			status: "answered",
			parts: [{ type: "text", text: replyOf(1) }],
			tookMs: 4200,
			cost: 0.0011,
			tokensOut: 58,
		},
	],
	costEach: 0.0011,
};

/** The same call, its files edited: what stands beside the recorded one. */
export const EDITED: LabColumn = {
	...COLUMN,
	of: "files",
	address: "v:lighthouse-2",
	isEdited: true,
	href: undefined,
	blocks: BLOCKS.map((each) =>
		each.address === "system[0]"
			? { ...each, text: `${each.text}\nBe brief.` }
			: each,
	),
	answers: [],
};

export const PAGE: LabPage = { name: "lighthouse", columns: [COLUMN] };

export const LABS: LabList = {
	labs: [
		{
			name: "lighthouse",
			calls: ["answer_reader"],
			from: "library/run-7/0002",
			runs: 1,
			spent: 0.0023,
			lastUsed: new Date().toISOString(),
		},
		{
			name: "opening_hours_said_wrong",
			calls: ["answer_reader", "write_title"],
			from: "exp:3/v2/holiday-question/1/1",
			runs: 0,
			spent: 0,
			lastUsed: "2026-01-12T10:00:00.000Z",
		},
	],
};
