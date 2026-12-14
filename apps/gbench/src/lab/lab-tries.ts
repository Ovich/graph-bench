// A round's tries (call-labs#D17): try 1 alone, then tries 2 to n together once try 1's first content arrived, so
// each later try meets the cache try 1 left; each answer recorded, its usage read from the API's own and priced.
import { createHash } from "node:crypto";
import { type Answer, AnthropicClient } from "@graph-bench/anthropic";
import type { TryKind } from "@graph-bench/contracts";
import { ChatUsage, type Usage } from "@graph-bench/langgraph";
import { Cost } from "../cost";
import { benchAnthropicEndpoint } from "./anthropic-endpoint";
import type { LabContext } from "./lab-context";
import { roomOf } from "./send-room";

/** One round to send: its variant's body and how. */
interface RoundRequest {
	lab: string;
	variant: string;
	body: string;
	n: number;
	version: string;
	betas: string[];
	model: string | null;
	kind: TryKind;
	question?: string;
	/** An ask's tried try: its `n` (call-labs#D21). */
	askedN?: number;
	/** The open experiment it is a round of, `n` of `exp:<n>` (experiments#D12). */
	experiment?: number;
	/** A batch's: it takes its place in the room. */
	inRoom?: boolean;
}

/** A try as it ended. */
interface TryOutcome {
	n: number;
	answer: Answer;
	usage: Usage;
	cost: number | null;
	estimated?: true;
}

export interface RoundOutcome {
	round: number;
	tries: TryOutcome[];
	/** Try 1 failed: the rest were not sent (D35 (4)). */
	stoppedAfterFirst: boolean;
}

/** What one send of a body may cost, leaning high: its bytes / 4 in, its max_tokens out (default 4096); null with no price. */
export function estimateOf(
	context: LabContext,
	model: string | null,
	body: string,
): number | null {
	const input = Math.ceil(Buffer.byteLength(body) / 4);
	const maxTokens = (JSON.parse(body) as { max_tokens?: unknown }).max_tokens;
	return Cost.ofUsage(context, model, {
		input,
		plain: input,
		read: 0,
		written: 0,
		output: typeof maxTokens === "number" ? maxTokens : 4096,
		split: "not reported",
		inferenceGeo: null,
		reported: "whole",
		outputFrom: "usage",
	}).cost;
}

/** A refusal in HTTP, or no connection at all, was never billed; any other failure probably was. */
const wasNeverBilled = (answer: Answer): boolean =>
	answer.notConnected === true || answer.status >= 400;

const hashOf = (body: string): string =>
	createHash("sha256").update(body).digest("hex").slice(0, 16);

function recorded(
	context: LabContext,
	request: RoundRequest,
	round: number,
	n: number,
	answer: Answer,
	estimate: number | null,
	costOf: (usage: Usage) => number | null,
): TryOutcome {
	const usage = ChatUsage.ofProvider(answer.usage);
	const answered = answer.status === 200 && !answer.error;
	// a price that came while it was out is the only one it has
	const known = answered
		? (costOf(usage) ?? Cost.ofUsage(context, request.model, usage).cost)
		: null;
	// billed, and what it cost not said: the estimate it was sent with stands
	const estimated =
		known === null && !wasNeverBilled(answer) && estimate !== null;
	const cost = estimated ? estimate : known;
	const { tries } = context.records;
	const ref = { variant: request.variant, round, n };
	const ended = {
		firstContentMs: answer.timing.firstContent ?? undefined,
		endedMs: answer.timing.ended,
		// in place of the estimate it was sent with
		cost: cost ?? undefined,
		estimated: estimated || undefined,
	};
	let told = answer;
	try {
		tries.update(ref, {
			...ended,
			status: answered ? "answered" : "failed",
			...(answer.message === undefined ? {} : { response: answer.message }),
			...(answer.usage === undefined ? {} : { usage: answer.usage }),
			...(answer.error
				? {
						error: `${answer.status} ${answer.error.type}: ${answer.error.message}`,
					}
				: {}),
		});
	} catch (refused) {
		// a nearly full disk takes a try's row and refuses its answer: the answer is lost, what it cost is not
		const message = `${answered ? "answered" : "failed"}, not stored: ${refused instanceof Error ? refused.message : String(refused)}`;
		told = { ...answer, error: { type: "not_stored", message } };
		try {
			tries.update(ref, { ...ended, status: "failed", error: message });
		} catch (error) {
			roomOf(context.records).unrecorded(request.experiment, cost ?? 0);
			throw error;
		}
	}
	if (cost !== null) {
		const lab = context.records.labs.get(request.lab);
		if (lab)
			context.records.labs.update(request.lab, { spent: lab.spent + cost });
	}
	return {
		n,
		answer: told,
		usage,
		cost,
		...(estimated ? { estimated } : {}),
	};
}

