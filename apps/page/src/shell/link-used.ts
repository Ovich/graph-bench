// The link-used page's one script: the same theme as the page (grounding#D20, #D27), and its reason said honestly:
// a link spent or expired, or a bare address no link was used on (experience-fixes#D15, v2-X9).
import { applyPreferredTheme } from "../theme";

applyPreferredTheme();

const linkWasUsed = new URLSearchParams(location.search).has("t");
for (const reason of Array.from(
	document.querySelectorAll<HTMLElement>("[data-reason]"),
))
	reason.hidden = (reason.dataset.reason === "used") !== linkWasUsed;
