// What a tooltip of several facts holds: what it is of, each fact under its name, how to read them last.
import type { ReactNode } from "react";
import "./facts-tip.css";

export const FactsTip = (props: {
	/** Its name on the page. */
	component: string;
	title: ReactNode;
	facts: readonly { name: string; says: ReactNode }[];
	foot?: string;
}) => (
	<div className="facts-tip" data-component={props.component}>
		<b>{props.title}</b>
		{props.facts.length > 0 && (
			<dl>
				{props.facts.map(({ name, says }) => (
					<div key={name}>
						<dt>{name}</dt>
						<dd>{says}</dd>
					</div>
				))}
			</dl>
		)}
		{props.foot && <p>{props.foot}</p>}
	</div>
);
