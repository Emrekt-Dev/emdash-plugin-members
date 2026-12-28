export const PLUGIN_ID = "members";
/** Setting for one item: true is open to everyone, false is members-only, unset follows its type. */
export const publicKey = (collection, id) => `public:${collection}:${id}`;

/** "all" locks every item unless opened, "pick" only the items switched on. */
export const lockMode = (settings, collection) =>
	settings.collections.includes(collection) ? "all" : settings.pickCollections.includes(collection) ? "pick" : null;

export const isLocked = (mode, open) => mode !== null && (open === false || (mode === "all" && open !== true));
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

export const DEFAULTS = {
	collections: [],
	pickCollections: [],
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
};

export const SETTING_KEYS = Object.keys(DEFAULTS);

/** `get` reads one stored setting. */
export async function loadSettings(get) {
	const values = await Promise.all(SETTING_KEYS.map(get));
	return withDefaults(Object.fromEntries(SETTING_KEYS.map((k, i) => [k, values[i]])));
}

export const withDefaults = (values) => ({
	collections: Array.isArray(values.collections) ? values.collections : DEFAULTS.collections,
	// A type has one mode; "all" wins.
	pickCollections: Array.isArray(values.pickCollections) ? values.pickCollections.filter((c) => !values.collections?.includes(c)) : DEFAULTS.pickCollections,
	ctaTitle: values.ctaTitle || DEFAULTS.ctaTitle,
	ctaText: values.ctaText || DEFAULTS.ctaText,
	ctaButton: values.ctaButton || DEFAULTS.ctaButton,
	ctaMemberText: values.ctaMemberText || DEFAULTS.ctaMemberText,
	ctaSignInText: values.ctaSignInText || DEFAULTS.ctaSignInText,
	ctaClosedText: values.ctaClosedText || DEFAULTS.ctaClosedText,
	// Neither may point at the other's built-in page, which would redirect in a circle.
	signInUrl: values.signInUrl === DEFAULTS.subscribeUrl ? DEFAULTS.signInUrl : link(values.signInUrl, DEFAULTS.signInUrl),
	subscribeUrl: values.subscribeUrl === DEFAULTS.signInUrl ? DEFAULTS.subscribeUrl : link(values.subscribeUrl, DEFAULTS.subscribeUrl),
	showSignIn: values.showSignIn !== false,
	signInStyle: BUTTON_STYLES.includes(values.signInStyle) ? values.signInStyle : DEFAULTS.signInStyle,
	signInIcon: Object.hasOwn(ICONS, values.signInIcon) ? values.signInIcon : DEFAULTS.signInIcon,
	signInText: String(values.signInText ?? "").trim() || DEFAULTS.signInText,
	showSubscribe: values.showSubscribe !== false,
	buttonStyle: BUTTON_STYLES.includes(values.buttonStyle) ? values.buttonStyle : DEFAULTS.buttonStyle,
	buttonIcon: Object.hasOwn(ICONS, values.buttonIcon) ? values.buttonIcon : DEFAULTS.buttonIcon,
	buttonText: String(values.buttonText ?? "").trim() || DEFAULTS.buttonText,
});
