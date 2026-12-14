// A dot that one ring leaves each time something happens, and never otherwise: still, nothing is happening.
import "./pulse.css";

export function Pulse(props: {
	/** `useBeat`'s: another number, another ring. */
	beat: number;
	/** Nothing can be learnt: the dot is grey. */
	off?: boolean;
	title?: string;
}) {
	return (
		<span
			className={props.off ? "pulse off" : "pulse"}
			title={props.title}
			data-testid="pulse"
			data-beat={props.beat}
		>
			{props.beat > 0 && !props.off && <i key={props.beat} />}
		</span>
	);
}
