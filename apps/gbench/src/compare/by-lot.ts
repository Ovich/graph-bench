// What is left to chance in what a judge or a person reads, so that no version stands on one side or at one place.
import { randomInt } from "node:crypto";

export const sideByLot = (): "a" | "b" => (randomInt(2) ? "a" : "b");

export const shuffled = <T>(items: readonly T[]): T[] => {
	const order = [...items];
	for (let at = order.length - 1; at > 0; at--) {
		const other = randomInt(at + 1);
		[order[at], order[other]] = [order[other] as T, order[at] as T];
	}
	return order;
};
