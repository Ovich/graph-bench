// Agent feedback's three states: notes, closed ones folded, none.
import { expect, test } from "bun:test";
import type { FeedbackNote } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { Notes } from "./feedback-page";

const note = (n: number, more: Partial<FeedbackNote> = {}): FeedbackNote => ({
	n,
	at: new Date().toISOString(),
	kind: "friction",
	version: "0.4.25",
	os: "Windows",
	text: `the note ${n}`,
	left: {},
	...more,
});
const drawn = (...notes: FeedbackNote[]) =>
	renderToStaticMarkup(<Notes notes={notes} />);

test("the notes by day, as they come, each with its kind, number, command and version, and the one line to copy", () => {
	const html = drawn(
		note(3, { kind: "bug", verb: "try" }),
		note(2),
		note(1, { at: "2026-12-23T12:00:00" }),
	);
	expect([...html.matchAll(/fb-day">([^<]+)/g)].map(([, day]) => day)).toEqual([
		"Today",
		"Wednesday 23 December",
	]);
	expect([...html.matchAll(/<span>#(\d)/g)].map(([, n]) => n)).toEqual([
		"3",
		"2",
		"1",
	]);
	expect(html).toContain('fb-kind bug">bug<');
	expect(html).toContain("<code>gbench try</code>");
	expect(html).toContain("0.4.25 · ");
	expect(html).toContain(">gbench feedback report 3</code>");
	expect(html.match(/<button/g)).toHaveLength(3);
	expect(html).not.toContain("<details");
});

test("what was left out is told from the note's own words, angle brackets of its own kept", () => {
	expect(drawn(note(1, { text: "<a step> read <a path>, not <n>" }))).toContain(
		'<p><i class="fb-left">a step</i> read <i class="fb-left">a path</i>, not &lt;n&gt;</p>',
	);
});

test("the closed ones are folded under how many, with why and nothing to copy", () => {
	const html = drawn(
		note(2),
		note(1, { closed: { at: "", why: "fixed in 0.4.25" } }),
	);
	const [open, closed] = html.split("<details");
	expect(open).toContain("the note 2");
	expect(open).not.toContain("the note 1");
	expect(closed).toContain("<summary>1 closed</summary>");
	expect(closed).toContain("fixed in 0.4.25");
	expect(closed).not.toContain("<button");
	expect(closed).not.toMatch(/^[^>]*open/);
});

test("none left yet is said, with when one comes", () => {
	const html = drawn();
	expect(html).toContain("No note yet");
	expect(html).toContain("agents leave one when graph-bench gets in their way");
});
