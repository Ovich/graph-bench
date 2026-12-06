// One channel's row (graph-bench-state#D11, prototype #1108 `pxChannel`): its name, declared type and role, a brief of
// its value, the change as observed and its writer (D2), the diff by JSON path or the raw JSON.
import type {
	ChannelSchemaItem,
	StateViewChange,
} from "@graph-bench/contracts";
import { useState } from "react";
import { briefOf, ValueDiff } from "../lib/json-viewer";

/** What the row says of the change, as observed (D2): never the reducer. */
export function observedWordsOf(change: StateViewChange): string {
	const { old, new: now } = change;
	if (Array.isArray(old) && Array.isArray(now) && now.length > old.length) {
		const added = now.length - old.length;
		return `${added} item${added === 1 ? "" : "s"} added`;
	}
	return old === undefined || old === null ? "value written" : "value replaced";
}

const roleClassOf = (role: ChannelSchemaItem["role"]) =>
	role === "input/output" ? "input" : role;

export function ChannelDiff(props: {
	change: StateViewChange;
	declared?: ChannelSchemaItem;
	misfit?: string;
	onOpenChannel: (channel: string, value: unknown) => void;
}) {
	const { change, declared } = props;
	const [raw, setRaw] = useState(false);
	return (
		<div className="st-chan" data-testid="state-channel">
			<div className="st-ch-h">
				<button
					type="button"
					className="st-chbtn"
					title="channel details: description, schema, history"
					onClick={() => props.onOpenChannel(change.channel, change.new)}
				>
					<code className="st-chn">{change.channel}</code>
					{declared && (
						<>
							<code className="st-decl" title={declared.type}>
								{declared.type}
							</code>
							<span className={`st-io ${roleClassOf(declared.role)}`}>
								{declared.role}
							</span>
						</>
					)}
				</button>
				<span className="st-brief">{briefOf(change.new)}</span>
				{props.misfit && (
					<span className="st-misdot" title={props.misfit}>
						⚠ type
					</span>
				)}
				<span className="st-obs">
					{observedWordsOf(change)}
					{change.writer ? ` · ${change.writer} · step ${change.step}` : ""}
				</span>
				<button
					type="button"
					className="st-raw"
					aria-pressed={raw}
					onClick={() => setRaw(!raw)}
				>
					raw JSON
				</button>
			</div>
			{raw ? (
				<pre className="jv-json">{JSON.stringify(change.new, null, 2)}</pre>
			) : (
				<ValueDiff old={change.old} now={change.new} path={change.channel} />
			)}
		</div>
	);
}
