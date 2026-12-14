import { useEffect, useRef, useState } from "react";

/** The value, each one standing for at least `ms`; the newest always comes in the end. */
export function useCalm<T>(value: T, ms: number): T {
	const [shown, setShown] = useState(value);
	const at = useRef(Number.NEGATIVE_INFINITY);
	useEffect(() => {
		const timer = setTimeout(
			() => {
				if (value !== undefined) at.current = performance.now();
				setShown(value);
			},
			Math.max(0, at.current + ms - performance.now()),
		);
		return () => clearTimeout(timer);
	}, [value, ms]);
	return shown;
}
