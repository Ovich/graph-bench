// The pages open now, by their feeds: one counts from its request until its caller leaves or the feed ends.
type Answer = (
	request: Request,
	server: Bun.Server<undefined>,
) => Promise<Response>;

/** `answer`, its feeds counted while they are open; `onOpen` is told the count each time it changes. */
export function countingOpen(
	answer: Answer,
	onOpen: (open: number) => void,
): Answer {
	let open = 0;
	const counted = (by: 1 | -1) => {
		open += by;
		onOpen(open);
	};
	return async (request, server) => {
		counted(1);
		let isOpen = true;
		const closed = () => {
			if (!isOpen) return;
			isOpen = false;
			counted(-1);
		};
		request.signal.addEventListener("abort", closed);
		const feed = await answer(request, server);
		if (!feed.body) {
			closed();
			return feed;
		}
		return new Response(endingWith(feed.body, closed), {
			status: feed.status,
			headers: feed.headers,
		});
	};
}

/** The same stream, each piece passed on as it comes, `onEnd` called once it is over, whoever ends it. */
function endingWith(
	stream: ReadableStream<Uint8Array>,
	onEnd: () => void,
): ReadableStream<Uint8Array> {
	const reader = stream.getReader();
	return new ReadableStream({
		async pull(controller) {
			try {
				const { done, value } = await reader.read();
				if (!done) return controller.enqueue(value);
				onEnd();
				controller.close();
			} catch (error) {
				onEnd();
				controller.error(error);
			}
		},
		cancel(reason) {
			onEnd();
			return reader.cancel(reason);
		},
	});
}
