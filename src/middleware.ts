/** Middleware for custom member page addresses and members-only search results. */
import type { MiddlewareHandler } from "astro";
import { getPluginSetting } from "emdash";
import { PLUGIN_ID, itemKey, loadSettings } from "./shared.mjs";

/**
 * Serves the site's member pages at the addresses set under Members → Links, and
 * makes /signin and /subscribe "not found" while their buttons are off. A custom address only takes over what would otherwise be "not found", so it
 * never hides a real page.
 */
export function memberLinks(): MiddlewareHandler {
	const settings = () => loadSettings((key) => getPluginSetting(PLUGIN_ID, key));
	const trim = (path: string) => path.replace(/(.)\/$/, "$1");
	return async (context, next) => {
		const path = trim(context.url.pathname);
		if (path === "/signin" || path === "/subscribe") {
			const { showSignIn, showSubscribe } = await settings();
			if (!(path === "/signin" ? showSignIn : showSubscribe)) return context.rewrite("/404");
		}
		// Cloned first: a form post must still have its body after the 404.
		const request = context.request.method === "POST" ? context.request.clone() : context.request;
		const response = await next();
		if (response.status !== 404) return response;
		const { signInUrl, subscribeUrl, accountUrl, unsubscribeUrl, showSignIn, showSubscribe } = await settings();
		const target = [
			[signInUrl, "/signin", showSignIn],
			[subscribeUrl, "/subscribe", showSubscribe],
			[accountUrl, "/account", true],
			// The pages that emailed links open.
			[`${accountUrl}/verify`, "/account/verify", true],
			[`${accountUrl}/delete`, "/account/delete", true],
			// Mail apps post here to unsubscribe, which the copied request carries over.
			[unsubscribeUrl, "/unsubscribe", true],
		].find(([custom, page, shown]) => shown && custom !== page && trim(custom as string) === path)?.[1] as string | undefined;
		if (!target) return response;
		return context.rewrite(new Request(new URL(target + context.url.search, context.url), request));
	};
}

/** Removes text excerpts of members-only entries from public search results. */
export function membersOnlySearch(): MiddlewareHandler {
	return async (context, next) => {
		const response = await next();
		if (!/^\/_emdash\/api\/search\/?$/.test(context.url.pathname) || !response.ok) return response;
		const user = (context.locals as any).user;
		if (user && user.role >= 20) return response;

		const body: any = await response.clone().json().catch(() => null);
		const items: any[] | undefined = body?.data?.items;
		if (!items) return response;
		const { collections } = await loadSettings((key) => getPluginSetting(PLUGIN_ID, key));
		await Promise.all(
			items.map(async (item) => {
				if (!item.snippet || !collections.includes(item.collection)) return;
				if ((await getPluginSetting(PLUGIN_ID, itemKey(item.collection, item.id))) === false) delete item.snippet;
			}),
		);
		const headers = new Headers(response.headers);
		headers.delete("content-length");
		return new Response(JSON.stringify(body), { status: response.status, headers });
	};
}
