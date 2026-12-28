/** Removes text excerpts of members-only entries from public search results. */
import type { MiddlewareHandler } from "astro";
import { getEmDashEntry, getPluginSetting } from "emdash";
import { FIELD, PLUGIN_ID, loadSettings } from "./shared.mjs";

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
				const { entry } = await getEmDashEntry(item.collection, item.slug ?? item.id, { locale: item.locale });
				if (!entry || (entry.data as any)[FIELD]) delete item.snippet;
			}),
		);
		const headers = new Headers(response.headers);
		headers.delete("content-length");
		return new Response(JSON.stringify(body), { status: response.status, headers });
	};
}
