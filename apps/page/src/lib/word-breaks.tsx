// Names and paths as the page writes them: whole, going over lines only where a reader expects. An identifier breaks
// after its underscores, never at a hyphen inside it (T127 round 2, V2-12; D1-7): a graph's name in the rail, a lab's
// in its list. A folder's path breaks after a separator only, never inside a folder's name unless that name alone is
// wider than its column (V4-11).
import { Fragment } from "react";
import "./word-breaks.css";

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

export function PathBreaks(props: { path: string }) {
	return props.path.split(/(?<=[\\/])/).map((part, at) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a path's parts are fixed in order
		<Fragment key={at}>
			{at > 0 && <wbr />}
			{part}
		</Fragment>
	));
}
