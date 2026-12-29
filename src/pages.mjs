/**
 * Wording of the member pages: what each screen says by default, and how tokens
 * in saved content are turned into links, forms and buttons.
 *
 * `{site}`, `{email}` and `{closed}` are replaced with text. `{signin}`,
 * `{subscribe}` and `{account}` become links. `{form}`, `{button}`, `{signout}`
 * and `{delete}` stand on their own line and are drawn by the site. Text after a
 * colon is the label: `{form:Join now}`.
 */

export const TOKENS = {
	site: "Your site's name",
	email: "The member's email address",
	closed: "Your Sign-ups closed message",
	signin: "A link to sign in",
	subscribe: "A link to subscribe",
	account: "A link to the account page",
	form: "The form",
	button: "The button",
	signout: "The Sign out button",
	delete: "The Delete account section",
};
const TEXT = ["site", "email", "closed"];
const LINKS = ["signin", "subscribe", "account"];
const PARTS = ["form", "button", "signout", "delete"];

/** `required` parts are added at the end if the content leaves them out. */
export const PAGES = [
	{
		id: "subscribe",
		label: "Subscribe",
		screens: [
			{ id: "form", label: "Sign-up form", tokens: ["form", "signin", "site"], required: ["form"] },
			{ id: "sent", label: "Check your email", tokens: ["site"] },
			{ id: "confirmed", label: "Subscription confirmed", tokens: ["button", "email", "site"], required: ["button"] },
		],
	},
	{
		id: "signin",
		label: "Sign in",
		screens: [
			{ id: "form", label: "Sign-in form", tokens: ["form", "subscribe", "site"], required: ["form"] },
			{ id: "formClosed", label: "Form, sign-ups closed", tokens: ["form", "closed", "site"], required: ["form"] },
			{ id: "sent", label: "Check your email", tokens: ["site"] },
			{ id: "sentClosed", label: "Check your email, sign-ups closed", tokens: ["site"] },
			{ id: "verifying", label: "Signing in", tokens: ["form", "site"], required: ["form"] },
			{ id: "expired", label: "Link expired", tokens: ["signin", "site"] },
		],
	},
	{
		id: "account",
		label: "Account",
		screens: [{ id: "main", label: "Your account", tokens: ["email", "form", "signout", "delete", "site"], required: ["form", "signout", "delete"] }],
	},
	{
		id: "unsubscribe",
		label: "Unsubscribe",
		screens: [
			{ id: "confirm", label: "Confirm", tokens: ["email", "button", "site"], required: ["button"] },
			{ id: "done", label: "Unsubscribed", tokens: ["email", "site"] },
			{ id: "unknown", label: "Link not recognised", tokens: ["account", "site"] },
		],
	},
	{
		id: "delete",
		label: "Delete account",
		screens: [
			{ id: "request", label: "On the account page", tokens: ["button", "site"], required: ["button"] },
			{ id: "requested", label: "Check your email", tokens: ["site"] },
			{ id: "confirm", label: "Confirm", tokens: ["button", "site"], required: ["button"] },
			{ id: "deleted", label: "Deleted", tokens: ["site"] },
			{ id: "expired", label: "Link expired", tokens: ["account", "site"] },
		],
	},
];

const EXPIRED = "This link was already used or is too old.";

