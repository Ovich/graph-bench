// The Calibration screen (node-replay#D14): prev / next through one criterion per pass, each in its own shuffled order,
// then the review grid; confirm only once every label is given.
import { expect, test } from "bun:test";
import type { CalibrationLabel, CalibrationView } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import {
	back,
	firstPlace,
	forward,
	type LabellingShape,
	openOn,
	ordersOf,
	pairAt,
} from "./calibration-place";
import { Labelling, Standing } from "./calibration-screen";

const PAIRS = 4;
const criteria = ["tone", "clear"];

const shapeOf = (labelled: (pair: number, criterion: string) => boolean) => ({
	criteria,
	pairs: Array.from({ length: PAIRS }, (_, at) => ({
		labels: Object.fromEntries(
			criteria
				.filter((name) => labelled(at, name))
				.map((name) => [name, "A" as CalibrationLabel]),
		),
	})),
	orders: ordersOf(7, criteria, PAIRS),
});

test("each pass has its own shuffled order of the pairs, stable for its draw", () => {
	const orders = ordersOf(7, criteria, 30);
	const tone = orders.get("tone") ?? [];
	expect([...tone].sort((a, b) => a - b)).toEqual(
		Array.from({ length: 30 }, (_, at) => at),
	);
	expect(tone).not.toEqual(orders.get("clear"));
	expect(ordersOf(7, criteria, 30).get("tone")).toEqual(tone);
});

test("next walks a pass, then the next pass's first open pair, then the review; previous walks back across passes", () => {
	const shape: LabellingShape = shapeOf(() => false);
	let place = firstPlace(shape);
	expect(place).toEqual({ screen: "pairs", criterion: 0, step: 0 });
	for (let step = 1; step < PAIRS; step++) {
		place = forward(shape, place);
		expect(place).toEqual({ screen: "pairs", criterion: 0, step });
	}
	place = forward(shape, place);
	expect(place).toEqual({ screen: "pairs", criterion: 1, step: 0 });
	expect(back(shape, place)).toEqual({
		screen: "pairs",
		criterion: 0,
		step: PAIRS - 1,
	});
	expect(back(shape, { screen: "pairs", criterion: 0, step: 0 })).toEqual({
		screen: "pairs",
		criterion: 0,
		step: 0,
	});
	// every label given: past the last pair is the review, and back from it the last pair
	const done = shapeOf(() => true);
	const last = { screen: "pairs" as const, criterion: 1, step: PAIRS - 1 };
	expect(forward(done, last).screen).toBe("review");
	expect(back(done, { ...last, screen: "review" })).toEqual(last);
	expect(firstPlace(done).screen).toBe("review");
	// a review cell opens that pair on its pass
	const opened = openOn(done, 1, 2);
	expect(pairAt(done, opened)).toBe(2);
	expect(opened.criterion).toBe(1);
});

const viewOf = (labelled: boolean): CalibrationView => ({
	experiment: 3,
	state: labelled ? "done" : "labelling",
	criteria: [],
	set: {
		n: 7,
		kind: "calibrate",
		at: "2026-12-18T12:00:00Z",
		criteria: criteria.map((name) => ({
			name,
			asks: `${name}?`,
			grader: "pairwise",
			nodes: [name === "tone" ? "draft" : "summary"],
		})),
		labelled: { count: labelled ? PAIRS : 1, of: PAIRS },
		changes: 0,
		pairs: Array.from({ length: PAIRS }, (_, at) => ({
			id: `p${at}`,
			case: `c${at}`,
			outputs: {
				tone: [`draft A ${at}`, `draft B ${at}`],
				clear: [`summary A ${at}`, `summary B ${at}`],
			},
			labels:
				labelled || at === 0
					? {
							tone: "A" as const,
							...(labelled ? { clear: "tie" as const } : {}),
						}
					: {},
		})),
	},
});

const render = (
	view: CalibrationView,
	screen: "pairs" | "review",
	criterion = 0,
) =>
	renderToStaticMarkup(
		<Labelling
			view={view}
			onView={() => {}}
			onLeft={() => {}}
			onDone={() => {}}
			at={{ screen, criterion, step: 0 }}
		/>,
	);

