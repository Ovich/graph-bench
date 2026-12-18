// `gbench human '<question>'` (node-replay#D10, kept): the agent cannot go on without the person; the question stops every
// send of the experiment until `--answer '<their words>'`. `gbench wait '@exp'` waits, bounded, for that answer.
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { answerOf, refused } from "../lib/verb-answers";
import type { ExperimentRecord } from "../records";
import { WAIT_DEFAULT_S, WAIT_POLL_MS } from "./consts";
import { ExperimentRefused } from "./experiment-refused";
import { stateText } from "./experiment-show";
import { experimentAddress, stateOf } from "./experiment-state";
import { addressedExperiment, type ExperimentContext } from "./experiment-verb";

const text = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" && value.trim() !== "" ? value : undefined;

const ANSWER_LINE = "gbench human --answer '<their words>'";

export async function humanVerb(
	context: ExperimentContext,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const { records } = context;
	let experiment: ExperimentRecord;
	try {
		experiment = addressedExperiment(records, undefined);
	} catch (error) {
		if (error instanceof ExperimentRefused)
			return refused(context, "human", error.message, error.next);
		throw error;
	}
	const question = request.args.join(" ").trim();
	const answer = text(request.flags.answer);
	if (!question && !answer)
		return refused(
			context,
			"human",
			"human takes your question, or --answer with their words",
			["gbench human '<question>'", ANSWER_LINE],
		);
	const address = experimentAddress(experiment.n);
	if (answer) records.experiments.answer(experiment.n, answer);
	if (question) records.experiments.ask(experiment.n, question);
	const state = stateOf(records, experiment);
	return answerOf(
		context,
		"human",
		[
			question
				? `asked on ${address}: ask the person in the chat; nothing is sent until they answer`
				: `${address}: their answer recorded, sends may go on`,
			stateText(state),
		].join("\n"),
		question ? [ANSWER_LINE, "gbench wait '@exp'"] : [`gbench show ${address}`],
		question ? EXIT.waitingOnHuman : EXIT.done,
		{ experiment: state },
	);
}

/** `wait '@exp' [--for <s>]`: done once no question waits on the person; still waiting at the bound, exit 7. */
export async function waitForHuman(
	context: ExperimentContext,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const { records } = context;
	let experiment: ExperimentRecord;
	try {
		experiment = addressedExperiment(
			records,
			request.args[0] === "@exp" ? undefined : request.args[0],
		);
	} catch (error) {
		if (error instanceof ExperimentRefused)
			return refused(context, "wait", error.message, error.next);
		throw error;
	}
	const asked = Number(request.flags.for);
	const limitMs =
		(Number.isFinite(asked) && asked > 0 ? asked : WAIT_DEFAULT_S) * 1000;
	const deadline = Date.now() + limitMs;
	const waiting = () =>
		records.experiments
			.asks(experiment.n)
			.filter((each) => each.answer === undefined);
	while (waiting().length && Date.now() < deadline)
		await new Promise((done) => setTimeout(done, WAIT_POLL_MS));
	const left = waiting();
	const address = experimentAddress(experiment.n);
	return answerOf(
		context,
		"wait",
		left.length
			? `${address} still waits for the person: ${left.map((each) => each.question).join("; ")}`
			: `${address}: nothing waits for the person`,
		left.length ? [ANSWER_LINE] : [`gbench show ${address}`],
		left.length ? EXIT.waitingOnHuman : EXIT.done,
		{ waiting: left },
	);
}
