// The viewer read whole, as a reply is: nothing folded, and the words of Find marked in it.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { JsonViewer } from ".";
import { asWritten } from "./json-tree";

const LONG = `${"Every date as you gave it. ".repeat(20)}The end.`;
const value = { note: LONG, plan: { days: [{ stops: { first: "harbour" } }] } };
const htmlOf = (more: { whole?: boolean; find?: string }) =>
	renderToStaticMarkup(
		<JsonViewer value={value} path="" toolbar={false} {...more} />,
	);

test("whole, a long text is all there once and every container is open", () => {
	const html = htmlOf({ whole: true });
	expect(html.split("The end.")).toHaveLength(2);
	expect(html).not.toContain("show all");
	expect(html).not.toMatch(/<details(?![^>]* open)/);
	// what it says and no more: no type, no length, no line for the outermost braces, a count on those inside
	expect(html).not.toMatch(/string|object|jv-brief/);
	expect(html.match(/<details/g)).toHaveLength(4);
	expect(html).toContain("[1]");
	// as everywhere else it stays folded
	expect(htmlOf({})).toContain("show all");
});

test("words are marked in keys and values, case apart", () => {
	const marks = [
		...htmlOf({ whole: true, find: "Har" }).matchAll(/<mark[^>]*>([^<]*)</g),
	].map((mark) => mark[1]);
	expect(marks).toEqual(["har"]);
	expect(htmlOf({ whole: true, find: "stops" })).toContain(">stops</mark>");
	expect(htmlOf({ whole: true, find: "  " })).not.toContain("<mark");
});

test("F18: a text's raw and its copy are the text as it was, anything else its JSON", () => {
	expect(asWritten('--- application\n{"a":1}')).toBe(
		'--- application\n{"a":1}',
	);
	expect(asWritten({ a: "b" })).toBe('{\n  "a": "b"\n}');
	expect(asWritten(undefined)).toBe("null");
});
