// The Runs page showing one replay: where it is from, in place of the time and the graphs, each part the way back to it.
import { replayIdOf } from "@graph-bench/contracts";
import { experimentAddressOf } from "../experiment";

export function ReplayPath(props: {
	/** Its name as a run. */
	run: string;
	onLab: (address: string) => void;
}) {
	const [experiment = "", caseName = "", version = "", place] = (
		replayIdOf(props.run) ?? ""
	).split("/");
	const n = Number(experiment.replace("exp:", ""));
	const at = { experiment: n, version };
	return (
		<nav
			className="replay-path"
			aria-label="this replay"
			data-testid="replay-path"
		>
			{(
				[
					[experiment, experimentAddressOf({ experiment: n })],
					[version, experimentAddressOf(at)],
				] as const
			).map(([words, address]) => (
				<span key={address}>
					<button type="button" onClick={() => props.onLab(address)}>
						{words}
					</button>
					<span aria-hidden="true"> › </span>
				</span>
			))}
			<b title={`${caseName} · replay ${place}`}>
				{caseName} · replay {place}
			</b>
		</nav>
	);
}
