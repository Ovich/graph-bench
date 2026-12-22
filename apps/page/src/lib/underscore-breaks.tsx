// An identifier as the page writes it everywhere: whole, going over lines after an underscore only, never at a hyphen
// inside it (T127 round 2, V2-12; D1-7). A graph's name in the rail, a lab's in its list.
import { Fragment } from "react";
import "./underscore-breaks.css";

export function UnderscoreBreaks(props: { name: string }) {
	return props.name.split("_").map((part, at) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a name's parts are fixed in order
		<Fragment key={at}>
			{at > 0 && (
				<>
					_<wbr />
				</>
			)}
			{part.includes("-") ? <span className="whole-word">{part}</span> : part}
		</Fragment>
	));
}
