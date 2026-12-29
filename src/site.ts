/** Server-side helpers for the site's Astro pages. */
import { getPluginSetting, getSiteSettings } from "emdash";
import type { AstroGlobal } from "astro";
import { PAGES, defaultPages, pageParts } from "./pages.mjs";
import { COOKIE, ICONS, PLUGIN_ID, itemKey, loadSettings, withDefaults } from "./shared.mjs";

export interface Member {
	email: string;
	name: string;
	newsletter: boolean;
}

const SESSION_SECONDS = 90 * 24 * 60 * 60;

/** Call one of the plugin's public routes from a page. */
export async function membersApi<T = any>(astro: AstroGlobal, route: string, body: Record<string, unknown>): Promise<T | null> {
	const headers = new Headers(astro.request.headers);
	for (const name of ["content-length", "content-type", "cookie"]) headers.delete(name);
	headers.set("content-type", "application/json");
	const request = new Request(new URL(`/_emdash/api/plugins/${PLUGIN_ID}/${route}`, astro.url), {
		method: "POST",
		headers,
		body: JSON.stringify(body),
		// EmDash only trusts the visitor's IP on a request that carries Cloudflare's `cf`
		// object. Without it every visitor would share one sign-up rate limit.
		cf: (astro.request as any).cf,
	} as RequestInit);
	const result: any = await (astro.locals as any).emdash?.handlePublicPluginApiRoute(PLUGIN_ID, "POST", `/${route}`, request);
	if (!result?.success) return null;
	return result.data as T;
}

export const sessionToken = (astro: AstroGlobal) => astro.cookies.get(COOKIE)?.value ?? "";

export function setSession(astro: AstroGlobal, token: string) {
	astro.cookies.set(COOKIE, token, {
		path: "/",
		httpOnly: true,
		sameSite: "lax",
		secure: astro.url.protocol === "https:",
		maxAge: SESSION_SECONDS,
	});
}

export const clearSession = (astro: AstroGlobal) => astro.cookies.delete(COOKIE, { path: "/" });

export async function getMember(astro: AstroGlobal): Promise<Member | null> {
	const session = sessionToken(astro);
	if (!session) return null;
	const result = await membersApi<{ member: Member | null }>(astro, "me", { session });
	return result?.member ?? null;
}

export interface HeaderButton {
	show: boolean;
	style: "text" | "icon-text" | "icon";
	text: string;
	/** The `d` of a 24x24 stroke icon. */
	iconPath: string;
}

export interface Links {
	/** Where "Sign in" and "Subscribe" point, as set under Members → Links. */
	signInUrl: string;
	subscribeUrl: string;
	/** The header Sign in button. */
	signInButton: HeaderButton;
	/** The header Subscribe button. */
	button: HeaderButton;
	/** The header link shown to signed-in members, and where it points. */
	accountUrl: string;
	accountButton: HeaderButton;
}

export async function getLinks(): Promise<Links> {
	// Unreadable settings must not break every page's header.
	const s = await loadSettings((key) => getPluginSetting(PLUGIN_ID, key)).catch(() => withDefaults({}));
	const button = (show: boolean, style: string, text: string, icon: string): HeaderButton =>
		({ show, style: style as HeaderButton["style"], text, iconPath: ICONS[icon as keyof typeof ICONS] });
	return {
		signInUrl: s.signInUrl,
		subscribeUrl: s.subscribeUrl,
		signInButton: button(s.showSignIn, s.signInStyle, s.signInText, s.signInIcon),
		button: button(s.showSubscribe, s.buttonStyle, s.buttonText, s.buttonIcon),
		accountUrl: s.accountUrl,
		accountButton: button(s.showAccount, s.accountStyle, s.accountText, s.accountIcon),
	};
}

export interface PagePart {
	type: "text" | "form" | "button" | "signout" | "delete";
	/** Portable Text, for a `text` part. */
	blocks?: any[];
	/** The button or section label, for the other parts. */
	label: string;
}

/**
 * One screen of a member page, as written under Members → Pages. Draw `text`
 * parts with `<PortableText>` and the others with your own forms and buttons.
 */
