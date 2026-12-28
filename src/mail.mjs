/**
 * Where mail goes: the site's own EmDash email provider, or a service set up in
 * Members → Settings, so the plugin works on a site that has no email yet.
 */
export const SERVICES = ["site", "resend", "cloudflare"];
export const HOSTS = ["api.resend.com", "api.cloudflare.com"];
/**
 * Keys are kept in plugin storage as plain text, so that a site needs no
 * environment setup. Anyone who can read the database can read them. They stay
 * outside "settings:", which the site's pages load, and are never sent back.
 */
const KEY_NAME = { resend: "key:resend", cloudflare: "key:cloudflare" };

const KEYS = ["emailService", "emailFrom", "emailFromName", "emailAccountId", "emailPaid"];

export async function emailSettings(ctx) {
	const values = await Promise.all(KEYS.map((k) => ctx.kv.get(`settings:${k}`)));
	const [service, from, fromName, accountId, paid] = values;
	return {
		service: SERVICES.includes(service) ? service : "site",
		from: from ?? "",
		fromName: fromName ?? "",
		accountId: accountId ?? "",
		paid: paid === true,
	};
}

/**
 * Without Workers Paid, Cloudflare only delivers to verified addresses, so new
 * sign-ups would never get their link. The site's own provider may be Cloudflare
 * too, so only Resend is open without the owner saying so.
 */
export const signupsOpen = (settings) => settings.service === "resend" || settings.paid;

const readKey = async (ctx, service) => (KEY_NAME[service] ? await ctx.kv.get(KEY_NAME[service]) : null);

export async function emailStatus(ctx) {
	const settings = await emailSettings(ctx);
	const keys = {};
	for (const service of Object.keys(KEY_NAME)) keys[service] = Boolean(await readKey(ctx, service));
	return { ...settings, keys, siteProvider: Boolean(ctx.email) };
}

export async function saveEmailSettings(ctx, data) {
	const service = SERVICES.includes(data.service) ? data.service : "site";
	const from = String(data.from ?? "").trim();
	const fromName = String(data.fromName ?? "").replace(/[<>"\r\n]/g, "").trim().slice(0, 100);
	const accountId = String(data.accountId ?? "").trim();
	const apiKey = String(data.apiKey ?? "").trim();

	if (service !== "site") {
		if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(from)) return "Enter the address the email comes from.";
		if (service === "cloudflare" && !/^[a-f0-9]{32}$/i.test(accountId)) return "Enter your 32-character Cloudflare account ID.";
		if (!apiKey && !(await readKey(ctx, service))) return "Enter the API key.";
		if (apiKey) await ctx.kv.set(KEY_NAME[service], apiKey);
	}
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

/**
 * The current way to send, or null when none is set up. `headers` on a message
 * only reach a service chosen here: EmDash's own email has no headers.
 */
export async function getMailer(ctx) {
	const settings = await emailSettings(ctx);
	if (settings.service === "site") {
		if (!ctx.email) return null;
		return ({ to, subject, html, text }) => ctx.email.send({ to, subject, html, text });
	}
	const apiKey = await readKey(ctx, settings.service);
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
