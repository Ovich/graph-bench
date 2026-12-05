// The page's one write (experiments#D5, #D23, #D26): Pause and Continue, through the instance's route behind the page's session.

export type PauseMove = "pause" | "continue";

/** Posts the move; the problem in words when it was refused, never a throw. */
export async function postPauseMove(
	move: PauseMove,
): Promise<{ done: true } | { problem: string }> {
	try {
		const response = await fetch(`/api/experiment/${move}`, {
			method: "POST",
		});
		if (!response.ok)
			return { problem: `${response.status} ${await response.text()}` };
		return { done: true };
	} catch (error) {
		return { problem: String(error) };
	}
}
