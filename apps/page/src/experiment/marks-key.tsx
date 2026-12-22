// What the cases' marks mean, said where they are seen, not only in their tooltips (T50): Δ, how much better the version
// is than the one it is read against in that case; ±, a case whose replays answered very differently.
import { identifierOf } from "./criterion-name";

export function MarksKey(props: {
	a: string;
	b: string;
	/** The question the cases go by; no Δ is drawn without it. */
	deltaOn?: string | undefined;
	isUnstable: boolean;
}) {
	if (props.deltaOn === undefined && !props.isUnstable) return null;
	return (
		<p className="marks-key" data-component="MarksKey">
			{props.deltaOn !== undefined && (
				<span>
					<b>Δ</b> how much better {props.b} is than {props.a} on{" "}
					<code>{identifierOf(props.deltaOn)}</code>, in that case: −1 to +1,
					above 0 better
				</span>
			)}
			{props.isUnstable && (
				<span>
					<b>±</b> unstable: its replays answered very differently, so one alone
					is not reliable
				</span>
			)}
		</p>
	);
}
