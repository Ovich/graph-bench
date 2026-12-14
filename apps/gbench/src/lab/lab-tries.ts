// A round's tries (call-labs#D17): try 1 alone, then tries 2 to n together once try 1's first content arrived, so
// each later try meets the cache try 1 left; each answer recorded, its usage read from the API's own and priced.
import { createHash } from "node:crypto";
import { type Answer, AnthropicClient } from "@graph-bench/anthropic";
import type { TryKind } from "@graph-bench/contracts";
import { ChatUsage, type Usage } from "@graph-bench/langgraph";
import { Cost } from "../cost";
import { benchAnthropicEndpoint } from "./anthropic-endpoint";
import type { LabContext } from "./lab-context";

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
}

/** A try as it ended. */
interface TryOutcome {
	n: number;
	answer: Answer;
	usage: Usage;
	cost: number | null;
}

export interface RoundOutcome {
	round: number;
	tries: TryOutcome[];
	/** Try 1 failed: the rest were not sent (D35 (4)). */
	stoppedAfterFirst: boolean;
}

const hashOf = (body: string): string =>
	createHash("sha256").update(body).digest("hex").slice(0, 16);

function recorded(
	context: LabContext,
	request: RoundRequest,
	round: number,
	n: number,
	answer: Answer,
): TryOutcome {
	const usage = ChatUsage.ofProvider(answer.usage);
	const answered = answer.status === 200 && !answer.error;
	// call-labs §6: a refused request costs nothing
	const cost = answered
		? Cost.ofUsage(context, request.model, usage).cost
		: null;
	context.records.tries.update(
		{ variant: request.variant, round, n },
		{
			status: answered ? "answered" : "failed",
			firstContentMs: answer.timing.firstContent ?? undefined,
			endedMs: answer.timing.ended,
			...(answer.message === undefined ? {} : { response: answer.message }),
			...(answer.usage === undefined ? {} : { usage: answer.usage }),
			...(cost === null ? {} : { cost }),
			...(answer.error
				? {
						error: `${answer.status} ${answer.error.type}: ${answer.error.message}`,
					}
				: {}),
		},
	);
	if (cost !== null) {
		const lab = context.records.labs.get(request.lab);
		if (lab)
			context.records.labs.update(request.lab, { spent: lab.spent + cost });
	}
	return { n, answer, usage, cost };
}

function started(
	context: LabContext,
	request: RoundRequest,
	round: number,
	n: number,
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
		...(request.experiment === undefined
			? {}
			: { experiment: request.experiment }),
	});
	return AnthropicClient.send(request.body, {
		...benchAnthropicEndpoint(context.send),
		version: request.version,
		...(request.betas.length ? { betas: request.betas } : {}),
		...(onFirstContent ? { onFirstContent } : {}),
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
		.then((answer) => recorded(context, request, round, n, answer));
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
	const round = context.records.tries.lastRoundOf(request.variant) + 1;
	if (request.kind === "ask")
		return {
			round,
			done: started(context, request, round, request.askedN ?? 1).then(
				(outcome) => ({
					round,
					tries: [outcome],
					stoppedAfterFirst: false,
				}),
			),
		};
	// a try's number counts on across the variant's rounds, one address per try (call-labs#D15)
	const before = context.records.tries.lastTryNumberOf(request.variant);
	let releaseRest: () => void = () => {};
	const firstBegan = new Promise<void>((resolve) => {
		releaseRest = resolve;
	});
	const first = started(context, request, round, before + 1, () =>
		releaseRest(),
	);
	let firstFailed = false;
	const firstEnded = first.then((outcome) => {
		firstFailed = outcome.answer.status !== 200 || !!outcome.answer.error;
		releaseRest();
		return outcome;
	});
	const done = (async (): Promise<RoundOutcome> => {
		await firstBegan;
		const rest = firstFailed
			? []
			: Array.from({ length: request.n - 1 }, (_, index) =>
					started(context, request, round, before + index + 2),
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
