// What the cases' marks mean, said where they are seen, not only in their tooltips (T50): Δ, how much better the version
// is than the one it is read against in that case; ±, a case whose replays answered very differently; the dashed outline,
// an answer the order the outputs were shown in changed (T146, W-14).
import { identifierOf } from "./criterion-name";

export function MarksKey(props: {
	a: string;
	b: string;
	/** The question the cases go by; no Δ is drawn without it. */
	deltaOn?: string | undefined;
}) {
	// said from the first replay on, before any case has a Δ or a ±: nothing moves when the results come
	return (
		<p className="marks-key" data-component="MarksKey">
			{props.deltaOn !== undefined && (
				<span>
					<b>Δ</b> how much better {props.b} is than {props.a} on{" "}
					<code>{identifierOf(props.deltaOn)}</code>, in that case: −1 to +1,
					above 0 better
				</span>
			)}
			<span>
				<b>±</b> unstable: its replays answered very differently, so one alone
				is not reliable
			</span>
			<span>
				<b className="xp-split marks-key-split" aria-hidden="true" /> order
				changed the pick: judges picked differently with the two outputs
				swapped, so it is not reliable
			</span>
		</p>
	);
}
