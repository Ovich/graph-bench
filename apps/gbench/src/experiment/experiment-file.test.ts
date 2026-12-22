// The file an experiment is, read: its four kinds of question, who decided each line, and every fault at once, each at its
// line.
import { expect, test } from "bun:test";
import { readExperimentFile } from "./experiment-file";

const WHOLE = `person:
  see: Customers learn when their order arrives
  final: support/send_reply
  work_on: support/write_reply
  must not worsen:
    short: { check: words 10-45 }
agent:
  cases: { from: recording:3 }
  at the final step:
    better:
      answers: Which reply leaves no question to ask?
  better:
    says when: Which reply tells the customer sooner?
  must not worsen:
    facts: { yes or no: Does it promise only what the shop can keep? }
    tone:
      grade: How warm is it?
      1: cold
      2: flat
      3: fair
      4: warm
      5: warmest
  read: reply-with-question
  references: references.yaml
  good enough: the day in 9 replies of 10
  may pay for: [claude-haiku-5-5]
  safe to replay: [write_reply, send_reply]
  disputed: [r4]
`;

test("every line read; a question in each of its four forms, on the step worked on or the one finally seen; who decided it is where it stands", () => {
	const { file, faults } = readExperimentFile(WHOLE);
	expect(faults).toEqual([]);
	expect(file).toMatchObject({
		see: "Customers learn when their order arrives",
		workOn: { graph: "support", step: "write_reply" },
		final: { graph: "support", step: "send_reply" },
		cases: { from: "recording:3" },
		read: "reply-with-question",
		references: "references.yaml",
		goodEnough: "the day in 9 replies of 10",
		mayPayFor: ["claude-haiku-5-5"],
		safeToReplay: ["write_reply", "send_reply"],
		disputed: ["r4"],
	});
	expect(file?.better).toEqual([
		{
			name: "says when",
			asks: "Which reply tells the customer sooner?",
			grader: "pairwise",
			nodes: ["write_reply"],
			reader: "reply-with-question",
		},
	]);
	expect(
		file?.mustNotWorsen.map(({ name, grader, guardrail }) => [
			name,
			grader,
			guardrail,
		]),
	).toEqual([
		["short", "programmatic", true],
		["facts", "yes or no", true],
		["tone", "single", true],
	]);
	expect(file?.mustNotWorsen.map(({ nodes }) => nodes)).toEqual(
		Array(3).fill(["write_reply"]),
	);
	expect(file?.mustNotWorsen[2]?.scale).toEqual([
		"cold",
		"flat",
		"fair",
		"warm",
		"warmest",
	]);
	expect(file?.atFinal?.better[0]?.nodes).toEqual(["send_reply"]);
	expect(file?.by).toMatchObject({
		see: "person",
		work_on: "person",
		short: "person",
		"says when": "agent",
		facts: "agent",
		answers: "agent",
	});
});

/** `line: why`, for each fault in the text. */
const faultsIn = (text: string) =>
	readExperimentFile(text).faults.map(({ line, why }) => `${line}: ${why}`);

test("every fault at once, each naming its line", () => {
	const told = faultsIn(`person:
  see: ""
  work_on: write reply
  budget: 5
agent:
  cases: { recording: three }
  see: again
  better:
    says when: { grade: How soon?, 1: late }
    bad/name: Which?
  must not worsen:
    kind: { yes or no: Kind?, why: because }
    other: 4
  disputed: r4
  because: it was vague
`);
	expect(told).toEqual<unknown>([
		"4: budget: the project's, not a line here: gbench budget",
		"7: see: given under person and agent",
		expect.stringMatching(/^15: because: no such line; see, final, work_on,/),
		"2: see: what the person wants to see",
		"3: work_on: the graph to improve, <graph>, or one step of it, <graph>/<step>",
		"6: cases: now { from: recording:three }",
		"9: better › says when: grade says what each of 1 to 5 means",
		"10: better › bad/name: a name of words, digits or -",
		"12: must not worsen › kind: yes or no takes nothing beside it",
		expect.stringMatching(/^13: must not worsen › other: a question in plain/),
		"14: disputed: [<case>, …]",
	]);
});

test("what is missing is said where it would stand; a name asked twice, a key given twice, a question for a final step not named", () => {
	expect(faultsIn("person:\n  see: x\nagent:\n  read: y\n")).toEqual([
		"1: work_on: missing: the graph to improve, <graph>, or one step of it, <graph>/<step>",
		"1: cases: missing: { from: <graph>, tags: [<key>:<value>, …], balance: <key>, at most: <n> }, only from needed",
		"3: better: missing: at least one question, here or under must not worsen",
	]);
	// nothing to win is the agent's to want: a cheaper model, and nothing lost
	const guarded = WHOLE.replace(/^ {2}better:\n(?: {4}.*\n)+/m, "");
	const { file, faults } = readExperimentFile(guarded);
	expect(faults).toEqual([]);
	expect(file?.better).toEqual([]);
	const twice = WHOLE.replace("    tone:\n", "    says when:\n");
	expect(faultsIn(twice)).toEqual([
		"16: must not worsen › says when: another question has this name",
	]);
	expect(faultsIn(`${WHOLE}  read: another\n`)).toEqual([
		"29: agent › read: given twice",
	]);
	expect(faultsIn(WHOLE.replace("  final: support/send_reply\n", ""))).toEqual([
		"8: at the final step: needs final: <graph>/<step>",
	]);
});