/** Async, so that a record that cannot be written ends the try as a failed send does. */
async function started(
	context: LabContext,
	request: RoundRequest,
	round: number,
	n: number,
	estimate: number | null,
	costOf: (usage: Usage) => number | null,
	onFirstContent?: () => void,
): Promise<TryOutcome> {
	const sentMs = context.clock().getTime();
	context.records.tries.add({
		variant: request.variant,
		round,
		n,
		kind: request.kind,
		...(request.question === undefined ? {} : { question: request.question }),
		sentMs,
		status: "sending",
		bodyHash: hashOf(request.body),
		...(estimate === null ? {} : { cost: estimate, estimated: true }),
		...(request.experiment === undefined
			? {}
			: { experiment: request.experiment }),
	});
	return AnthropicClient.send(request.body, {
		...benchAnthropicEndpoint(context.send),
		version: request.version,
		...(request.betas.length ? { betas: request.betas } : {}),
		...(onFirstContent ? { onFirstContent } : {}),
		onLimited: roomOf(context.records).closedFor,
	})
		.catch(
			// rule 5: a send that rejects still ends its try, failed, so none stays `sending`
			(error: unknown): Answer => ({
				status: 0,
				error: {
					type: "connection_error",
					message: error instanceof Error ? error.message : String(error),
				},
				timing: {
					sent: sentMs,
					firstContent: null,
					ended: context.clock().getTime(),
				},
			}),
		)
		.then((answer) =>
			recorded(context, request, round, n, answer, estimate, costOf),
		);
}

/**
 * The round sent in the method's order; the promise ends when every try ended, and the instance lives until then. Each
 * send ends by itself: 60 s with no byte end it (`STREAM_IDLE_LIMIT_MS`), and its retries are counted.
 */
export function sentRound(
	context: LabContext,
	request: RoundRequest,
): { round: number; done: Promise<RoundOutcome> } {
	const sent = launchedRound(context, request);
	context.holdFor?.(sent.done);
	return sent;
}

function launchedRound(
	context: LabContext,
	request: RoundRequest,
): { round: number; done: Promise<RoundOutcome> } {
	const { tries } = context.records;
	const round = tries.lastRoundOf(request.variant) + 1;
	const estimate = estimateOf(context, request.model, request.body);
	const costOf = Cost.fixed(context, request.model);
	const isAsk = request.kind === "ask";
	// every try of the round counts as in flight from here, those that leave after try 1's first content too; a try's
	// number counts on across the variant's rounds, one address per try (call-labs#D15)
	const held = roomOf(context.records).started(
		{
			...(isAsk ? {} : { variant: request.variant }),
			tries: isAsk ? 1 : request.n,
			each: estimate,
			...(request.experiment === undefined
				? {}
				: { experiment: request.experiment }),
			inRoom: request.inRoom === true,
		},
		tries.lastTryNumberOf(request.variant),
	);
	const sent = (n: number, onFirstContent?: () => void) =>
		started(
			context,
			request,
			round,
			n,
			estimate,
			costOf,
			onFirstContent,
		).finally(held.tryEnded);
	if (isAsk)
		return {
			round,
			done: sent(request.askedN ?? 1).then((outcome) => ({
				round,
				tries: [outcome],
				stoppedAfterFirst: false,
			})),
		};
	let releaseRest: () => void = () => {};
	const firstBegan = new Promise<void>((resolve) => {
		releaseRest = resolve;
	});
	const first = sent(held.from, () => releaseRest());
	let firstFailed = false;
	const firstEnded = first
		.then((outcome) => {
			firstFailed = outcome.answer.status !== 200 || !!outcome.answer.error;
			return outcome;
		})
		.catch((error: unknown) => {
			firstFailed = true;
			throw error;
		})
		.finally(releaseRest);
	const done = (async (): Promise<RoundOutcome> => {
		await firstBegan;
		if (firstFailed) held.over();
		const rest = firstFailed
			? []
			: Array.from({ length: request.n - 1 }, (_, index) =>
					sent(held.from + index + 1),
				);
		const tries = await Promise.all([firstEnded, ...rest]);
		return {
			round,
			tries,
			stoppedAfterFirst: request.n > 1 && firstFailed,
		};
	})();
	return { round, done };
}
