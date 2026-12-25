// What comes at a place that is still empty, in the outline it will have (runs-cases-waves#D36): what it is, never that
// anybody will do something.
import type { ReactNode } from "react";
import "./shadow.css";

export const Shadow = (props: { what: ReactNode; children?: ReactNode }) => (
	<div className="shadow" data-component="Shadow">
		<b>{props.what}</b> {props.children}
	</div>
);