test("a text that is no YAML: the line it stops being one", () => {
	const [fault, ...more] = readExperimentFile(
		WHOLE.replace("  cases: { from: recording:3 }", "  cases: { recording: 3"),
	).faults;
	expect(more).toEqual([]);
	expect(fault?.why).toStartWith("not YAML: ");
	expect([8, 9]).toContain(fault?.line as number);
	expect(faultsIn("just words")).toEqual(["1: two parts: person: and agent:"]);
	expect(faultsIn("see: x\nperson: 3\n")).toContain(
		"1: see: only person: and agent: stand at the margin",
	);
});

test("a comma or a colon in a question written bare: the fault says to quote it; quoted, it is read whole", () => {
	const asking = (question: string) =>
		WHOLE.replace("Does it promise only what the shop can keep?", question);
	expect(faultsIn(asking("answered, dont_know or left open?"))).toEqual([
		"15: must not worsen › facts: put the question in quotes: a comma ends it otherwise",
	]);
	const [broken] = readExperimentFile(
		WHOLE.replace("Which reply tells", "Which is better: the reply that tells"),
	).faults;
	expect(broken?.why).toContain(
		"a question that holds a comma or a colon goes in quotes",
	);
	const { file, faults } = readExperimentFile(
		asking('"answered, dont_know: or left open?"'),
	);
	expect(faults).toEqual([]);
	expect(file?.mustNotWorsen[1]?.asks).toBe(
		"answered, dont_know: or left open?",
	);
});

test("cases come from an address or a list of them, chosen by tags, balanced, at most so many; the old spellings say the new", () => {
	const read = (line: string) =>
		readExperimentFile(WHOLE.replace("{ from: recording:3 }", line));
	expect(read("{ from: [recording:1, recording:2] }").file?.cases).toEqual({
		from: ["recording:1", "recording:2"],
	});
	expect(
		read(
			"{ from: intake, tags: [domain:warehouse], balance: stage, at most: 24 }",
		).file?.cases,
	).toEqual({
		from: "intake",
		tags: ["domain:warehouse"],
		balance: "stage",
		atMost: 24,
	});
	const faultOf = (line: string) => read(line).faults.map(({ why }) => why);
	expect(faultOf("{ recording: [1, 2] }")).toEqual([
		"cases: now { from: [recording:1, recording:2] }",
	]);
	expect(faultOf("{ threads: [a1b2c3d4] }")).toEqual([
		"cases: now { from: thread:a1b2c3d4 }",
	]);
	expect(faultOf("{ from: a b }")).toEqual([
		"cases › from: from: <graph>, recording:<n>, thread:<id>, <graph>/<run>, or a list of them",
	]);
	expect(faultOf("{ from: intake, at most: 0 }")).toEqual([
		"cases › at most: a count, 1 or more",
	]);
	expect(faultOf("{ from: intake, tags: [warehouse] }")).toEqual([
		"cases › tags: [<key>:<value>, …]",
	]);
});

test("a whole graph: no step, its questions read the graph's final state, safe to replay all; no final with it", () => {
	const whole = WHOLE.replace(
		"work_on: support/write_reply",
		"work_on: support",
	)
		.replace("safe to replay: [write_reply, send_reply]", "safe to replay: all")
		.replace("  final: support/send_reply\n", "")
		.replace(/^ {2}at the final step:\n(?: {4}.*\n)+/m, "");
	const { file, faults } = readExperimentFile(whole);
	expect(faults).toEqual([]);
	expect(file?.workOn).toEqual({ graph: "support" });
	expect(file?.safeToReplay).toBe("all");
	expect(file?.better[0]?.nodes).toEqual(["support"]);
	expect(
		faultsIn(
			whole.replace(
				"work_on: support",
				"work_on: support\n  final: support/send_reply",
			),
		),
	).toContainEqual(
		expect.stringMatching(
			/final: a whole graph's final state is what is judged/,
		),
	);
});

test("a drafted line left as drafted is refused by its line, saying what to write", () => {
	const drafted = WHOLE.replace(
		"see: Customers learn when their order arrives",
		'see: "<fill: what the person wants to see, in their words>"',
	);
	expect(faultsIn(drafted)).toEqual([
		"2: fill: what the person wants to see, in their words",
	]);
});
