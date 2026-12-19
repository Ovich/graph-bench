// `gbench why <version>/<case> '<question>'`: the model call behind an output is asked why, its own request and answer sent
// back with the question. What it says is an account given afterwards: a lead to try, never a proof.
import { AnthropicClient, askedBody } from "@graph-bench/anthropic";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import {
	ChatRequest,
	ChatUsage,
	type Message,
	type Part,
} from "@graph-bench/langgraph";
import { Cost, capGate, priceItText } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { benchKeyMissing, KEY_HINT } from "../lib/send-key";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records, SampleCallRecord } from "../records";
import { experimentOfVersion } from "./experiment-state";
import { type CaseShown, caseOf } from "./show-case";
import { leftText } from "./verdict";

/** Other calls behind the same output, offered beside the answer. */
const OFFERED_MOST = 3;
/** A request the bench rebuilds says nothing of how long an answer may be. */
const ANSWER_MOST = 4096;
const ANTHROPIC_VERSION = "2023-06-01";

/** The questions being asked, by project and call: the same line joins. */
const underway = new Map<string, Promise<VerbAnswer>>();

interface Asked {
	shown: CaseShown;
	/** Its number as `show` counts the calls. */
	at: number;
	call: SampleCallRecord;
	question: string;
	/** The other calls of the same step. */
	others: number[];
}

export const whyVerb = async (
	context: VerbContext<Records>,
	request: VerbRequest,
): Promise<VerbAnswer> => {
	const [typed, ...words] = request.args;
	const question = words.join(" ").trim();
	const [version, name, replay, call] = (typed ?? "").split("/");
	if (!version || !name || !question)
		return refused(
			context,
			"why",
			"it takes a case of a version, and a question",
			["gbench why <version>/<case> '<question>'"],
		);
	const experiment = experimentOfVersion(context.records, version);
	const shown =
		experiment &&
		caseOf(
			context.records,
			experiment,
			version,
			name,
			replay ? Number(replay) : undefined,
		);
	if (!experiment || !shown)
		return refused(
			context,
			"why",
			experiment
				? `${version} has no replay ${replay ? `${replay} ` : ""}of ${name}`
				: `${version} was tried in no experiment`,
			[experiment ? gbenchLine("show", version) : "gbench show"],
		);
	const asked = askedOf(experiment, shown, question, call);
	if (!asked)
		return refused(
			context,
			"why",
			call
				? `${addressOf(shown)} has no call ${call}: ${plural(shown.sample.calls.length, "model call")} behind it`
				: `no model call is behind ${addressOf(shown)}`,
			[gbenchLine("show", addressOf(shown))],
		);
	const key = `${context.records.project.recordsFolder} ${shown.sample.id} ${asked.at} ${question}`;
	const same = underway.get(key);
	if (same) return same;
	const answer = answered(context, request, asked).finally(() =>
		underway.delete(key),
	);
	underway.set(key, answer);
	context.holdFor?.(answer);
	return answer;
};

const addressOf = ({ version, case: name, replay }: CaseShown) =>
	`${version}/${name}/${replay}`;

/** The call named, else the last one the step worked on made; every call's, where none is known to be its. */
function askedOf(
	{ setup }: ExperimentRecord,
	shown: CaseShown,
	question: string,
	named?: string,
): Asked | undefined {
	const { calls } = shown.sample;
	const step = setup.file?.read.workOn.step;
	const numbers = calls.map((_, index) => index + 1);
	const own = numbers.filter((at) => {
		const call = calls[at - 1];
		return (call?.step ?? call?.node) === step;
	});
	const behind = own.length ? own : numbers;
	const at = named ? Number(named) : behind.at(-1);
	const call = at ? calls[at - 1] : undefined;
	return at && call
		? { shown, at, call, question, others: behind.filter((n) => n !== at) }
		: undefined;
}

