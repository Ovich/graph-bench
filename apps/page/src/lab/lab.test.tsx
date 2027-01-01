import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { dayOf } from "../lib/local-time";
import { AnswerCard, factsOf, jsonOf, pathsTo } from "./answer";
import { BLOCKS, COLUMN, LABS } from "./lab.fixture";
import { LabsList } from "./labs-list";
import { OneCall, settingsWordsOf } from "./one-call";
import { keptFrom } from "./use-lab";

const htmlOf = () =>
	renderToStaticMarkup(
		<OneCall column={COLUMN} at={0} onRan={() => {}} onLink={() => {}} />,
	);

test("one column: the call, its settings in a closed row, everything the model reads, the run line, the answers", () => {
	const html = htmlOf();
	expect(settingsWordsOf(COLUMN.request)).toBe("claude-haiku-5-5 · effort low");
	for (const each of BLOCKS) expect(html).toContain(each.address);
	expect(html).toContain("cache marker · 1 h");
	expect(html).toContain("cache marker · 5 min · automatic");
	expect(html).toContain("tool_result · find_book");
	expect(html).toContain("Run 3 times");
	expect(html).toContain("about $0.0033");
	expect(html).toContain("recorded in the run");
});

test("only the last block stands open, and no text is cut", () => {
	const html = htmlOf();
	const context = html.slice(
		html.indexOf('data-component="ContextBlocks"'),
		html.indexOf('data-component="RunLine"'),
	);
	const open = context.match(/<details class="xb" open=""/g) ?? [];
	expect(open).toHaveLength(1);
	expect(context).not.toContain("show all");
});

test("the list groups labs by the day each was last used", () => {
	const now = new Date("2026-12-28T22:00:00");
	expect(dayOf("2026-12-28T08:00:00", now)).toBe("Today");
	expect(dayOf("2026-12-27T23:00:00", now)).toBe("Yesterday");
	expect(dayOf("2026-12-23T12:00:00", now)).toBe("Wednesday 23 December");
	const html = renderToStaticMarkup(
		<LabsList labs={LABS.labs} onOpen={() => {}} />,
	);
	expect(html).toContain("answer_reader, write_title");
	expect(
		renderToStaticMarkup(<LabsList labs={[]} onOpen={() => {}} />),
	).toContain("No call lab yet");
});

test("an answer's JSON is read fenced or bare; its facts say what is known", () => {
	expect(jsonOf('{"a":1}')).toEqual({ a: 1 });
	expect(jsonOf("just words")).toBeUndefined();
	expect(pathsTo({ a: { b: [] }, c: 1 }, 1)).toEqual(["", "a"]);
	expect(factsOf({ name: "run 1", status: "sending", parts: [] })).toBe("");
	expect(factsOf(COLUMN.answers[1] as (typeof COLUMN.answers)[number])).toBe(
		"4 s · $0.0011 · 58 tokens out",
	);
});

test("a read that changed nothing keeps what was there; an answer come in keeps the rest", () => {
	const again = structuredClone(COLUMN);
	expect(keptFrom(COLUMN, again)).toBe(COLUMN);
	const more = structuredClone(COLUMN);
	more.answers.push({ name: "run 2", status: "sending", parts: [] });
	const kept = keptFrom(COLUMN, more);
	expect(kept).not.toBe(COLUMN);
	expect(kept.blocks).toBe(COLUMN.blocks);
	expect(kept.answers[1]).toBe(COLUMN.answers[1] as never);
});

test("a failed Run says how many were not sent", () => {
	const failed = (notSent?: number) =>
		renderToStaticMarkup(
			<AnswerCard
				answer={{
					name: "run 1",
					status: "failed",
					parts: [],
					error: "status 529",
					notSent,
				}}
				raw={false}
				open={new Set()}
				onToggle={() => {}}
			/>,
		);
	expect(failed(2)).toContain(
		"failed · status 529 · the other 2 were not sent",
	);
	expect(failed(1)).toContain("the other one was not sent");
	expect(failed()).not.toContain("not sent");
});
