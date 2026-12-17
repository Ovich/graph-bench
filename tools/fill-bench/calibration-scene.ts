// Invented: an experiment running, its self-check held, and the person's calibration of its graders done
// (criterion-verdicts#D4–D7): 30 baseline pairs drawn by the product (15 by lot, 15 where the judges split), labelled per
// criterion, the grader trusted on two criteria and not on "dates kept", whose disagreements show with the grader's why.
// Nothing is sent and no label reaches a judge's file (D6). For tools/fill-bench:
// `bun tools/fill-bench/calibration-scene.ts <out.json>`, then fill.ts with it.
const CITIES = [
	"Rome",
	"Oslo",
	"Lima",
	"Kyoto",
	"Porto",
	"Cairo",
	"Quito",
	"Hanoi",
	"Bergen",
	"Seville",
];
const PAIRWISE = ["dates kept", "can be followed"];
/** Graded alone on anchors: a single grader's flags are its why. */
const SINGLE = "no padding";
const ANCHORS = [
	"Mostly filler.",
	"Much filler.",
	"Some filler.",
	"One filler line.",
	"Every line says something.",
];
const ANSWERS = [1, 2, 3];
const at = (minute: number) =>
	new Date(
		Date.parse("2026-12-15T08:00:00.000Z") + minute * 60_000,
	).toISOString();

const versionOf = (key: string, words: string | null, minute: number) => ({
	key,
	words,
	...(words === null ? {} : { from: "today", targets: PAIRWISE }),
	at: at(minute),
	system: `You write one day of a trip.${words ? `\n${words}.` : ""}`,
	replies: Object.fromEntries(
		CITIES.map((name) => [
			name,
			ANSWERS.map((nth) =>
				words === null
					? `${name}, day ${nth}: museum at 9, then lunch, then the old town.`
					: `${name}, day ${nth}:\n- 9:00 museum\n- 13:00 lunch\n- 16:00 the old town`,
			),
		]),
	),
});

/** The pairwise judge's pick on a criterion, in the reply order it read (`1` first): mostly the version, some ties. */
const criterionOf = (
	place: number,
	criterion: string,
	versionFirst: boolean,
) => {
	const isTie = (place + criterion.length) % 5 === 0;
	const version = versionFirst ? "1" : "2";
	const original = versionFirst ? "2" : "1";
	return isTie
		? {
				pick: "tie" as const,
				why: `${version} and ${original} keep the same dates.`,
			}
		: {
				pick: "a" as const,
				why: `${version}: every date in its own line; ${original}: drops the 16:00 visit.`,
			};
};

/** The version against the baseline on every case, 3 answers each: 30 pairs a judge read. */
const pairs = CITIES.flatMap((name, city) =>
	ANSWERS.map((nth, index) => {
		const place = city * ANSWERS.length + index;
		const first = place % 2 ? ("a" as const) : ("b" as const);
		return {
			case: name,
			a: nth,
			b: nth,
			first,
			judge: index + 1,
			criteria: Object.fromEntries(
				PAIRWISE.map((criterion) => [
					criterion,
					criterionOf(place, criterion, first === "a"),
				]),
			),
			grades: {
				a: Object.fromEntries(
					PAIRWISE.map((each) => [each, place % 3 ? 4 : 3]),
				),
				b: Object.fromEntries(PAIRWISE.map((each) => [each, 3])),
			},
			single: {
				a: { [SINGLE]: { grade: 4 } },
				b: {
					[SINGLE]: {
						grade: place % 4 ? 3 : 4,
						flags: [
							{ text: "a day to remember", why: "says nothing of the day" },
						],
					},
				},
			},
		};
	}),
);

const question = "Does a traveller keep every date of the plan?";
export const calibrationScenes = {
	experiments: [
		{
			scene: "calibration done: dates kept not trusted",
			question,
			opened: at(-10),
			mandate: {
				question,
				good: "every date is kept, and it can be followed",
				checks: [
					...PAIRWISE.map((name) => ({
						name,
						passesWhen: `${name}?`,
						grader: "pairwise",
					})),
					{
						name: SINGLE,
						passesWhen: "Does every line say something?",
						grader: "single",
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
				// the self-check held: no pair a judge has to read, so none is drawn for the person
				{
					at: at(5),
					ended: at(8),
					a: "today",
					b: "today",
					kind: "selfCheck" as const,
					selfCheck: "passed" as const,
					judges: 1,
					pairs: [],
				},
				{
					at: at(10),
					ended: at(14),
					a: "dates",
					b: "today",
					kind: "full" as const,
					judges: 3,
					pairs,
				},
			],
			decisions: [],
			// the person agrees with the grader but on 12 pairs of dates kept, 2 of can be followed, 3 of no padding
			calibration: {
				disagree: { "dates kept": 12, "can be followed": 2, [SINGLE]: 3 },
			},
		},
	],
};

if (import.meta.main) {
	const out = process.argv[2];
	if (!out) throw new Error("give the file to write the scene to");
	await Bun.write(out, JSON.stringify(calibrationScenes));
}