async function answered(
	context: VerbContext<Records>,
	{ send }: VerbRequest,
	asked: Asked,
): Promise<VerbAnswer> {
	const { records } = context;
	const { shown, at, call, question } = asked;
	const { id } = shown.sample;
	const before = records.samples
		.questionsOf(id, at)
		.find((each) => each.question === question && each.answer);
	if (before) return told(context, asked, before.answer);
	const address = addressOf(shown);
	const refusedFor = (why: string, next: string[]) =>
		refused(context, "why", why, next);
	const show = gbenchLine("show", address);
	const { model, response } = call;
	if (!model?.startsWith("claude-"))
		return refusedFor(
			`call ${at} of ${address} is ${model ?? "a model unknown"}'s: only Claude's calls can be asked`,
			[show],
		);
	if (!response)
		return refusedFor(
			`call ${at} of ${address} has no answer recorded: nothing to ask`,
			[show],
		);
	const again = gbenchLine("why", `${address}/${at}`, question);
	const keyMissing = benchKeyMissing(send, "why");
	if (keyMissing) return refusedFor(`${keyMissing}\n${KEY_HINT}`, [again]);
	const { body } = bodyOf(call, model, question);
	const most = Cost.mostOfSend(context, model, body);
	if (most === null)
		return refusedFor(
			`${model} has no price: it would pass the budget as $0; nothing sent. ${priceItText(records, model)}`,
			[again],
		);
	const over = capGate(records, most, `a question to ${model}`);
	if (over) return refusedFor(over.refused, over.next);
	const answer = await AnthropicClient.send(body, {
		...send,
		version: ANTHROPIC_VERSION,
	});
	const text = answerText(answer.message);
	const cost = answer.usage
		? Cost.ofUsage(context, model, ChatUsage.ofProvider(answer.usage)).cost
		: // refused, or never connected: not billed; cut off before it said what it used: perhaps
			answer.notConnected || answer.status >= 400
			? 0
			: most;
	const isWhole = answer.status === 200 && !answer.error && text !== "";
	if (isWhole || cost)
		records.samples.addQuestion(id, at, {
			question,
			answer: isWhole ? text : "",
			cost,
		});
	return isWhole
		? told(context, asked, text, cost)
		: answerOf(
				context,
				"why",
				`${address} call ${at} did not answer: ${answer.error?.message ?? "an answer with no text"}${cost ? ` · ${moneyText(cost)}` : ""}`,
				[again],
				EXIT.failed,
			);
}

function told(
	context: VerbContext<Records>,
	{ shown, at, call, question, others }: Asked,
	answer: string,
	cost?: number | null,
): VerbAnswer {
	const address = addressOf(shown);
	const { notes } = bodyOf(call, call.model as string, question);
	return answerOf(
		context,
		"why",
		[
			`${address} · call ${at} ${call.label ?? call.node} · ${call.model} asked: ${question}`,
			...answer.split("\n").map((line) => `    ${line}`),
			`  its account given afterwards: a lead to try, no proof${notes.map((each) => ` · ${each}`).join("")}`,
			`  ${cost === undefined ? "asked before, nothing sent" : `${cost === null ? "no price" : moneyText(cost)} · ${leftText(context.records)}`}`,
		].join("\n"),
		[
			...others
				.slice(-OFFERED_MOST)
				.reverse()
				.map((n) => gbenchLine("why", `${address}/${n}`, question)),
			gbenchLine("show", address),
		],
		EXIT.done,
		{ answer, call: at },
	);
}

const answerText = (message: unknown): string =>
	((message as { content?: { type?: string; text?: string }[] })?.content ?? [])
		.flatMap(({ type, text }) => (type === "text" && text ? [text] : []))
		.join("\n")
		.trim();

/** The call's request with its answer and the question after it: as it was sent, else rebuilt from what its stream held. */
function bodyOf(
	{ request, response }: SampleCallRecord,
	model: string,
	question: string,
): { body: string; notes: string[] } {
	const isCaptured = !Array.isArray(request);
	const sent = isCaptured
		? (request as Record<string, unknown>)
		: (JSON.parse(
				ChatRequest.anthropicBodyOfDecoded(
					(request as Message[]).map((each) => ({
						...each,
						parts: each.parts.filter(({ type }) => type !== "thinking"),
					})),
					{ model, maxTokens: ANSWER_MOST, temperature: null },
					"python",
				).body,
			) as Record<string, unknown>);
	const { stream: _, thinking, ...kept } = sent;
	const answer = ((response as Message).parts ?? []).flatMap(blocksOf);
	const isCalling = answer.some(({ type }) => type === "tool_use");
	const { body, dropped } = askedBody(
		// its thinking was not kept whole, and the API asks for it before a tool's result
		{ ...kept, ...(thinking && !isCalling ? { thinking } : {}) },
		answer,
		question,
	);
	return {
		body: JSON.stringify(body),
		notes: [
			...(isCaptured
				? []
				: [
						"asked without the tools and settings it had, which were not recorded",
					]),
			...(dropped.length ? [`sent without ${dropped.join(", ")}`] : []),
		],
	};
}

type Block = { type: string; id?: string; [key: string]: unknown };

const blocksOf = (part: Part): Block[] => {
	if (part.type === "text" && part.text)
		return [{ type: "text", text: part.text }];
	return part.type === "tool_use"
		? [
				{
					type: "tool_use",
					id: part.id,
					name: part.name,
					input: part.input ?? {},
				},
			]
		: [];
};
