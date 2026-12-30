// A dot that one ring leaves each time something happens, and never otherwise: still, nothing is happening. The page's
// one live mark (0.3.0, two motions only): what waits for the human rings amber until answered, what runs now rings in
// the accent until it ends.
import "./pulse.css";

export function Pulse(props: {
	/** Something waits for the human: amber, ringing until it is answered. */
	waits?: boolean;
	/** Something runs now (a node, a call, a recording): ringing until it ends. */
	live?: boolean;
	/** `useBeat`'s: another number, another ring. */
	beat: number;
	/** Nothing can be learnt: the dot is grey. */
	off?: boolean;
	/** What runs is itself being tried: amber, still when nothing runs. */
	amber?: boolean;
	title?: string;
}) {
	return (
		<span
			className={
				props.off
					? "pulse off"
					: props.waits
						? "pulse waits"
						: `pulse${props.live ? " live" : ""}${props.amber ? " amber" : ""}`
			}
			title={props.title}
			data-testid="pulse"
			data-beat={props.beat}
		>
			{(props.waits || props.live || props.beat > 0) && !props.off && (
				<i key={props.beat} />
			)}
		</span>
	);
}

/** On what waits for the human, and on the places that lead there. */
export const Waits = (props: { title?: string }) => (
	<Pulse waits beat={0} title={props.title ?? "waits for you"} />
);

/** On what runs now: a run, a node executing, a call being answered, a recording on. */
export const Live = (props: { title?: string; amber?: boolean }) => (
	<Pulse live beat={0} title={props.title} amber={props.amber} />
);
