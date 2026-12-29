/**
 * Makes the newsletter editor look like the sent email: it takes off the admin's
 * own typography and applies the styles from email.mjs. Change the two together.
 *
 * Blocks the editor draws as cards (buttons, galleries, columns and so on) stay
 * cards; "Preview email" shows those.
 */
import { NEWSLETTERS } from "./shared.mjs";

const ATTR = "data-newsletter-editor";
// The admin has two editor layouts: "emdash-document" and the boxed "prose".
const E = `html[${ATTR}] .ProseMirror:is(.emdash-document, .prose)`;
const IMAGE = "[data-node-view-wrapper]:has(> figure > img)";

const CSS = `
${E} { box-sizing: border-box; max-width: calc(600px + 48px); margin-inline: auto; padding: 24px; background: #fff; color: #111; color-scheme: light; font: 16px/1.6 -apple-system, 'Segoe UI', sans-serif; }
${E}.prose { max-width: calc(600px + 128px); padding-inline: 64px; }
${E} :is(p, h1, h2, h3, h4, h5, h6, ul, ol, li, strong, em, u, s, sub, sup) { all: revert; }
${E} li > p { margin: 0; }
${E} a { all: revert; color: -webkit-link; text-decoration: underline; }
${E} hr { all: revert; }
${E} blockquote { all: revert; margin: 16px 0; padding-left: 16px; border-left: 3px solid #ddd; color: #555; }
${E} blockquote > p { margin: 0; }
${E} blockquote p::before, ${E} blockquote p::after, ${E} code::before, ${E} code::after { content: none; }
${E} :not(pre) > code { all: revert; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 14px; background: #f4f4f4; border-radius: 6px; padding: 1px 4px; }
${E} pre { margin: 1em 0; padding: 12px; background: #f4f4f4; color: #111; border-radius: 6px; font: 14px/1.6 ui-monospace, Menlo, Consolas, monospace; white-space: pre-wrap; word-break: break-word; }
${E} pre code { font: inherit; color: inherit; background: none; padding: 0; }
${E} table { width: 100%; margin: 16px 0; border-collapse: collapse; font: inherit; }
${E} :is(th, td) { border: 1px solid #ddd; padding: 8px; vertical-align: top; text-align: left; color: #111; }
${E} th { background: #f4f4f4; }
${E} :is(th, td) p { margin: 0; }
${E} ${IMAGE} { float: none; width: auto; max-width: 100%; margin-block: 16px; }
${E} ${IMAGE}[class*="float:left"] { margin-inline: 0; }
${E} ${IMAGE}[class*="float:right"] { margin-inline: 0; text-align: right; }
${E} ${IMAGE}[class*="float:right"] img { margin-left: auto; }
${E} ${IMAGE} img { margin-block: 0; border-radius: 0; }
${E} ${IMAGE} figcaption, ${E} ${IMAGE} figcaption textarea { margin-top: 4px; font-size: 13px; color: #666; text-align: inherit; }
`;

/** Marks the page while a newsletter is open, new ones included. */
export function matchEmailLook() {
	if (typeof document === "undefined") return;
	const style = document.createElement("style");
	style.textContent = CSS;
	document.head.append(style);
	const editing = new RegExp(`/content/${NEWSLETTERS}/[^/]+`);
	const sync = () => document.documentElement.toggleAttribute(ATTR, editing.test(window.location.pathname));
	// The admin changes pages without loading them, and every change redraws the body.
	new MutationObserver(sync).observe(document.body, { childList: true, subtree: true });
	sync();
}