/** The standard content of every screen, keyed "page.screen". */
export function defaultPages(settings) {
	// "# " marks a heading.
	const screens = {
		"subscribe.form": ["# Subscribe", "Get the newsletter and read members-only posts.", `{form:${settings.buttonText}}`, `${settings.ctaMemberText} {signin:${settings.ctaSignInText}}`],
		"subscribe.sent": ["# Check your email", "We sent you a link to finish signing up. It expires in 30 minutes."],
		"subscribe.confirmed": ["# Subscription confirmed", "{email} is now subscribed to {site}.", "{button:View Account}"],
		"signin.form": ["# Sign in", "Enter your email and we'll send you a link. No password needed.", "{form:Email me a link}", "Not a member? {subscribe:Subscribe}"],
		"signin.formClosed": ["# Sign in", "Enter your email and we'll send you a link. No password needed.", "{form:Email me a link}", "{closed}"],
		"signin.sent": ["# Check your email", "We sent you a link. It expires in 30 minutes."],
		"signin.sentClosed": ["# Check your email", "If you're a member, we sent you a link to sign in. It expires in 30 minutes."],
		"signin.verifying": ["# Signing you in…", "{form:Sign in}"],
		"signin.expired": ["# Link expired", `${EXPIRED} {signin:Get a new one}.`],
		"account.main": ["# Your account", "{email}", "{form:Save}", "{signout:Sign out}", "{delete:Delete account}"],
		"unsubscribe.confirm": ["# Unsubscribe", "Stop sending the newsletter to {email}?", "{button:Unsubscribe}"],
		"unsubscribe.done": ["# Unsubscribed", "{email} will not get the newsletter any more."],
		"unsubscribe.unknown": ["# Link not recognised", "You can change your email preferences from {account:your account}."],
		"delete.request": ["We'll email you a link to confirm.", "{button:Email me a delete link}"],
		"delete.requested": ["Check your email. Your account stays until you confirm from the link, which expires in 30 minutes."],
		"delete.confirm": ["# Delete your account?", "This cannot be undone.", "{button:Delete my account}"],
		"delete.deleted": ["# Account deleted"],
		"delete.expired": ["# Link expired", `${EXPIRED} {account:Get a new one}.`],
	};
	return Object.fromEntries(
		Object.entries(screens).map(([key, lines]) => [
			key,
			lines.map((line, i) => ({
				_type: "block",
				_key: `${key}-${i}`,
				style: line.startsWith("# ") ? "h1" : "normal",
				markDefs: [],
				children: [{ _type: "span", _key: `${key}-${i}-0`, text: line.replace(/^# /, ""), marks: [] }],
			})),
		]),
	);
}

const TOKEN = /\{([a-z]+)(?::([^{}]*))?\}/g;

/** The part a block stands for, when its whole text is one part token. */
function partOf(block) {
	if (block._type !== "block") return null;
	const text = (block.children ?? []).map((c) => c.text ?? "").join("").trim();
	const found = /^\{([a-z]+)(?::([^{}]*))?\}$/.exec(text);
	return found && PARTS.includes(found[1]) ? { type: found[1], label: found[2]?.trim() || "" } : null;
}

/**
 * A screen as the site draws it: `{ type: "text", blocks }` and `{ type: "form",
 * label }` and so on, in order. `values` fills the text tokens, `links` gives
 * each link token its address, and `hide` drops any line with that token.
 */
export function pageParts(blocks, screen, { values = {}, links = {}, hide = [], labels = {} }) {
	const parts = [];
	const seen = new Set();
	const add = (part) => {
		seen.add(part.type);
		parts.push({ ...part, label: part.label || labels[part.type] || "" });
	};
	for (const block of blocks) {
		const part = partOf(block);
		if (part) {
			add(part);
			continue;
		}
		if (block._type === "block" && hide.some((name) => (block.children ?? []).some((c) => new RegExp(`\\{${name}[:}]`).test(c.text ?? "")))) continue;
		const filled = block._type === "block" ? fill(block, values, links) : block;
		const last = parts[parts.length - 1];
		if (last?.type === "text") last.blocks.push(filled);
		else parts.push({ type: "text", blocks: [filled] });
	}
	for (const type of screen.required ?? []) if (!seen.has(type)) add({ type, label: "" });
	return parts;
}

function fill(block, values, links) {
	const markDefs = [...(block.markDefs ?? [])];
	const children = [];
	for (const [i, span] of (block.children ?? []).entries()) {
		const text = span.text ?? "";
		let done = 0;
		let n = 0;
		const push = (value, marks = span.marks ?? []) => {
			if (value) children.push({ ...span, _key: `${span._key ?? i}-${n++}`, text: value, marks });
		};
		let plain = "";
		for (const match of text.matchAll(TOKEN)) {
			const [whole, name, label] = match;
			plain += text.slice(done, match.index);
			done = match.index + whole.length;
			if (TEXT.includes(name)) plain += values[name] ?? "";
			else if (LINKS.includes(name) && links[name]) {
				push(plain);
				plain = "";
				const key = `token-${block._key}-${markDefs.length}`;
				markDefs.push({ _type: "link", _key: key, href: links[name] });
				push(label?.trim() || TOKENS[name], [...(span.marks ?? []), key]);
			} else plain += whole;
		}
		push(plain + text.slice(done));
	}
	return { ...block, markDefs, children };
}
