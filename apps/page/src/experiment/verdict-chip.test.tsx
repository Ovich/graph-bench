// SQ8 (sequential-testing §4.0, §4.1 Change 1): the verdict chip of each variant, its tip's words and line, a halt's words
// added; the NoiseTip it opens on hover, focus and tap.
import { expect, test } from "bun:test";
import type { RoundView, WaveView } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { NoiseTip, noiseTipAfter } from "../lib/noise-tip";
import { VerdictChip, verdictChipTipOf } from "./verdict-chip";

const wave = (
	at: number,
	state: WaveView["state"],
	more: Partial<WaveView> = {},
): WaveView => ({
	wave: at,
	conversations: [],
	cases: [],
	replays: { done: 0, of: 0 },
	judgments: { done: 0, of: 0 },
	state,
	...more,
});

const roundOf = (more: Partial<RoundView>): RoundView => ({
	waves: [
		wave(0, "judged"),
		wave(1, "judged"),
		wave(2, "judged"),
		wave(3, "judged"),
	],
	replays: { done: 63, of: 63 },
	judgments: { done: 504, of: 504 },
	startedAt: "2026-12-23T13:41:00.000Z",
	outcome: { kind: "verdict", word: "can't tell", final: true },
	...more,
});

/** §4.0's variants as the overview tells them. */
const VARIANTS = {
	A: roundOf({
		waves: [
			wave(0, "judged"),
			wave(1, "judged", { decidedStop: true }),
			wave(2, "not replayed"),
			wave(3, "not replayed"),
		],
		stopped: {
			afterWave: 1,
			why: "futility",
			notReplayed: {
				conversations: 4,
				cases: 12,
				replays: 32,
				judgments: 256,
			},
		},
		outcome: { kind: "steer", word: "better out of reach", final: true },
		next: { kind: "show", line: "gbench show v2 --not-won" },
	}),
	B: roundOf({
		waves: [
			wave(0, "judged"),
			wave(1, "judged"),
			wave(2, "judging"),
			wave(3, "waiting"),
		],
		outcome: { kind: "steer", word: "judging", final: false },
	}),
	C: roundOf({
		outcome: { kind: "verdict", word: "better", final: true },
		next: { kind: "finish", line: "gbench finish v2" },
	}),
	D: roundOf({
		full: true,
		outOfReachAfter: 1,
		outcome: { kind: "verdict", word: "worse", final: true },
	}),
	E: roundOf({
		quick: true,
		waves: [
			wave(0, "judged"),
			wave(1, "not replayed"),
			wave(2, "not replayed"),
			wave(3, "not replayed"),
		],
		outcome: {
			kind: "steer",
			word: "quick look · not a verdict",
			final: false,
		},
		next: { kind: "try", line: "gbench try v2" },
	}),
};

const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, "")
		.replaceAll(/\s+/g, " ")
		.trim();

const chipOf = (round: RoundView, more = {}) =>
	renderToStaticMarkup(<VerdictChip round={round} version="v2" {...more} />);

test("SQ8: the chip of each §4.0 variant, its mark, word and tone: never worse's tone for a stop", () => {
	const faces = Object.values(VARIANTS).map((round) => {
		const html = chipOf(round);
		return `${textOf(html)} | ${/tone-(\w+)/.exec(html)?.[1]}`;
	});
	expect(faces).toEqual([
		"~ better out of reach | plain",
		"· judging | plain",
		"▲ better | ok",
		"▼ worse | err",
		"quick look · not a verdict | plain",
	]);
	const html = chipOf(VARIANTS.C);
	expect(html).toMatch(/^<button type="button" class="noise-tip-mark xp-tag/);
	expect(html).toContain('data-component="VerdictChip"');
	// the mark is the product's; the word is what is read
	expect(html).toContain('<span aria-hidden="true">▲ </span>better');
	// its tip is drawn once pointed at, reached or tapped
	expect(html).not.toContain("NoiseTip");
});

test("SQ8: a guard's stop reads ~ stopped: <guard> breached, in the plain tone", () => {
	const html = chipOf(
		roundOf({
			stopped: {
				afterWave: 1,
				why: "guard",
				guard: "no-first-person",
				notReplayed: {
					conversations: 4,
					cases: 12,
					replays: 32,
					judgments: 256,
				},
			},
			outcome: {
				kind: "steer",
				word: "stopped: no-first-person breached",
				final: true,
			},
		}),
	);
	expect(textOf(html)).toBe("~ stopped: no-first-person breached");
	expect(html).toContain("tone-plain");
});

test("SQ8: the chip's tip says why and hands over the line to run next", () => {
	const tipOf = (round: RoundView, confirmationsLeft?: number) =>
		verdictChipTipOf({ round, version: "v2", confirmationsLeft });
	expect(tipOf(VARIANTS.A)).toEqual({
		title: "~ better out of reach · v2",
		says: [
			"v2 can't beat the original any more: even if the 4 conversations left all went v2's way, the interval's low end would stay at or under 0.",
			"stopped: better out of reach · commit a new idea, then gbench try",
		],
		commands: ["gbench show v2 --not-won"],
	});
	expect(tipOf(VARIANTS.C, 2)).toEqual({
		title: "▲ better · v2",
		says: ["confirm with gbench finish v2 · confirmations left: 2"],
		commands: ["gbench finish v2"],
	});
	expect(tipOf(VARIANTS.C).says).toEqual([
		"confirm with gbench finish v2 · none held back: new replays stand in",
	]);
	expect(tipOf(VARIANTS.B)).toEqual({
		title: "· judging · v2",
		says: [
			"Wave 2 of 3 is with the judges.",
			"Better is still in reach; the verdict comes after the last wave.",
		],
	});
	expect(tipOf(VARIANTS.D).says).toEqual([
		"--full: no early stop; better was out of reach after wave 1",
	]);
	expect(tipOf(VARIANTS.E).commands).toEqual(["gbench try v2"]);
	expect(tipOf(VARIANTS.E).title).toBe("quick look · not a verdict · v2");
});

test("SQ8: the tip on hover, focus and tap: shown while pointed at or reached, pinned by a tap until closed", () => {
	expect(noiseTipAfter("closed", "point")).toBe("shown");
	expect(noiseTipAfter("shown", "leave")).toBe("closed");
	expect(noiseTipAfter("closed", "focus")).toBe("shown");
	expect(noiseTipAfter("shown", "blur")).toBe("closed");
	// a tap pins it (on touch, the first tap), the pointer leaving keeps it
	expect(noiseTipAfter("closed", "tap")).toBe("pinned");
	expect(noiseTipAfter("shown", "tap")).toBe("pinned");
	expect(noiseTipAfter("pinned", "leave")).toBe("pinned");
	expect(noiseTipAfter("pinned", "blur")).toBe("pinned");
	// ×, Escape or a press outside closes it; so does a second tap
	expect(noiseTipAfter("pinned", "close")).toBe("closed");
	expect(noiseTipAfter("pinned", "tap")).toBe("closed");
});

test("SQ8: a mark with a NoiseTip is a button, told when its tip is pinned", () => {
	const html = renderToStaticMarkup(
		<NoiseTip tip={{ title: "Δ" }} component="DeltaHead" label="delta">
			Δ
		</NoiseTip>,
	);
	expect(html).toBe(
		'<button type="button" class="noise-tip-mark " data-component="DeltaHead" aria-label="delta" aria-expanded="false">Δ</button>',
	);
});
