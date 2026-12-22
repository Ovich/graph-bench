// A lab's head (prototype CallLab): its scratch tag a plain tag, never the run view's left-bordered `.wait` (GP1 GUI-17).
import { expect, test } from "bun:test";
import type { LabDetail, LabList } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { LabsList, LabView, labReadOf } from "./call-lab";

const labsSheet = () =>
	Bun.file(new URL("./call-lab.css", import.meta.url)).text();

test("D1-7: a lab's name in the list breaks after an underscore only, never at its hyphen", () => {
	const html = renderToStaticMarkup(
		<LabsList
			labs={[
				{
					name: "v5-hand",
					source: { from: "new" },
					created: "2026-12-22T10:00:00.000Z",
					spent: 0,
					variantCount: 1,
					roundCount: 1,
				} as unknown as LabList["labs"][number],
			]}
			onLab={() => {}}
		/>,
	);
	expect(html).toContain('<span class="whole-word">v5-hand</span>');
});

test("D1-7: at a phone's width the list keeps its numbers in the card: where it came from and when go, Spent stays whole", async () => {
	const sheet = await labsSheet();
	const at = sheet.indexOf("@media (max-width: 640px)");
	expect(at).toBeGreaterThan(-1);
	const narrow = sheet.slice(at, sheet.indexOf("\n}", at));
	expect(narrow).toMatch(
		/\.lab-list :is\(th, td\):is\(:nth-child\(2\), :nth-child\(6\)\) \{[^}]*display: none/,
	);
});

test("the scratch tag is a tag of its own tone, never the class that draws a left border", () => {
	const lab = {
		name: "whatif",
		address: "lab:whatif",
		source: { from: "new" },
		created: "2026-12-18T10:00:00.000Z",
		spent: 0,
		variantCount: 1,
		roundCount: 0,
		variants: [],
		rounds: [],
		reads: [],
	} as unknown as LabDetail;
	const html = renderToStaticMarkup(<LabView lab={lab} />);
	expect(html).toMatch(/<span class="lab-tag tone-wait"[^>]*>scratch<\/span>/);
	expect(html).not.toMatch(/class="(?:[^"]* )?wait(?: [^"]*)?"[^>]*>scratch/);
});

const tryOf = (variant: string, n: number, over: object = {}) => ({
	address: `v:${variant}/t:${n}`,
	n,
	kind: "try",
	status: "answered",
	tookMs: 1200,
	reply: `${variant} answer ${n}`,
	cost: 0.00002,
	...over,
});

test("T127: every resend's tries listed as the CLI's resend says them (a 429 with its why); the recorded answer is the lab's own variant's, named", () => {
	const lab = {
		name: "pace",
		address: "lab:pace",
		source: { from: "new" },
		created: "2026-12-22T10:00:00.000Z",
		spent: 0.0001,
		variantCount: 2,
		roundCount: 2,
		variants: [
			{ name: "pace-2", address: "v:pace-2", parent: "pace", changes: [] },
			{ name: "pace", address: "v:pace", changes: [] },
		],
		rounds: [
			{
				variant: "pace-2",
				round: 1,
				kind: "try",
				at: "2026-12-22T10:02:00.000Z",
				cost: 0.00002,
				tries: [tryOf("pace-2", 1)],
			},
			{
				variant: "pace",
				round: 1,
				kind: "try",
				at: "2026-12-22T10:01:00.000Z",
				cost: 0.00008,
				tries: [1, 2, 3, 4, 5].map((n) =>
					n === 2
						? tryOf("pace", n, {
								status: "failed",
								reply: undefined,
								cost: null,
								error: "429 rate_limit_error: slow down",
							})
						: tryOf("pace", n),
				),
			},
		],
		reads: [],
	} as unknown as LabDetail;
	const html = renderToStaticMarkup(<LabView lab={lab} />);
	for (const n of [1, 2, 3, 4, 5])
		expect(html).toContain(`<code>t:${n}</code>`);
	expect(html).toContain("failed · 429 rate_limit_error: slow down");
	expect(html).toContain("answered · ");
	expect(html).toContain("1.2 s");
	expect(html).toContain("round 1 · 5 samples");
	expect(html).toContain("v:pace&#x27;s first resend");
	expect(html).not.toContain("v:pace-2&#x27;s first resend");
});

test("T127 (V2-24): a lab the list does not hold is never read (no 404 in the console): it is said missing", () => {
	const list = { labs: [{ name: "pace" }] } as unknown as LabList;
	expect(labReadOf("pace", list)).toBe("/api/labs/pace");
	expect(labReadOf("nope", list)).toBe("missing");
	expect(labReadOf("nope", undefined)).toBeUndefined();
});
