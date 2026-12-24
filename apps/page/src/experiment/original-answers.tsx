// The original opened on a case: what each of its replays there answered, one beside the other (runs-cases-waves#D8).
import type { PairDetail, PairRow } from "@graph-bench/contracts";
import { useVersionedRead } from "../lib/versioned-read";
import { PairSide } from "./pair-view";

const numberOf = (id: string) => Number(id.slice(1));

/** The row an address opens: a replay's own, or the one it was judged in since, which keeps its first replay's name. */
export const originalRowOf = (
	rows: readonly PairRow[],
	asked: string | undefined,
): PairRow | undefined =>
	rows.find(({ id, replays = [] }) => {
		const past = asked === undefined ? -1 : numberOf(asked) - numberOf(id);
		return past === 0 || (past > 0 && past < replays.length);
	});

const SIDES = ["a", "b"] as const;

/** What a row's replays answered: one, or the two judged against each other. */
function ReplayAnswers(props: {
	path: string;
	replay: PairRow;
	node: string | undefined;
	onSample: (id: string) => void;
}) {
	const { path, replay } = props;
	const reading = useVersionedRead<PairDetail>(
		`${path}/pairs/${encodeURIComponent(replay.id)}`,
		`${replay.toReplay ?? ""}/${replay.replays}`,
	);
	if (reading && "problem" in reading)
		return <p className="xp-faint">{reading.problem}</p>;
	if (!reading) return null;
	const { read, reader } = reading.value;
	return replay.replays?.map((number, at) => {
		const side = SIDES[at] ?? "a";
		const sample = reading.value[side];
		return (
			<PairSide
				key={number}
				side={{
					label: `replay ${number}`,
					read: read?.[side] ?? [],
					...(sample ? { sample } : {}),
				}}
				node={props.node ?? sample?.nodes[0]?.node ?? ""}
				isReadFirst={reader !== undefined}
				isJudged={!replay.toReplay}
				onSample={props.onSample}
			/>
		);
	});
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
	return (
		<div className="own-replays" data-component="OriginalAnswers">
			{props.replays.map((replay) => (
				<ReplayAnswers
					key={replay.id}
					path={props.path}
					replay={replay}
					node={props.node}
					onSample={props.onSample}
				/>
			))}
		</div>
	);
}
