// What a note never keeps, and what stays readable in it.
import { expect, test } from "bun:test";
import { cleaned, leftWords, type PrivateName } from "./left-out";

const HOME = "C:\\Users\\ana maria";
const names: PrivateName[] = [
	{ of: "project", name: "desk-app" },
	{ of: "graph", name: "support" },
	{ of: "graph", name: "run" },
	{ of: "step", name: "refund" },
	{ of: "step", name: "refund_triage" },
	{ of: "case", name: "late parcel" },
	{ of: "case", name: "show" },
	{ of: "case", name: "path" },
];
const clean = (text: string) => cleaned(text, { names, folders: [HOME] });
const kept = (text: string) => clean(text).text;

test("the prototype's note: a run, a step and a path, counted in the order they stand", () => {
	const { text, left } = clean(
		"case refused support/r41 twice: refund_triage reads C:\\Users\\ana\\desk\\rules.json, which wasn't said",
	);
	expect(text).toBe(
		"case refused <a run> twice: <a step> reads <a path>, which wasn't said",
	);
	expect(leftWords(left)).toBe("1 run, 1 step, 1 path");
});

test("paths, as Windows, POSIX and a home write them; the sentence around them stays", () => {
	for (const path of [
		"C:\\Users\\ana\\rules.json",
		"C:\\Users\\Ana M\\My desk\\rules.json",
		"D:/work/desk/rules.json:12",
		"\\\\server\\share\\rules.json",
		"/home/ana/rules.json",
		"/c/Users/ana/rules.json",
		"~/desk/rules.json",
		"$HOME/desk",
		"%USERPROFILE%\\desk",
		"./src/rules.ts",
		"./src",
		"..\\rules.ts",
		"src/agents/rules.ts",
		"src/agents/SupportDesk2/rules/refunds.ts",
		"src\\agents",
		`${HOME}\\desk`,
		HOME.replaceAll("\\", "/"),
	]) {
		expect(kept(`it reads ${path}, then stops.`)).toBe(
			"it reads <a path>, then stops.",
		);
		expect(kept(`it reads ${path}.`)).toBe("it reads <a path>.");
	}
	expect(kept('it reads "/home/ana/My desk/rules.json" twice')).toBe(
		'it reads "<a path>" twice',
	);
	for (const said of [
		"yes/no, and/or. But not 1/2",
		"v1/r12 and original/r3 in 0.4.25",
	])
		expect(kept(said)).toBe(said);
});

test("keys and long secrets, by their own form or the word before them", () => {
	const letters = "aB3".repeat(12);
	for (const [given, left] of [
		[`sk-ant-api03-${letters}`, "<a key>"],
		[`ghp_${letters}`, "<a key>"],
		[letters, "<a key>"],
		["sk-short-a1b2c3", "<a key>"],
		[`AKIA${"A1B2".repeat(4)}`.slice(0, 19), "<a key>"],
		["a1b2".repeat(6), "<a key>"],
		["aB3+/".repeat(8), "<a key>"],
		["-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----", "<a key>"],
		["DB_PASSWORD=correcthorse", "DB_PASSWORD=<a key>"],
		['"api_key": "x1y2"', '"api_key": "<a key>"'],
		["Authorization: Bearer abcdef", "Authorization: Bearer <a key>"],
		["1b671a64-40d5-491e-99b0-da01ff1f3341", "<a run>"],
	] as const)
		expect(kept(`it sent ${given} there`)).toBe(`it sent ${left} there`);
	// no secret: a model's name, a setting's, a sentence
	for (const said of [
		"claude-haiku-4-5-20251001 has no price",
		"GBENCH_ANTHROPIC_API_KEY is not read",
		"one key: the version",
	])
		expect(kept(said)).toBe(said);
});

test("email and web addresses", () => {
	expect(kept("ask ana@example.com.")).toBe("ask <an email>.");
	for (const address of [
		"https://ana:pw@desk.example.com/a?b=c",
		"http://localhost:47123/#support/r1",
		"gbench://desk-app/support/r41",
		"git@github.com:ana/desk.git",
		"desk.example.com/help",
		"10.0.0.12:8080",
	])
		expect(kept(`it opened ${address}, twice`)).toBe(
			"it opened <an address>, twice",
		);
	expect(kept("npx -y graph-bench@0.4.25 show")).toContain("@0.4.25");
});

test("the records' names, however their words are joined, the longer before one that begins it", () => {
	expect(
		kept("Desk-App: refund-triage, refund triage and refundTriage, not refund"),
	).toBe("<the project>: <a step>, <a step> and <a step>, not <a step>");
	expect(kept("late-parcel in support, unsupported")).toBe(
		"<a case> in <a graph>, unsupported",
	);
});

test("the bench's own words stay, whatever is named as they are; such a graph's address goes", () => {
	for (const said of [
		"gbench run then gbench show --case, for a run",
		"run refused it, show said nothing",
	])
		expect(kept(said)).toBe(said);
	expect(kept("gbench show run/r41/0002")).toBe("gbench show <a run>");
});

test("a text cleaned once is the same cleaned again", () => {
	const once = kept("support/r41: refund reads ~/desk/rules.json of desk-app");
	expect(clean(once)).toEqual({
		text: once,
		left: { run: 1, step: 1, path: 1, project: 1 },
	});
});
