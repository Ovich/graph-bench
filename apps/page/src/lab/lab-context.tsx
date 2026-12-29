/** What the model does not read, in the card the context is drawn like: closed, one row. */
export function ParametersCard(props: {
	parameters: Record<string, unknown>;
	name: string;
	/** Said on its closed row. */
	words: string;
}) {
	return (
		<details className="xpcard params" data-component="call-parameters">
			<summary>
				<b>{props.name}</b>
				<span className="f">{props.words}</span>
			</summary>
			<dl>
				{Object.entries(props.parameters).map(([key, value]) => (
					<div key={key}>
						<dt>{key}</dt>
						<dd>{typeof value === "string" ? value : JSON.stringify(value)}</dd>
					</div>
				))}
			</dl>
		</details>
	);
}
