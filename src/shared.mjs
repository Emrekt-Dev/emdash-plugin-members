export const PLUGIN_ID = "members";
/** Setting for one item of a member content type: false means members-only. */
export const itemKey = (collection, id) => `public:${collection}:${id}`;
export const NEWSLETTERS = "newsletters";
export const COOKIE = "em_member";

/** 24x24 stroke icons for the header Sign in and Subscribe buttons. */
export const ICONS = {
	user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
	plus: "M12 5v14M5 12h14",
	news: "M4 5h13v14H5a1 1 0 0 1-1-1zM17 9h3v8a2 2 0 0 1-3 2M7 9h7M7 13h7M7 16h4",
	mail: "M3 6h18v12H3zM3 7l9 7 9-7",
};
export const BUTTON_STYLES = ["text", "icon-text", "icon"];

/** A path on this site or an https address; anything else falls back. */
const link = (value, fallback) => {
	const url = String(value ?? "").trim();
	return /^(\/(?![\/\\])|https:\/\/)[^\s\\]*$/.test(url) ? url : fallback;
};

const LINK_NOTE = "The link works once and expires in 30 minutes. If you did not ask for this, ignore this email";

/** Wording of the account emails. {site} is the site's name. */
export const EMAIL_DEFAULTS = {
	confirmSubject: "Confirm your subscription — {site}",
	confirmMessage: "Confirm your subscription to {site}:",
	confirmButton: "Confirm your subscription",
	signInSubject: "Sign in — {site}",
	signInMessage: "Sign in to {site}:",
	signInButton: "Sign in",
	linkNote: `${LINK_NOTE}.`,
	deleteSubject: "Delete your account — {site}",
	deleteMessage: "Delete your account on {site}:",
	deleteButton: "Delete my account",
	deleteNote: `${LINK_NOTE} and your account stays.`,
};

export const DEFAULTS = {
	collections: [],
	ctaTitle: "This content is for members",
	ctaText: "Subscribe for free to keep reading. You will also get our newsletter.",
	ctaButton: "Subscribe",
	ctaMemberText: "Already a member?",
	ctaSignInText: "Sign in",
	ctaClosedText: "New sign-ups are closed.",
	signInUrl: "/signin",
	subscribeUrl: "/subscribe",
	showSignIn: true,
	signInStyle: "text",
	signInIcon: "user",
	signInText: "Sign in",
	showSubscribe: true,
	buttonStyle: "text",
	buttonIcon: "user",
	buttonText: "Subscribe",
	// Above the unsubscribe link in every newsletter. {site} is the site's name.
	footerText: "You get this because you subscribed to {site}.",
	unsubscribeText: "Unsubscribe",
	accountText: "Account",
	showAccount: true,
	accountStyle: "text",
	accountIcon: "user",
	accountUrl: "/account",
	unsubscribeUrl: "/unsubscribe",
	// One stored value, so pages do not read eleven more settings.
	emails: EMAIL_DEFAULTS,
};

/** The site's member pages, whose addresses can be changed. */
export const PAGE_URLS = { signInUrl: "/signin", subscribeUrl: "/subscribe", accountUrl: "/account", unsubscribeUrl: "/unsubscribe" };

/** No page may point at another's built-in address, which would tangle their links. */
const address = (values, key, pattern) => {
	const url = link(values[key], PAGE_URLS[key]).replace(/(.)\/+$/, "$1");
	const taken = Object.entries(PAGE_URLS).some(([other, path]) => other !== key && url === path);
	return taken || !pattern.test(url) ? PAGE_URLS[key] : url;
};

export const SETTING_KEYS = Object.keys(DEFAULTS);
const STORED_KEYS = [...SETTING_KEYS, "pickCollections"];

/** `get` reads one stored setting. */
export async function loadSettings(get) {
	const values = await Promise.all(STORED_KEYS.map(get));
	return withDefaults(Object.fromEntries(STORED_KEYS.map((k, i) => [k, values[i]])));
}

export const withDefaults = (values) => ({
	// 0.1.10 kept some types in a second list.
	collections: [...new Set([values.collections, values.pickCollections].flatMap((list) => (Array.isArray(list) ? list : [])))],
	ctaTitle: values.ctaTitle || DEFAULTS.ctaTitle,
	ctaText: values.ctaText || DEFAULTS.ctaText,
	ctaButton: values.ctaButton || DEFAULTS.ctaButton,
	ctaMemberText: values.ctaMemberText || DEFAULTS.ctaMemberText,
	ctaSignInText: values.ctaSignInText || DEFAULTS.ctaSignInText,
	ctaClosedText: values.ctaClosedText || DEFAULTS.ctaClosedText,
	signInUrl: address(values, "signInUrl", /./),
	subscribeUrl: address(values, "subscribeUrl", /./),
	// These two need this site's own session and token, so only a path here will do.
	// The emailed verify and delete pages live under it, so no query or bare "/".
	accountUrl: address(values, "accountUrl", /^\/[^?#]+$/),
	unsubscribeUrl: address(values, "unsubscribeUrl", /^\/[^?#]*$/),
	showSignIn: values.showSignIn !== false,
	signInStyle: BUTTON_STYLES.includes(values.signInStyle) ? values.signInStyle : DEFAULTS.signInStyle,
	signInIcon: Object.hasOwn(ICONS, values.signInIcon) ? values.signInIcon : DEFAULTS.signInIcon,
	signInText: String(values.signInText ?? "").trim() || DEFAULTS.signInText,
	showSubscribe: values.showSubscribe !== false,
	buttonStyle: BUTTON_STYLES.includes(values.buttonStyle) ? values.buttonStyle : DEFAULTS.buttonStyle,
	buttonIcon: Object.hasOwn(ICONS, values.buttonIcon) ? values.buttonIcon : DEFAULTS.buttonIcon,
	buttonText: String(values.buttonText ?? "").trim() || DEFAULTS.buttonText,
	footerText: String(values.footerText ?? "").trim() || DEFAULTS.footerText,
	unsubscribeText: String(values.unsubscribeText ?? "").trim() || DEFAULTS.unsubscribeText,
	accountText: String(values.accountText ?? "").trim().slice(0, 60) || DEFAULTS.accountText,
	showAccount: values.showAccount !== false,
	accountStyle: BUTTON_STYLES.includes(values.accountStyle) ? values.accountStyle : DEFAULTS.accountStyle,
	accountIcon: Object.hasOwn(ICONS, values.accountIcon) ? values.accountIcon : DEFAULTS.accountIcon,
	emails: Object.fromEntries(
		Object.entries(EMAIL_DEFAULTS).map(([key, fallback]) => [key, String(values.emails?.[key] ?? "").trim().slice(0, 500) || fallback]),
	),
});
