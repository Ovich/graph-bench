// The original opened on a case: what each of its replays there answered, one beside the other (runs-cases-waves#D8).
import type { PairDetail, PairRow } from "@graph-bench/contracts";
import { useVersionedRead } from "../lib/versioned-read";
import { PairSide } from "./pair-view";
import { askedIn } from "./readable-output";

/** One replay's answer, read by itself. */
function useReplay(path: string, replay: PairRow | undefined) {
	const reading = useVersionedRead<PairDetail>(
		replay ? `${path}/pairs/${encodeURIComponent(replay.id)}` : "",
		`${replay?.toReplay ?? ""}`,
	);
	return reading;
}

function ReplayAnswer(props: {
	path: string;
	replay: PairRow;
	at: number;
	node: string | undefined;
	onSample: (id: string) => void;
}) {
	const reading = useReplay(props.path, props.replay);
	if (reading && "problem" in reading)
		return <p className="xp-faint">{reading.problem}</p>;
	if (!reading) return null;
	const { a: sample, read, reader } = reading.value;
	return (
		<PairSide
			side={{
				label: `replay ${props.at + 1}`,
				read: read?.a ?? [],
				...(sample ? { sample } : {}),
			}}
			node={props.node ?? sample?.nodes[0]?.node ?? ""}
			isReadFirst={reader !== undefined}
			isJudged={!props.replay.toReplay}
			onSample={props.onSample}
		/>
	);
}

export function OriginalAnswers(props: {
	/** Where the original's pairs are read under. */
	path: string;
	/** Its replays of the case. */
	replays: readonly PairRow[];
	node: string | undefined;
	/** Opens a replay's run screen. */
	onSample: (id: string) => void;
}) {
	const { path, replays } = props;
	const first = useReplay(path, replays[0]);
	const asked =
		first && "value" in first ? askedIn(first.value.sources) : undefined;
	return (
		<>
			{asked && (
				<p className="asked" title={asked}>
					{asked}
				</p>
			)}
			<div className="own-replays" data-component="OriginalAnswers">
				{replays.map((replay, at) => (
					<ReplayAnswer
						key={replay.id}
						path={path}
						replay={replay}
						at={at}
						node={props.node}
						onSample={props.onSample}
					/>
				))}
			</div>
		</>
	);
}
