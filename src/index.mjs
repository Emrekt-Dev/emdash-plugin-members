/**
 * Members — native EmDash plugin.
 *
 * The plugin holds members, sign-in and newsletters. The site supplies the pages
 * (subscribe, account, unsubscribe) using the helpers in "./site", and adds the
 * "./middleware" export so search results do not quote members-only text.
 */
import { definePlugin } from "emdash";
import { HOSTS } from "./mail.mjs";
import { routes, runSends, SCHEDULE_JOB, SEND_JOB, sendScheduled } from "./routes.mjs";
import { PLUGIN_ID } from "./shared.mjs";

const DISPLAY_NAME = "Members";
const VERSION = "0.1.19";
const ADMIN_ENTRY = "emdash-plugin-members/admin";
const PAGES = [
	{ path: "/members", label: "Members", icon: "users" },
];
const CAPABILITIES = ["content:read", "network:request"];

/** @returns {import("emdash").PluginDescriptor} */
export function membersPlugin() {
	return {
		id: PLUGIN_ID,
		displayName: DISPLAY_NAME,
		version: VERSION,
		format: "native",
		entrypoint: "emdash-plugin-members",
		adminEntry: ADMIN_ENTRY,
		adminPages: PAGES,
	};
}

export function createPlugin() {
	return definePlugin({
		id: PLUGIN_ID,
		displayName: DISPLAY_NAME,
		description: "Email sign-up, members-only content and newsletters.",
		version: VERSION,
		capabilities: CAPABILITIES,
		allowedHosts: HOSTS,
		storage: {
			members: { indexes: ["createdAt", "newsletter", "unsubscribeToken", ["newsletter", "createdAt"]] },
			tokens: { indexes: ["expiresAt"] },
			sessions: { indexes: ["memberId", "expiresAt"] },
			rate: { indexes: ["expiresAt"] },
			sends: { indexes: ["createdAt", "status", "newsletterId"] },
		},
		hooks: {
			cron: async (event, ctx) => {
				if (event.name === SEND_JOB) await runSends(ctx);
				else if (event.name.startsWith(SCHEDULE_JOB)) await sendScheduled(ctx, event.name.slice(SCHEDULE_JOB.length), event.data);
			},
		},
		admin: { entry: ADMIN_ENTRY, pages: PAGES },
		routes,
	});
}

export default createPlugin;
