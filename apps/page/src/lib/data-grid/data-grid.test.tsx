// The one grid's rules: a column as wide as what it holds and the room left over last; a head as its cells stand; a group
// under its name; a row that opens something a control, one with more to read opening under itself.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DataGrid, type GridColumn } from ".";
import { tracksOf } from "./data-grid";

interface Version {
	name: string;
	what: string;
	compared: number;
}

const columns: GridColumn<Version>[] = [
	{ key: "name", head: "Version", isKey: true, cell: ({ name }) => name },
	{
		key: "what",
		head: "What changed",
		givesWay: 1,
		least: 130,
		cell: ({ what }) => what,
	},
	{
		key: "kind",
		head: "kind",
		holds: "mark",
		givesWay: 2,
		least: 40,
		cell: () => "▲",
	},
	{
		key: "compared",
		head: "Comparisons",
		title: "how many it is part of",
		holds: "num",
		cell: ({ compared }) => compared,
	},
];
const v2 = { name: "v2", what: "the day first", compared: 6 };
const v3 = { name: "v3", what: "under ten words", compared: 3 };

const gridOf = (props: Partial<Parameters<typeof DataGrid<Version>>[0]> = {}) =>
	renderToStaticMarkup(
		<DataGrid
			component="VersionList"
			label="versions"
			columns={columns}
			groups={[{ rows: [v3, v2] }]}
			keyOf={({ name }) => name}
			{...props}
		/>,
	);

test("each column is as wide as what it holds, cut only where it says to what least; the room left over is after the last one", () => {
	expect(tracksOf(columns)).toBe(
		"max-content minmax(130px, max-content) minmax(40px, max-content) max-content minmax(0, 1fr)",
	);
	expect(gridOf()).toContain(
		"--dg-tracks:max-content minmax(130px, max-content)",
	);
});

test("a head stands as its cells do: text left, marks in the middle, numbers right", () => {
	const html = gridOf();
	for (const [holds, head, cell] of [
		["dg-text dg-key", "Version", "v2"],
		["dg-mark", "kind", "▲"],
		["dg-num", "Comparisons", "6"],
	]) {
		expect(html).toMatch(new RegExp(`class="${holds}"[^>]*>${head}<`));
		expect(html).toContain(`<span class="${holds}">${cell}</span>`);
	}
	expect(html).toContain('title="how many it is part of"');
});

test("no head at all where no column has one; a group is named over its rows", () => {
	const html = gridOf({
		columns: columns.map(({ head: _, ...each }) => each),
		groups: [{ rows: [v2] }, { name: "Must not get worse", rows: [v3] }],
	});
	expect(html).not.toContain("dg-head");
	expect(html).toMatch(/v2<.*dg-group"><span>Must not get worse<.*v3</);
});

test("a row that opens something is a control, the one shown marked; one with more to read opens under itself; another is plain", () => {
	const opens = gridOf({
		rowOf: ({ name }) => ({ onOpen: () => {}, isShown: name === "v2" }),
	});
	expect(opens.match(/<button/g)).toHaveLength(2);
	expect(opens).toMatch(/class="dg-row on"[^>]*aria-current="true"/);
	expect(gridOf({ rowOf: () => ({ href: "/open/a" }) })).toContain(
		'<a class="dg-row" data-line="v2" href="/open/a"',
	);
	const more = gridOf({ rowOf: () => ({ more: "every reason, whole" }) });
	expect(more).toContain('aria-expanded="false"');
	expect(more).not.toContain("every reason, whole");
	expect(gridOf()).not.toContain("<button");
});

test("what is said over several columns stands where their cells would, the others in their places", () => {
	const html = gridOf({
		rowOf: ({ name }) =>
			name === "v3"
				? { across: { from: "what", to: "kind", says: "replaying 14 of 30" } }
				: {},
	});
	expect(html).toContain(
		'>v3</span><span class="dg-across" style="grid-column:span 2">replaying 14 of 30</span><span class="dg-num">3</span>',
	);
	expect(html).not.toContain("under ten words");
	expect(html).toContain("the day first");
});

test("the columns that stay are marked in the head and in every row, each where the ones before it end", () => {
	const [first, ...others] = columns;
	const html = gridOf({
		columns: first ? [{ ...first, stays: true }, ...others] : [],
	});
	expect(html.match(/dg-stay" style="left:var\(--dg-left-0\)"/g)).toHaveLength(
		3,
	);
	expect(gridOf()).not.toContain("dg-stay");
});

test("what a row says under its cells stands on a line of its own across every column, after them (D1-8)", () => {
	const html = gridOf({
		rowOf: ({ name }) => ({ under: `${name} changed this` }),
	});
	expect(html).toMatch(
		/data-line="v3">(<span[^>]*>.*?<\/span>){4}<span class="dg-under">v3 changed this<\/span><\/div>/,
	);
	expect(gridOf()).not.toContain("dg-under");
});
