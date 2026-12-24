// The cases a version was not tried on, under its own; and its judging in part, said beside its result (D28).
import { expect, test } from "bun:test";
import type { CaseSummary, PairRow, UntriedCase } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import type { CaseFilter } from "./case-filters";
import { CaseList, useCaseChoice } from "./case-list";
import { versionNamed } from "./experiment.fixture";
import { PartlyWords } from "./version-list";
import { inWaves } from "./wave-band";

const tried: CaseSummary = {
	case: "r3",
	pairs: 1,
	deltas: [],
	spread: { value: 0 },
	unstable: false,
	picked: true,
};
const pairs: PairRow[] = [{ id: "p1", case: "r3", readings: [] }];
const recorded = { opens: "Hello there", said: "", at: "2026-12-24T10:00:00Z" };
const untried: UntriedCase[] = [
	{ case: "r8", recorded: { ...recorded, title: "Night shift" } },
	{ case: "r7", original: "judged", recorded },
];

function Listed(props: {
	untried?: UntriedCase[];
	b?: string;
	filter?: CaseFilter;
	isEnded?: boolean;
	inRound?: string[] | undefined;
}) {
	const choice = useCaseChoice("v", pairs, [tried]);
	return (
		<CaseList
			pairs={pairs}
			cases={[tried]}
			threads={1}
			untried={props.untried}
			isEnded={props.isEnded ?? false}
			inRound={props.inRound}
			a="original"
			b={props.b ?? "v1"}
			unanswered="not judged yet"
			questions={new Map()}
			choice={props.filter ? { ...choice, filter: props.filter } : choice}
			onPair={() => {}}
		/>
	);
}
const textOf = (html: string) =>
	html
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();

test("every other case under its own: its name, whose it is, what the original has there; the head counts them all", () => {
	const text = textOf(renderToStaticMarkup(<Listed untried={untried} />));
	expect(text).toContain("1 of 3 cases tried");
	expect(text).not.toContain("1 case, picked");
	expect(text).toContain("Next: 2 cases not tried by v1 yet");
	// a line each, those the original is judged on first
	expect(text).toContain(
		"r7 “Hello there” the original: judged not tried by v1 r8 Night shift not tried by v1",
	);
});

test("tried on all: the head as it was, no group; a filter by result leaves the others out", () => {
	const all = textOf(renderToStaticMarkup(<Listed />));
	expect(all).toContain("1 case, picked");
	expect(all).not.toContain("not tried");
	expect(
		textOf(
			renderToStaticMarkup(
				<Listed untried={untried} filter={{ unstable: true } as CaseFilter} />,
			),
		),
	).not.toContain("not tried");
});

test("the original's own screen: those it never ran on", () => {
	const text = textOf(
		renderToStaticMarkup(<Listed b="original" untried={untried.slice(1)} />),
	);
	expect(text).toContain("Next: 1 case not tried by the original yet");
});

test("a line at work: its cases marked, the newest wave first, and counted beside those it doesn't run; at rest no mark, the same order", () => {
	const listed = (inRound?: string[]) =>
		renderToStaticMarkup(<Listed untried={untried} inRound={inRound} />);
	const text = textOf(listed(["r3"]));
	expect(text).toContain("1 in this round · 2 not tried by v1 yet");
	expect(text).toContain("r3 picked in this round");
	expect(listed(["r3"])).toContain('class="xp-case in-round"');
	expect(textOf(listed())).not.toContain("in this round");
	const one: PairRow = { id: "p1", case: "r1", readings: [] };
	const two: PairRow = { id: "p2", case: "r2", readings: [] };
	const waves = inWaves(
		[
			["r1", [one]],
			["r2", [two]],
		],
		[one, two],
		[[{ case: "r1", from: 0, to: 1 }], [{ case: "r2", from: 0, to: 1 }]],
	);
	expect(waves.map(({ n }) => n)).toEqual([2, 1]);
	expect(
		textOf(
			renderToStaticMarkup(
				<PartlyWords
					version={versionNamed("v1", {
						inRound: ["r3", "r4"],
						progress: { doing: "replaying", done: 1, of: 6 },
					})}
				/>,
			),
		),
	).toBe("2 in this round");
});

test("an experiment ended says what wasn't tried, and no next", () => {
	const text = textOf(
		renderToStaticMarkup(<Listed untried={untried} isEnded />),
	);
	expect(text).toContain("2 cases not tried by v1");
	expect(text).not.toContain("Next:");
	expect(text).not.toContain("by v1 yet");
});

test("judged in part: of how many cases, its tip what is missing; nothing while a line is at work on it", () => {
	const partly = { judged: 1, of: 12, untried: 9, unjudged: 2 };
	const html = renderToStaticMarkup(
		<PartlyWords version={versionNamed("v1", { partly })} />,
	);
	expect(textOf(html)).toBe("partial · 1 of 12 cases");
	expect(html).toContain(
		'title="1 of 12 cases judged\n9 not tried\n2 replayed, not judged"',
	);
	expect(
		renderToStaticMarkup(<PartlyWords version={versionNamed("v1")} />),
	).toBe("");
	expect(
		renderToStaticMarkup(
			<PartlyWords
				version={versionNamed("v1", {
					partly,
					progress: { doing: "replaying", done: 1, of: 9 },
				})}
			/>,
		),
	).toBe("");
});
