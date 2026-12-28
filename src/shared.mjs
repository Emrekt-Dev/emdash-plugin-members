export const PLUGIN_ID = "members";
export const FIELD = "members_only";
export const NEWSLETTERS = "newsletters";
export const COOKIE = "em_member";

export const DEFAULTS = {
	collections: [],
	ctaTitle: "This content is for members",
	ctaText: "Subscribe for free to keep reading. You will also get our newsletter.",
	ctaButton: "Subscribe",
};

export const SETTING_KEYS = Object.keys(DEFAULTS);

/** `get` reads one stored setting. */
export async function loadSettings(get) {
	const values = await Promise.all(SETTING_KEYS.map(get));
	return withDefaults(Object.fromEntries(SETTING_KEYS.map((k, i) => [k, values[i]])));
}

export const withDefaults = (values) => ({
	collections: Array.isArray(values.collections) ? values.collections : DEFAULTS.collections,
	ctaTitle: values.ctaTitle || DEFAULTS.ctaTitle,
	ctaText: values.ctaText || DEFAULTS.ctaText,
	ctaButton: values.ctaButton || DEFAULTS.ctaButton,
});
