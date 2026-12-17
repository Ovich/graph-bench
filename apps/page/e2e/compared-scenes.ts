// Invented: an experiment worked for a day, as records for tools/fill-bench. Eight cases, three answers of each version, and
// the judges' picks; every number the page then shows is worked out by the bench from them.
const CITIES = [
	"Rome",
	"Oslo",
	"Lima",
	"Kyoto",
	"Porto",
	"Cairo",
	"Quito",
	"Tunis",
];
const CRITERIA = ["dates kept", "can be followed"];
const ORIGINAL = "today";
/** What each is called, and how many of its eight cases it wins against the one to beat. */
const VERSIONS: [key: string, words: string, won: number][] = [
	["short", "The length limit first", 4],
	["bare", "No examples", 0],
	["dates", "The dates in a list", 8],
	["lines", "One line per stop", 4],
	["budget", "A word budget for each stop", 3],
	["two", "Two examples, not three", 4],
	["count", "The dates counted before writing", 5],
	["role", "No role line", 3],
	["closed", "What is closed said first", 8],
	["walk", "The walking times said", 4],
];
const at = (minute: number) =>
	new Date(
		Date.parse("2026-12-10T08:00:00.000Z") + minute * 60_000,
	).toISOString();

type Side = "a" | "b";
const gradesOf = (wins: boolean) =>
	Object.fromEntries(
		CRITERIA.map((name, index) => [name, (wins ? 8 : 5) + (index % 2)]),
	);

function comparisonOf(index: number, reference: string) {
	const [key, , won] = VERSIONS[index] as (typeof VERSIONS)[number];
	const isOut = key === "walk";
	return {
		at: at(index * 20 + 10),
		...(isOut ? {} : { ended: at(index * 20 + 14) }),
		a: key,
		b: reference,
		kind: "full",
		judges: 3,
		pairs: CITIES.flatMap((name, place) =>
			[1, 2, 3].map((nth) => {
				const wins = place < won;
				const isPicked = !isOut || nth === 1;
				return {
					case: name,
					a: nth,
					b: nth,
					first: ((place + nth) % 2 ? "a" : "b") as Side,
					judge: nth,
					...(isPicked
						? {
								better: wins ? "a" : "b",
								why: wins
									? "It keeps every date."
									: "The other can be followed in the street.",
								grades: { a: gradesOf(wins), b: gradesOf(!wins) },
							}
						: {}),
				};
			}),
		),
	};
}

const rubricOf = (dates: string) => ({
	good: "every date is kept, and it can be followed",
	checks: CRITERIA.map((name, index) => ({
		name,
		passesWhen: index ? `${name}?` : dates,
		grader: "pairwise",
	})),
});
const experimentOf = (question: string, opened: number) => ({
	question,
	opened: at(opened),
	mandate: {
		question,
		...rubricOf("dates kept?"),
		read: ["response.content[0].text"],
		budget: 5,
		involve: { mode: "at-end" },
		peers: [],
	},
	cases: Object.fromEntries(
		CITIES.map((name) => [
			name,
			{
				messages: [{ role: "user", text: `A day in ${name}, please.` }],
				source: "The museum shuts at 14:00.",
			},
		]),
	),
	decisions: [] as object[],
	comparisons: [] as object[],
});
const versionOf = (key: string, words: string | null, minute: number) => ({
	key,
	words,
	...(key === ORIGINAL ? {} : { from: ORIGINAL }),
	at: at(minute),
	system: `You write one day of a trip.${words ? `\n${words}.` : ""}`,
	replies: Object.fromEntries(
		CITIES.map((name, place) => [
			name,
			[1, 2, 3].map(
				(nth) =>
					`${words ?? "As recorded"}: ${name}, answer ${nth}.${key === "closed" && place === 2 ? " Take the tram." : ""}`,
			),
		]),
	),
});

export const scenes = {
	experiments: [
		{
			...experimentOf("Which opening does a traveller read on from?", -60),
			versions: [
				versionOf(ORIGINAL, null, -50),
				versionOf("first", "The hour first", -40),
			],
		},
		{
			...experimentOf("Which day plan would a traveller rather follow?", -10),
			versions: [
				versionOf(ORIGINAL, null, -5),
				...VERSIONS.map(([key, words], index) =>
					versionOf(key, words, index * 20),
				),
			],
			comparisons: VERSIONS.map((_, index) =>
				comparisonOf(index, index < 3 ? ORIGINAL : "dates"),
			),
			decisions: [
				{
					version: "bare",
					kind: "drop",
					at: at(35),
					words: "one date in two is lost",
					basis: { on: "comparison", n: 2 },
					comparison: 2,
				},
				{
					version: "dates",
					kind: "keep",
					at: at(55),
					words: "every date is kept",
					humanWords: "yes, the dates in a list",
					basis: { on: "comparison", n: 3 },
					comparison: 3,
				},
				{
					version: "closed",
					kind: "keep",
					at: at(176),
					words: "what is shut no longer ruins an afternoon",
					waits: true,
					basis: { on: "comparison", n: 9 },
					comparison: 9,
				},
			],
		},
		// what is graded changed between its two comparisons
		{
			...experimentOf("Which plan spares a traveller with luggage?", -90),
			// the one before it stays the one the agent works on
			ended: at(80),
			mandate: {
				...experimentOf("Which plan spares a traveller with luggage?", 0)
					.mandate,
				rubrics: [
					{ ...rubricOf("dates kept?"), at: at(-90), humanWords: "go" },
					{
						...rubricOf("dates and hours kept?"),
						at: at(45),
						why: "an hour lost is a train missed",
						humanWords: "yes, the hours too",
					},
				],
			},
			versions: [
				versionOf(ORIGINAL, null, -80),
				versionOf("dates", "The dates in a list", -70),
				versionOf("lines", "One line per stop", 46),
			],
			comparisons: [
				{ ...comparisonOf(2, ORIGINAL), at: at(20), ended: at(24), rubric: 1 },
				{ ...comparisonOf(3, "dates"), at: at(60), ended: at(64), rubric: 2 },
			],
			decisions: [
				{
					version: "dates",
					kind: "keep",
					at: at(30),
					words: "every date is kept",
					humanWords: "yes",
					basis: { on: "comparison", n: 1 },
					comparison: 1,
				},
			],
		},
	],
	labs: [
		{
			name: "cold",
			messages: [{ role: "user", text: "Say how you answer." }],
			replies: ["In a few words."],
			at: at(0),
		},
	],
};
