// The one loader (loading-states, the person's change: the animation alone): a pane being read shows the 5-node graph
// centred, after 150 ms, its words in a polite live region, one long-wait line after 10 s; aria-busy while it reads.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { followLoadingStages, LoadingAt, loadingAtAfter } from "./loading";

test("nothing for 150 ms, then the mark and its words, then the long-wait line at 10 s", () => {
	expect(loadingAtAfter(0)).toBe("wait");
	expect(loadingAtAfter(149)).toBe("wait");
	expect(loadingAtAfter(150)).toBe("shown");
	expect(loadingAtAfter(9_999)).toBe("shown");
	expect(loadingAtAfter(10_000)).toBe("long");
});

test("the loader's own timers tell each stage by that same timing, from the read's start, and stop with it", () => {
	let now = 1_000;
	const pending: { at: number; fire: () => void; isCleared: boolean }[] = [];
	const clock = {
		now: () => now,
		after: (ms: number, fire: () => void) => {
			const timer = { at: now + ms, fire, isCleared: false };
			pending.push(timer);
			return () => {
				timer.isCleared = true;
			};
		},
	};
	const advanceTo = (ms: number) => {
		now = 1_000 + ms;
		for (const timer of pending.splice(0))
			if (timer.isCleared) continue;
			else if (timer.at <= now) timer.fire();
			else pending.push(timer);
	};
	const told: string[] = [];
	const stop = followLoadingStages((stage) => told.push(stage), clock);
	advanceTo(149);
	expect(told).toEqual([]);
	advanceTo(150);
	expect(told).toEqual(["shown"]);
	advanceTo(9_999);
	expect(told).toEqual(["shown"]);
	advanceTo(10_000);
	expect(told).toEqual(["shown", "long"]);
	// stopped (the read done) before its first stage: nothing told
	const stopped: string[] = [];
	followLoadingStages((stage) => stopped.push(stage), clock)();
	advanceTo(20_000);
	expect(stopped).toEqual([]);
	stop();
});

const at = (stage: "wait" | "shown" | "long", extra: { long?: false } = {}) =>
	renderToStaticMarkup(
		<LoadingAt
			at={stage}
			what="reading v2…"
			testId="overview-loading"
			{...extra}
		/>,
	);

test("a fast read says nothing: the space is kept, no words reach the live region", () => {
	const html = at("wait");
	expect(html).toContain('data-at="wait"');
	expect(html).toContain('aria-busy="true"');
	expect(html).toContain('data-testid="overview-loading"');
	expect(html).not.toContain("reading v2…");
	expect(html).not.toContain("taking long");
});

test("at 150 ms: the graph mark, hidden from readers, and its words, said once politely", () => {
	const html = at("shown");
	expect(html).toMatch(
		/<svg[^>]*data-component="LoadingMark"[^>]*aria-hidden="true"/,
	);
	expect(html.match(/class="[^"]*\bloading-node\b/g)).toHaveLength(5);
	expect(html).toMatch(/role="status"[^>]*aria-live="polite"[^>]*>reading v2…/);
	expect(html).not.toContain("taking long");
	expect(html).not.toMatch(/<button|tabindex/);
});

test("at 10 s, one line: the bench may be busy, gbench shows why; none where nothing is read from the bench", () => {
	expect(at("long")).toContain(
		"this is taking long: <code>gbench</code> shows why",
	);
	expect(at("long", { long: false })).not.toContain("taking long");
});

const sheet = await Bun.file(new URL("./loading.css", import.meta.url)).text();

test("under reduced motion the mark is still, its top-middle node lit", () => {
	const still = sheet.slice(sheet.indexOf("@media (prefers-reduced-motion"));
	expect(still).toContain("animation: none");
	expect(still).toMatch(/\.loading-node-top[^{]*\{[^}]*stroke: var\(--acc\)/);
});

test("its rules are its own: every selector starts at the loader, none global", () => {
	const selectors = sheet
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "")
		.replace(/@media[^{]*\{/g, "")
		.split("}")
		.map((rule) => rule.split("{")[0]?.trim() ?? "")
		.filter(Boolean)
		.flatMap((list) => list.split(",").map((each) => each.trim()));
	expect(selectors.length).toBeGreaterThan(3);
	for (const selector of selectors)
		expect(selector, selector).toMatch(/^\[data-component="Loading(Mark)?"\]/);
});
