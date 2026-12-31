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
		tries.update(ref, { ...ended, status: "failed", error: message });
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

const withoutKey = (answer: Answer, key: string | undefined): Answer =>
	key && answer.error?.message.includes(key)
		? {
				...answer,
				error: {
					...answer.error,
					message: answer.error.message.replaceAll(key, "[key]"),
				},
			}
		: answer;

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
	});
	return (
		AnthropicClient.send(request.body, {
			...benchAnthropicEndpoint(context.send),
			version: request.version,
			...(request.betas.length ? { betas: request.betas } : {}),
			...(onFirstContent ? { onFirstContent } : {}),
			onLimited: (waitMs, why) => {
				// T123: each wait said once, as it begins
				if (roomOf(context.records).closedFor(waitMs))
					context.say?.(
						`rate-limited: waiting ${(waitMs / 1000).toFixed(1)} s (${why})`,
					);
			},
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
			// call-lab#D7: an error that quotes the key, a refused header's or a server's, is kept without it
			.then((answer) => withoutKey(answer, context.send?.apiKey))
			// T123: a try is timed from its first send, its waits on the API's limit included, as show times it
			.then((answer) =>
				recorded(
					context,
					request,
					round,
					n,
					{ ...answer, timing: { ...answer.timing, sent: sentMs } },
					estimate,
					costOf,
				),
			)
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
	const estimate = Cost.mostOfSend(context, request.model, request.body);
	const costOf = Cost.fixed(context, request.model);
	const isAsk = request.kind === "ask";
	// every try of the round counts as in flight from here, those that leave after try 1's first content too; a try's
	// number counts on across the variant's rounds, one address per try (call-labs#D15)
	const held = roomOf(context.records).started(
		context.records,
		{
			lab: request.lab,
			...(isAsk ? {} : { variant: request.variant }),
			tries: isAsk ? 1 : request.n,
			each: estimate,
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
		if (firstFailed) {
			held.over();
			if (request.n > 1)
				context.records.tries.update(
					{ variant: request.variant, round, n: held.from },
					{ notSent: request.n - 1 },
				);
		}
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
