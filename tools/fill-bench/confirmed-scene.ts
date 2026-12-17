// Invented: an experiment whose keep was confirmed the new way (criterion-verdicts#D3, v1-Q1): the version names its
// targets, the human keeps it on a whole comparison, and a fresh comparison of the two bears it out, its evidence per
// criterion recorded; the baseline set back to the original after, so the version's own pane shows the confirmation. For tools/fill-bench: `bun tools/fill-bench/confirmed-scene.ts <out.json>`, then fill.ts with it.
const CITIES = ["Rome", "Oslo", "Lima", "Kyoto", "Porto", "Cairo"];
const CRITERIA = ["dates kept", "can be followed"];
/** Graded alone on anchors, a guardrail: what the rubric table shows of a single grader and a shield. */
const SINGLE = "no padding";
const ANCHORS = [
	"Mostly filler.",
	"Much filler.",
	"Some filler.",
	"One filler line.",
	"Every line says something.",
];
const at = (minute: number) =>
	new Date(
		Date.parse("2026-12-12T08:00:00.000Z") + minute * 60_000,
	).toISOString();

const versionOf = (key: string, words: string | null, minute: number) => ({
	key,
	words,
	...(words === null ? {} : { from: "today", targets: CRITERIA }),
	at: at(minute),
	system: `You write one day of a trip.${words ? `\n${words}.` : ""}`,
	replies: Object.fromEntries(
		CITIES.map((name) => [
			name,
			[1, 2, 3, 4, 5, 6].map(
				(nth) => `${words ?? "As recorded"}: ${name}, answer ${nth}.`,
			),
		]),
	),
});

/** The version wins every pair; `answers` are the answer numbers each side gives a case. */
const comparisonOf = (minute: number, answers: number[], fresh = false) => ({
	at: at(minute),
	ended: at(minute + 4),
	a: "dates",
	b: "today",
	kind: "full" as const,
	...(fresh ? { fresh: true } : {}),
	judges: 3,
	pairs: CITIES.flatMap((name, place) =>
		answers.map((nth, index) => ({
			case: name,
			a: nth,
			b: nth,
			first: (place + index) % 2 ? ("a" as const) : ("b" as const),
			judge: index + 1,
			better: "a" as const,
			why: "It keeps every date, in the order they come.",
			grades: {
				a: Object.fromEntries(CRITERIA.map((each) => [each, 4])),
				b: Object.fromEntries(CRITERIA.map((each) => [each, 3])),
			},
			// the guardrail is its single grader's, each reply alone: read, so it can hold (v1-F27)
			single: { a: { [SINGLE]: 5 }, b: { [SINGLE]: 4 } },
		})),
	),
});

const question = "Does a traveller keep every date of the plan?";
export const confirmedScenes = {
	experiments: [
		{
			question,
			opened: at(-10),
			mandate: {
				question,
				good: "every date is kept, and it can be followed",
				checks: [
					...CRITERIA.map((name) => ({
						name,
						passesWhen: `${name}?`,
						grader: "pairwise",
					})),
					{
						name: SINGLE,
						passesWhen: "Does every line say something?",
						grader: "single",
						guardrail: true,
						scale: ANCHORS,
						brief: "Read the plan alone and mark each line that says nothing.",
					},
					{
						name: "short",
						passesWhen: "at most 120 words",
						grader: "script",
						script: "max-words 120",
					},
				],
				judge: {
					name: "trip-judge@6acd",
					text: "You are a traveller who reads two plans for one day and keeps the one you would follow.",
				},
				read: ["response.content[0].text"],
				budget: 5,
				involve: { mode: "at-end" },
				peers: [],
			},
			cases: Object.fromEntries(
				CITIES.map((name) => [
					name,
					{ messages: [{ role: "user", text: `A day in ${name}, please.` }] },
				]),
			),
			versions: [
				versionOf("today", null, -5),
				versionOf("dates", "The dates in a list", 0),
			],
			comparisons: [
				comparisonOf(10, [1, 2, 3]),
				comparisonOf(40, [4, 5, 6], true),
			],
			decisions: [
				{
					version: "dates",
					kind: "keep",
					at: at(20),
					words: "every date is kept",
					humanWords: "yes, keep the dates in a list",
					basis: { on: "comparison", n: 1 },
					comparison: 1,
				},
			],
			// compared against the original again: the kept version is no baseline, its confirmation shows on it
			against: [{ version: "today", at: at(50) }],
		},
	],
};

if (import.meta.main) {
	const out = process.argv[2];
	if (!out) throw new Error("give the file to write the scene to");
	await Bun.write(out, JSON.stringify(confirmedScenes));
}
