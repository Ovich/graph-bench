// A folder's path as the page writes it: whole, going over lines after a separator only, never inside a folder's name
// unless that name alone is wider than its column (V4-11), as an identifier breaks after its underscores.
import { Fragment } from "react";

export function PathBreaks(props: { path: string }) {
	return props.path.split(/(?<=[\\/])/).map((part, at) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a path's parts are fixed in order
		<Fragment key={at}>
			{at > 0 && <wbr />}
			{part}
		</Fragment>
	));
}