export async function getPage(
	astro: AstroGlobal,
	page: string,
	screen: string,
	options: { email?: string; next?: string; hide?: ("signin" | "subscribe")[] } = {},
): Promise<PagePart[]> {
	const settings = await loadSettings((key) => getPluginSetting(PLUGIN_ID, key)).catch(() => withDefaults({}));
	const saved = await getPluginSetting<Record<string, any[]>>(PLUGIN_ID, "pages").catch(() => undefined);
	const key = `${page}.${screen}`;
	const found = PAGES.find((p) => p.id === page)?.screens.find((s) => s.id === screen);
	if (!found) return [];
	const next = (url: string) => (options.next ? withNext(url, options.next) : url);
	return pageParts(saved?.[key] ?? defaultPages(settings)[key], found, {
		values: { site: (await getSiteSettings()).title || astro.url.hostname, email: options.email ?? "", closed: settings.ctaClosedText },
		links: { signin: next(settings.signInUrl), subscribe: next(settings.subscribeUrl), account: settings.accountUrl },
		hide: options.hide,
	}) as PagePart[];
}

/** Adds `?next=` to a sign-in or subscribe link. */
export const withNext = (url: string, next: string) => `${url}${url.includes("?") ? "&" : "?"}next=${encodeURIComponent(next)}`;

export interface Gate {
	/** Replace the body with the subscribe prompt. */
	locked: boolean;
	/** The entry is members-only but shown because an admin user is signed in. */
	staffPreview: boolean;
	cta: {
		title: string;
		text: string;
		button: string;
		memberText: string;
		signInText: string;
		closedText: string;
		/** Follow the header button switches under Members → Links. */
		showSubscribe: boolean;
		showSignIn: boolean;
		signupsOpen: boolean;
	};
}

/**
 * Whether this visitor may read an entry's body. Call it from the page's
 * frontmatter, before rendering starts, so the cache header can still be set.
 */
export async function getGate(astro: AstroGlobal, collection: string, entry: { data: unknown }): Promise<Gate> {
	const none = { title: "", text: "", button: "", memberText: "", signInText: "", closedText: "", showSubscribe: false, showSignIn: false, signupsOpen: false };
	const open = { locked: false, staffPreview: false, cta: none };

	let settings;
	try {
		settings = await loadSettings((key) => getPluginSetting(PLUGIN_ID, key));
	} catch {
		// Unreadable settings must not publish members-only text.
		settings = { ...withDefaults({}), collections: [collection] };
	}
	if (!settings.collections.includes(collection)) return open;

	// Set for open items too, so no shared cache keeps a copy after one is closed again.
	astro.response.headers.set("Cache-Control", "private, no-store");
	const { id } = entry.data as { id: string };
	// An unreadable item setting counts as members-only.
	const choice = await getPluginSetting(PLUGIN_ID, itemKey(collection, id)).catch(() => false);
	if (choice !== false) return open;

	const cta = {
		title: settings.ctaTitle,
		text: settings.ctaText,
		button: settings.ctaButton,
		memberText: settings.ctaMemberText,
		signInText: settings.ctaSignInText,
		closedText: settings.ctaClosedText,
		showSubscribe: settings.showSubscribe,
		showSignIn: settings.showSignIn,
		signupsOpen: await getSignupsOpen(astro),
	};
	const user = (astro.locals as any).user;
	if (user && user.role >= 20) return { locked: false, staffPreview: true, cta };
	return { locked: !(await getMember(astro)), staffPreview: false, cta };
}

/** False while the email setup cannot reach new addresses. */
export async function getSignupsOpen(astro: AstroGlobal): Promise<boolean> {
	const result: any = await membersApi(astro, "status", {});
	return result?.open === true;
}

/**
 * A form post from this site. EmDash turns off Astro's own origin check, so the
 * member pages do it themselves before acting on a POST.
 */
export function isOwnPost(astro: AstroGlobal): boolean {
	if (astro.request.method !== "POST") return false;
	const origin = astro.request.headers.get("origin");
	return !origin || origin === astro.url.origin;
}
