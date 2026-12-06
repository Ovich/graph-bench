// The dev bar (dev tooling, never shipped): says what this page is reading, above the page.
const info = (await (await fetch("/__dev-field.json")).json()) as {
	mode: "viewer" | "examples";
	folder?: string;
};
const bar = document.createElement("div");
bar.textContent =
	info.mode === "viewer"
		? `dev viewer · read-only · ${info.folder}`
		: "dev instance · read-write · example servers and stand-in";
bar.style.cssText =
	"position:fixed;top:0;left:0;right:0;z-index:2147483647;height:22px;line-height:22px;padding:0 10px;font:12px ui-monospace,monospace;background:#b45309;color:#fff;pointer-events:none";
document.body.prepend(bar);
document.documentElement.style.paddingTop = "22px";
