/**
 * Where mail goes: a service set up in Members → Settings, so the plugin needs
 * no other plugin and no environment setup.
 */
import { hasSiteKey, readSecret, secretState, writeSecret } from "./secrets.mjs";

export const SERVICES = ["resend", "cloudflare"];
export const HOSTS = ["api.resend.com", "api.cloudflare.com"];
/**
 * Keys stay outside "settings:", which the site's pages load, and are never
 * sent back to the browser. See secrets.mjs for how they are stored.
 */
const KEY_NAME = { resend: "key:resend", cloudflare: "key:cloudflare" };

const KEYS = ["emailService", "emailFrom", "emailFromName", "emailAccountId", "emailPaid"];

export async function emailSettings(ctx) {
	const values = await Promise.all(KEYS.map((k) => ctx.kv.get(`settings:${k}`)));
	const [service, from, fromName, accountId, paid] = values;
	return {
		service: SERVICES.includes(service) ? service : null,
		from: from ?? "",
		fromName: fromName ?? "",
		accountId: accountId ?? "",
		paid: paid === true,
	};
}

/**
 * Without Workers Paid, Cloudflare only delivers to verified addresses, so new
 * sign-ups would never get their link, so only Resend is open without the owner
 * saying so.
 */
export const signupsOpen = (settings) => settings.service === "resend" || (settings.service === "cloudflare" && settings.paid);

export async function emailStatus(ctx) {
	const settings = await emailSettings(ctx);
	const keys = {};
	const keyStates = {};
	for (const [service, name] of Object.entries(KEY_NAME)) {
		keyStates[service] = await secretState(ctx.kv, name);
		keys[service] = keyStates[service] !== "none";
	}
	return { ...settings, keys, keyStates, siteKey: await hasSiteKey() };
}

export async function saveEmailSettings(ctx, data) {
	const service = data.service;
	if (!SERVICES.includes(service)) return "Choose an email service.";
	const from = String(data.from ?? "").trim();
	const fromName = String(data.fromName ?? "").replace(/[<>"\r\n]/g, "").trim().slice(0, 100);
	const accountId = String(data.accountId ?? "").trim();
	const apiKey = String(data.apiKey ?? "").trim();

	if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(from)) return "Enter the address the email comes from.";
	if (service === "cloudflare" && !/^[a-f0-9]{32}$/i.test(accountId)) return "Enter your 32-character Cloudflare account ID.";
	if (!apiKey && !(await ctx.kv.get(KEY_NAME[service]))) return "Enter the API key.";
	if (apiKey) await writeSecret(ctx.kv, KEY_NAME[service], apiKey);
	const next = { emailService: service, emailFrom: from, emailFromName: fromName, emailAccountId: accountId, emailPaid: data.paid === true };
	for (const [key, value] of Object.entries(next)) await ctx.kv.set(`settings:${key}`, value);
	return null;
}

export class MailError extends Error {
	/** `retry`: nothing is wrong with the recipient, so send to them again later. */
	constructor(message, retry) {
		super(message);
		this.retry = retry;
	}
}

// Bad key, unverified sender, rate or quota limit, or an outage.
function shouldRetry(status, code) {
	if (code === 10208) return false; // Cloudflare: this recipient is not allowed on the plan
	return [401, 403, 409, 429].includes(status) || status >= 500;
}

function request(settings, apiKey, message) {
	const { to, subject, html, text, headers } = message;
	const auth = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
	if (settings.service === "resend") {
		const from = settings.fromName ? `${settings.fromName} <${settings.from}>` : settings.from;
		return {
			url: "https://api.resend.com/emails",
			init: { method: "POST", headers: auth, body: JSON.stringify({ from, to, subject, html, text, headers }) },
		};
	}
	const from = settings.fromName ? { address: settings.from, name: settings.fromName } : settings.from;
	return {
		url: `https://api.cloudflare.com/client/v4/accounts/${settings.accountId}/email/sending/send`,
		init: { method: "POST", headers: auth, body: JSON.stringify({ from, to, subject, html, text, headers }) },
	};
}

/** The current way to send, or null when none is set up. */
export async function getMailer(ctx) {
	const settings = await emailSettings(ctx);
	if (!settings.service) return null;
	let apiKey;
	try {
		apiKey = await readSecret(ctx.kv, KEY_NAME[settings.service]);
	} catch (error) {
		ctx.log.error("The saved email API key cannot be read. Enter it again.", { error: String(error) });
	}
	if (!apiKey) return null;

	return async (message) => {
		const { url, init } = request(settings, apiKey, message);
		let response;
		try {
			response = await ctx.http.fetch(url, init);
		} catch (error) {
			throw new MailError(`Could not reach the email service: ${error.message}`, true);
		}
		if (response.ok) return;
		const body = await response.json().catch(() => null);
		const reason = body?.errors?.[0]?.message ?? body?.message ?? "";
		throw new MailError(
			`Email service answered ${response.status} ${reason}`.trim(),
			shouldRetry(response.status, body?.errors?.[0]?.code),
		);
	};
}