test("a question shows the pass's criterion on its own nodes, A / T / B, the pair strip, previous and next", () => {
	const html = render(viewOf(false), "pairs", 1);
	expect(html).toContain('data-testid="calibration-strip"');
	expect((html.match(/class="cal-cell/g) ?? []).length).toBe(PAIRS);
	expect(html).toContain("summary A");
	expect(html).not.toContain("draft A");
	expect(html).toContain("clear · summary · 1 of 4");
	expect(html).toContain('data-testid="calibration-previous"');
	expect(html).toContain('data-testid="calibration-next"');
	expect(html).toMatch(/aria-pressed="false"[^>]*>A</);
});

test("the review grid shows every label by pair and criterion; confirm is locked until every label is given", () => {
	const open = render(viewOf(false), "review");
	expect(open).toContain('data-testid="calibration-review"');
	expect((open.match(/class="cal-pick"/g) ?? []).length).toBe(PAIRS * 2);
	expect(open).toMatch(/data-testid="calibration-confirm" disabled=""/);
	const full = render(viewOf(true), "review");
	expect(full).not.toMatch(/data-testid="calibration-confirm" disabled/);
	expect((full.match(/>T</g) ?? []).length).toBe(PAIRS);
});

test("the agent's translations stand beside both outputs, A first, for the person alone", () => {
	const view = viewOf(false);
	const pairs = view.set?.pairs ?? [];
	for (const [at, pair] of pairs.entries())
		pair.translations = [`translated A ${at}`, `translated B ${at}`];
	const html = render(view, "pairs");
	expect(
		(html.match(/data-testid="calibration-translation"/g) ?? []).length,
	).toBe(2);
	expect(html).toMatch(
		/draft A \d<\/div><div class="cal-translated"[^>]*>translated A \d</,
	);
	expect(render(viewOf(false), "pairs")).not.toContain(
		"calibration-translation",
	);
});

test("a skip shows the person's words and not calibrated, no agreement", () => {
	const html = renderToStaticMarkup(
		<Standing
			view={{
				experiment: 3,
				state: "skipped",
				criteria: [],
				skipped: { words: "not today", at: "2026-12-18T12:00:00Z" },
			}}
			onLeft={() => {}}
			onDisagreements={() => {}}
		/>,
	);
	expect(html).toContain('data-testid="calibration-skipped"');
	expect(html).toContain("“not today”");
	expect(html).toContain("not calibrated");
	expect(html).not.toContain("AgreementTable");
});

test("GUI-2 (PO): the case's input stands behind a fold, for the person alone", () => {
	const view = viewOf(false);
	for (const pair of view.set?.pairs ?? [])
		pair.input = { topic: "the case's own topic" };
	const html = render(view, "pairs");
	expect(html).toContain('data-testid="case-input"');
	expect(html).toMatch(/<details[^>]*data-testid="case-input"/);
	expect(html).toContain("the case&#x27;s input");
	expect(html).toContain("the case&#x27;s own topic");
});

test("GP1 GUI-16: the head counts labels as the passes do, the review grid walks the first pass's order, a case drawn twice carries its pair id, a scale is never '??'", () => {
	const view = viewOf(false);
	// one label of 8: tone on pair 0
	const head = render(view, "pairs");
	expect(head).toMatch(
		/data-testid="calibration-progress"[^>]*>1 of 8 labels</,
	);
	expect(head).toMatch(/tone <span class="cal-faint">1\/4</);
	// the review grid in the first pass's order
	const review = render(view, "review");
	const rows = [...review.matchAll(/<td class="cal-cid">(c\d)/g)].map(
		(match) => match[1],
	);
	expect(rows).toEqual(
		(ordersOf(7, criteria, PAIRS).get("tone") ?? []).map((at) => `c${at}`),
	);
	// two pairs of one case: each says its id
	const twice = viewOf(false);
	const [first, second] = twice.set?.pairs ?? [];
	if (first && second) second.case = first.case;
	const both = render(twice, "review");
	expect(both).toContain('<span class="cal-pid"');
	expect(both).toMatch(/c0<span class="cal-pid"[^>]*>p0</);
	expect(both).not.toMatch(/c2<span class="cal-pid"/);
	// a criterion with a scale: its question ends on its own mark, never '??'
	const scaled = viewOf(false);
	const tone = scaled.set?.criteria[0];
	if (tone) tone.scale = ["1 bad", "5 good"];
	expect(render(scaled, "pairs")).not.toContain("??");
	expect(render(scaled, "pairs")).toContain(">scale</span>");
});

test("a grader agreeing on too few pairs reads so, never trusted", () => {
	const row = (trust: "trusted" | "too few pairs", n: number) =>
		renderToStaticMarkup(
			<Standing
				view={{
					experiment: 1,
					state: "done",
					criteria: [],
					agreement: [
						{
							criterion: "clear",
							n,
							agreement: 1,
							kappa: 1,
							kappaCi: [0.85, 1],
							confusion: {} as never,
							half: {} as never,
							trust,
						},
					],
				}}
				onLeft={() => {}}
				onDisagreements={() => {}}
			/>,
		);
	const few = row("too few pairs", 12);
	expect(few.match(/>too few pairs</g)).toHaveLength(2);
	expect(few).not.toContain(">trusted<");
	expect(row("trusted", 30).match(/>trusted</g)).toHaveLength(2);
});
