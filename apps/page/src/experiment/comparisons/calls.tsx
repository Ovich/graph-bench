// Every answer is one call, sent once and kept. Its number within its version is the same under a pair and in the version,
// and each leads to the other: from a pair to the call, from the call to the comparisons that read it.
import type { ComparedReply } from "@graph-bench/contracts";
import { createContext, useContext } from "react";
import { countOf } from "../../lib/amount-words";
import { Explained } from "../../lib/explained";
import { momentOf } from "../../lib/local-time";
import { SAYS } from "./says";

const Opens = createContext<(address: string) => void>(() => undefined);
export const OpensCall = Opens.Provider;

/** Under an answer's version: which call it is, pressed it opens there; when it was sent, and that one before had read it. */
export function CallLine({ reply }: { reply: ComparedReply }) {
	const open = useContext(Opens);
	return (
		<p className="quiet">
			<Explained
				says={SAYS.call}
				className="press"
				onPress={() => open(reply.address)}
			>
				call {reply.call}
			</Explained>{" "}
			·{" "}
			<Explained says={SAYS.sent}>sent {momentOf(reply.sentAt).time}</Explained>
			{reply.reused && (
				<>
					{" · "}
					<Explained says={SAYS.reused}>reused</Explained>
				</>
			)}
		</p>
	);
}

/** Under a try: the comparisons whose judges read it; each opens on the pair it was read in. */
export const ReadBy = (props: { comparisons: number[]; address: string }) => (
	<p className="rp-read" data-testid="read-by">
		read in {countOf(props.comparisons.length, "comparison")}:{" "}
		{props.comparisons.map((n) => (
			<a
				key={n}
				href={`#${encodeURIComponent(`compare:${n}/${props.address}`)}`}
			>
				compare:{n}
			</a>
		))}
	</p>
);
