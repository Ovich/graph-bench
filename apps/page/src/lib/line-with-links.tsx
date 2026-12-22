/** A web address in a line, e.g. the index's `open http://localhost:…/open/<hash>`. */
const WEB_ADDRESS = /(https?:\/\/\S+)/;

/** A line the bench said, its web addresses links, keyboard-reachable (V2-29): never copied by hand. */
export function LineWithLinks({ line }: { line: string }) {
	return line.split(WEB_ADDRESS).map((part, at) =>
		at % 2 === 1 ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one line, in their order
			<a key={at} href={part}>
				{part}
			</a>
		) : (
			part
		),
	);
}
