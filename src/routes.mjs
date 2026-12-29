/**
 * Plugin routes. The `public` ones are reachable by anyone, so each acts only on
 * a secret the caller holds (sign-in token, session, delete or unsubscribe token), and
 * every one answers a sign-up the same way whether or not the address exists.
 */
import { layout, renderBlocks, signInEmail, deleteEmail, escapeHtml } from "./email.mjs";
import { emailStatus, getMailer, saveEmailSettings, emailSettings, signupsOpen } from "./mail.mjs";
import { NEWSLETTERS, SETTING_KEYS, itemKey, loadSettings, withDefaults } from "./shared.mjs";
import { defaultPages } from "./pages.mjs";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const TOKEN_TTL = 30 * MINUTE;
export const SESSION_TTL = 90 * DAY;
const BATCH = 20;
export const SEND_JOB = "send-newsletters";
/** One one-off job per scheduled newsletter, named after its content id. */
export const SCHEDULE_JOB = "newsletter-";

const now = () => new Date().toISOString();
const later = (ms) => new Date(Date.now() + ms).toISOString();

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));

export function normalizeEmail(value) {
	const email = String(value ?? "").trim().toLowerCase();
	return email.length <= 254 && /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(email) ? email : null;
}

// Only same-site paths, so a sign-in link cannot forward to another website.
export function safeNext(value) {
	const next = String(value ?? "");
	return /^\/(?![/\\])[^\s\\]*$/.test(next) ? next.slice(0, 500) : "/account";
}

const input = (ctx) => (ctx.input && typeof ctx.input === "object" ? ctx.input : {});

// Links in emails use the configured site address, never one taken from the
// request, except on a local dev server.
/** A screen's look, ignoring the keys an editor gives blocks. */
const shape = (blocks) => JSON.stringify(blocks, (key, value) => (key === "_key" ? undefined : value));

const storedSettings = (ctx) => loadSettings((k) => ctx.kv.get(`settings:${k}`));

const siteOf = (ctx) => {
	const base = siteUrl(ctx);
	return { base, siteName: ctx.site.name || base };
};

function siteUrl(ctx) {
	const url = new URL(ctx.request.url);
	if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return url.origin;
	return ctx.site.url.replace(/\/$/, "");
}

async function allow(ctx, key, limit, windowMs) {
	const id = await sha256(`${key}:${Math.floor(Date.now() / windowMs)}`);
	const count = ((await ctx.storage.rate.get(id))?.count ?? 0) + 1;
	await ctx.storage.rate.put(id, { count, expiresAt: later(windowMs) });
	return count <= limit;
}

async function sweep(ctx) {
	for (const name of ["tokens", "rate", "sessions"]) {
		const { items } = await ctx.storage[name].query({ where: { expiresAt: { lt: now() } }, limit: 50 });
		if (items.length) await ctx.storage[name].deleteMany(items.map((i) => i.id));
	}
}

async function createMember(ctx, email, name, source) {
	const id = await sha256(email);
	const existing = await ctx.storage.members.get(id);
	if (existing) return { id, member: existing, created: false };
	const member = { email, name, newsletter: true, source, unsubscribeToken: randomToken(), createdAt: now() };
	await ctx.storage.members.put(id, member);
	return { id, member, created: true };
}

async function removeMember(ctx, id) {
	for (;;) {
		const { items } = await ctx.storage.sessions.query({ where: { memberId: id }, limit: 100 });
		if (!items.length) break;
		await ctx.storage.sessions.deleteMany(items.map((i) => i.id));
	}
	await ctx.storage.members.delete(id);
}

async function sessionMember(ctx) {
	const token = String(input(ctx).session ?? "");
	if (!token) return null;
	const key = await sha256(token);
	const session = await ctx.storage.sessions.get(key);
	if (!session || session.expiresAt < now()) return null;
	const member = await ctx.storage.members.get(session.memberId);
	return member ? { key, id: session.memberId, member } : null;
}

const view = (m) => ({ email: m.email, name: m.name, newsletter: m.newsletter });

async function memberByUnsubscribe(ctx) {
	const token = String(input(ctx).token ?? "");
	if (!token) return null;
	const { items } = await ctx.storage.members.query({ where: { unsubscribeToken: token }, limit: 1 });
	return items[0] ?? null;
}

const post = (handler) => ({ public: true, methods: ["POST"], handler });

const publicRoutes = {
	subscribe: post(async (ctx) => {
		const data = input(ctx);
		const email = normalizeEmail(data.email);
		// "website" is a hidden field people never see; bots fill it in.
		if (data.website) return { ok: true };
		if (!email) return { ok: false, error: "Enter a valid email address." };
		const ip = ctx.requestMeta.ip ?? "unknown";
		const allowed =
			(await allow(ctx, `ip:${ip}`, 5, 10 * MINUTE)) &&
			(await allow(ctx, `email:${email}`, 3, 10 * MINUTE)) &&
			(await allow(ctx, "all", 100, 60 * MINUTE));
		if (!allowed) return { ok: false, error: "Too many attempts. Please try again later." };
		const mail = await getMailer(ctx);
		if (!mail) return { ok: false, error: "Sign-ups are not available right now." };
		await sweep(ctx);
		const isNew = !(await ctx.storage.members.exists(await sha256(email)));
		// Same answer as a send, so it does not reveal who is a member.
		const closed = (await ctx.kv.get("settings:showSubscribe")) === false || !signupsOpen(await emailSettings(ctx));
		if (isNew && closed) return { ok: true };

		const token = randomToken();
		await ctx.storage.tokens.put(await sha256(token), {
			email,
			name: String(data.name ?? "").trim().slice(0, 100),
			next: safeNext(data.next),
			expiresAt: later(TOKEN_TTL),
		});
		const { emails, accountUrl } = await storedSettings(ctx);
		const link = `${siteUrl(ctx)}${accountUrl}/verify?token=${token}`;
		try {
			await mail({ to: email, ...signInEmail({ siteName: ctx.site.name || "our site", link, isNew, words: emails }) });
		} catch (error) {
			ctx.log.error("Sign-in email failed", { error: String(error) });
			return { ok: false, error: "We could not send the email. Please try again later." };
		}
		return { ok: true };
	}),

	status: post(async (ctx) => ({ open: signupsOpen(await emailSettings(ctx)) })),

	verify: post(async (ctx) => {
		const key = await sha256(String(input(ctx).token ?? ""));
		const record = await ctx.storage.tokens.get(key);
		// delete() reports whether this request removed it, so a link works once.
		if (!record || !(await ctx.storage.tokens.delete(key)) || record.expiresAt < now()) return { ok: false };
		const { id, created } = await createMember(ctx, record.email, record.name, "signup");
		const session = randomToken();
		await ctx.storage.sessions.put(await sha256(session), { memberId: id, expiresAt: later(SESSION_TTL) });
		return { ok: true, session, next: record.next, created };
	}),

	me: post(async (ctx) => {
		const found = await sessionMember(ctx);
		return { member: found ? view(found.member) : null };
	}),

	update: post(async (ctx) => {
		const found = await sessionMember(ctx);
		if (!found) return { ok: false };
		const data = input(ctx);
		const member = {
			...found.member,
			name: String(data.name ?? found.member.name).trim().slice(0, 100),
			newsletter: data.newsletter === true,
		};
		await ctx.storage.members.put(found.id, member);
		return { ok: true, member: view(member) };
	}),

	logout: post(async (ctx) => {
		const found = await sessionMember(ctx);
		if (found) await ctx.storage.sessions.delete(found.key);
		return { ok: true };
	}),

	"delete-account": post(async (ctx) => {
		const found = await sessionMember(ctx);
		if (!found) return { ok: false, error: "Sign in again to delete your account." };
		if (!(await allow(ctx, `delete:${found.id}`, 3, 10 * MINUTE))) return { ok: false, error: "Too many attempts. Please try again later." };
		const mail = await getMailer(ctx);
		if (!mail) return { ok: false, error: "We could not send the email. Please try again later." };
		const token = randomToken();
		// Hashed with a prefix, so this link cannot be used to sign in.
		await ctx.storage.tokens.put(await sha256(`delete:${token}`), { memberId: found.id, expiresAt: later(TOKEN_TTL) });
		const { emails, accountUrl } = await storedSettings(ctx);
		const link = `${siteUrl(ctx)}${accountUrl}/delete?token=${token}`;
		try {
			await mail({ to: found.member.email, ...deleteEmail({ siteName: ctx.site.name || "our site", link, words: emails }) });
		} catch (error) {
			ctx.log.error("Delete account email failed", { error: String(error) });
			return { ok: false, error: "We could not send the email. Please try again later." };
		}
		return { ok: true };
	}),

	"confirm-delete": post(async (ctx) => {
		const key = await sha256(`delete:${String(input(ctx).token ?? "")}`);
		const record = await ctx.storage.tokens.get(key);
		if (!record || !(await ctx.storage.tokens.delete(key)) || record.expiresAt < now()) return { ok: false };
		await removeMember(ctx, record.memberId);
		return { ok: true };
	}),

	unsubscribe: post(async (ctx) => {
		const found = await memberByUnsubscribe(ctx);
		if (!found) return { ok: false };
		if (input(ctx).confirm !== true) return { ok: true, email: found.data.email, newsletter: found.data.newsletter };
		await ctx.storage.members.put(found.id, { ...found.data, newsletter: false });
		return { ok: true, email: found.data.email, newsletter: false };
	}),
};

async function composeNewsletter(ctx, item, { base, siteName } = siteOf(ctx)) {
	const subject = String(item.data.title ?? "").trim();
	const body = renderBlocks(item.data.content, base);
	const { footerText, unsubscribeText, unsubscribeUrl } = await loadSettings((k) => ctx.kv.get(`settings:${k}`));
	return {
		subject,
		// The title is the subject line only, never part of the body.
		html: body.html,
		text: body.text,
		base,
		// Kept with the send, so later batches match the first.
		footer: footerText.replaceAll("{site}", () => siteName),
		unsubscribeText,
		unsubscribeUrl,
	};
}

function addressed(send, unsubscribeToken) {
	const link = `${send.base}${send.unsubscribeUrl || "/unsubscribe"}?token=${unsubscribeToken}`;
	// A send started before 0.1.16 has only the site's name.
	const note = send.footer ?? `You get this because you subscribed to ${send.siteName}.`;
	const label = send.unsubscribeText || "Unsubscribe";
	const footer = `${escapeHtml(note).replace(/\n/g, "<br>")} <a href="${escapeHtml(link)}">${escapeHtml(label)}</a>`;
	return {
		subject: send.subject,
		html: layout(send.html, footer),
		text: `${send.text}\n\n---\n${note}\n${label}: ${link}`,
		// One-click unsubscribe (RFC 8058) needs https. The page accepts that POST.
		headers: link.startsWith("https:")
			? { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
			: undefined,
	};
}

/** Send one batch. A short lease stops the cron job and the admin's click from overlapping. */
export async function processSend(ctx, id) {
	const current = await ctx.storage.sends.getVersioned(id);
	if (!current || current.value.status !== "sending" || current.value.lockedUntil > now()) return;
	const locked = await ctx.storage.sends.compareAndSet(id, current.revision, { ...current.value, lockedUntil: later(5 * MINUTE) });
	if (!locked.applied) return;

	const send = current.value;
	const mail = await getMailer(ctx);
	if (!mail) {
		await ctx.storage.sends.put(id, { ...send, lastError: "No email service is set up.", lockedUntil: "" });
		return;
	}
	const page = await ctx.storage.members.query({
		where: { newsletter: true, createdAt: { lte: send.createdAt } },
		orderBy: { createdAt: "asc" },
		limit: BATCH,
		cursor: send.cursor ?? undefined,
	});
	// `handled` lists who in this page is already done, so a paused batch resumes without repeats.
	const handled = new Set(send.handled);
	let { sent, failed } = send;
	let lastError = "";
	let paused = false;
	for (const { id: memberId, data } of page.items) {
		if (handled.has(memberId)) continue;
		try {
			await mail({ to: data.email, ...addressed(send, data.unsubscribeToken) });
			sent++;
		} catch (error) {
			lastError = String(error.message ?? error).slice(0, 300);
			if (error.retry) {
				paused = true;
				break;
			}
			failed++;
		}
		handled.add(memberId);
	}
	// The admin may have cancelled while this batch was going out.
	const latest = await ctx.storage.sends.get(id);
	const cancelled = latest?.status === "cancelled";
	await ctx.storage.sends.put(id, {
		...send,
		sent,
		failed,
		lastError: lastError || (paused ? send.lastError : ""),
		handled: paused ? [...handled] : [],
		cursor: paused ? send.cursor : (page.cursor ?? null),
		status: cancelled ? "cancelled" : paused || page.hasMore ? "sending" : "done",
		lockedUntil: "",
	});
}

export async function runSends(ctx) {
	const { items } = await ctx.storage.sends.query({ where: { status: "sending" }, limit: 5 });
	for (const { id } of items) await processSend(ctx, id);
	if (!(await ctx.storage.sends.count({ status: "sending" }))) await ctx.cron?.cancel(SEND_JOB);
}

/** Queue a newsletter for everyone subscribed and send the first batch. */
async function startSend(ctx, newsletterId, send, extra = {}) {
	const sendId = randomToken().slice(0, 24);
	await ctx.storage.sends.put(sendId, {
		...send,
		newsletterId,
		status: "sending",
		total: await ctx.storage.members.count({ newsletter: true }),
		sent: 0,
		failed: 0,
		lastError: "",
		cursor: null,
		lockedUntil: "",
		createdAt: now(),
		...extra,
	});
	await ctx.cron?.schedule(SEND_JOB, { schedule: "* * * * *" });
	await processSend(ctx, sendId);
}

const isSending = async (ctx, newsletterId) => (await ctx.storage.sends.count({ newsletterId, status: "sending" })) > 0;

/** `{ newsletterId: ISO time }` for every newsletter waiting for its time. */
async function scheduled(ctx) {
	const tasks = (await ctx.cron?.list()) ?? [];
	return Object.fromEntries(tasks.filter((t) => t.name.startsWith(SCHEDULE_JOB)).map((t) => [t.name.slice(SCHEDULE_JOB.length), t.nextRunAt]));
}

/**
 * A newsletter's time has come. It sends what is saved now. A job has no
 * request to read the site's address from, so `site` is noted when scheduling.
 */
export async function sendScheduled(ctx, newsletterId, site) {
	const item = await ctx.content.get(NEWSLETTERS, newsletterId);
	// Deleted since it was scheduled, or already on its way.
	if (!item || (await isSending(ctx, newsletterId))) return;
	const send = await composeNewsletter(ctx, item, site);
	// Recorded, so the admin can see why nothing went out.
	const blocked = send.subject ? null : { status: "cancelled", total: 0, lastError: "It had no subject, so it was not sent." };
	if (!blocked) return startSend(ctx, newsletterId, send);
	await ctx.storage.sends.put(randomToken().slice(0, 24), { ...send, newsletterId, sent: 0, failed: 0, createdAt: now(), ...blocked });
}

const admin = (handler) => ({ permission: "plugins:manage", handler });

/** State behind the editor's "Visibility" panel. It is saved at once, apart from the entry. */
const visibility = {
	permission: "content:publish_any",
	handler: async (ctx) => {
		const data = input(ctx);
		const collection = String(data.collection ?? "");
		const id = String(data.id ?? "");
		const { collections } = await loadSettings((k) => ctx.kv.get(`settings:${k}`));
		if (!/^[A-Za-z0-9_-]+$/.test(id) || !collections.includes(collection)) return { limited: false, membersOnly: false };
		const key = `settings:${itemKey(collection, id)}`;
		if (data.membersOnly === true) await ctx.kv.set(key, false);
		if (data.membersOnly === false) await ctx.kv.delete(key);
		return { limited: true, membersOnly: (await ctx.kv.get(key)) === false };
	},
};

const adminRoutes = {
	visibility,
	// Wording of the member pages. Only screens that differ from the standard are
	// kept, so the rest follow the settings they are built from.
	pages: admin(async (ctx) => {
		const defaults = defaultPages(await loadSettings((k) => ctx.kv.get(`settings:${k}`)));
		if (ctx.request.method === "POST") {
			const next = input(ctx).saved ?? {};
			const saved = Object.fromEntries(
				Object.keys(defaults)
					.filter((key) => Array.isArray(next[key]) && shape(next[key]) !== shape(defaults[key]))
					.map((key) => [key, next[key]]),
			);
			if (JSON.stringify(saved).length > 100_000) return { ok: false, error: "That is too much content to save." };
			await ctx.kv.set("settings:pages", saved);
			return { defaults, saved };
		}
		return { defaults, saved: (await ctx.kv.get("settings:pages")) ?? {} };
	}),

	settings: admin(async (ctx) => {
		if (ctx.request.method === "POST") {
			const data = input(ctx);
			const next = withDefaults({
				collections: (Array.isArray(data.collections) ? data.collections : []).filter((c) => /^[a-z][a-z0-9_]*$/.test(c)),
				ctaTitle: String(data.ctaTitle ?? "").slice(0, 200),
				ctaText: String(data.ctaText ?? "").slice(0, 600),
				ctaButton: String(data.ctaButton ?? "").slice(0, 60),
				ctaMemberText: String(data.ctaMemberText ?? "").slice(0, 200),
				ctaSignInText: String(data.ctaSignInText ?? "").slice(0, 60),
				ctaClosedText: String(data.ctaClosedText ?? "").slice(0, 200),
				signInUrl: String(data.signInUrl ?? "").slice(0, 300),
				subscribeUrl: String(data.subscribeUrl ?? "").slice(0, 300),
				showSignIn: data.showSignIn,
				signInStyle: data.signInStyle,
				signInIcon: data.signInIcon,
				signInText: String(data.signInText ?? "").slice(0, 60),
				showSubscribe: data.showSubscribe,
				buttonStyle: data.buttonStyle,
				buttonIcon: data.buttonIcon,
				buttonText: String(data.buttonText ?? "").slice(0, 60),
				footerText: String(data.footerText ?? "").slice(0, 1000),
				unsubscribeText: String(data.unsubscribeText ?? "").slice(0, 100),
				accountText: data.accountText,
				showAccount: data.showAccount,
				accountStyle: data.accountStyle,
				accountIcon: data.accountIcon,
				accountUrl: String(data.accountUrl ?? "").slice(0, 300),
				unsubscribeUrl: String(data.unsubscribeUrl ?? "").slice(0, 300),
				emails: data.emails,
			});
			for (const key of SETTING_KEYS) await ctx.kv.set(`settings:${key}`, next[key]);
			// Its types are in `collections` now, so a type switched off stays off.
			await ctx.kv.delete("settings:pickCollections");
			return { settings: next };
		}
		return { settings: await loadSettings((k) => ctx.kv.get(`settings:${k}`)) };
	}),

	email: admin(async (ctx) => {
		const data = input(ctx);
		if (data.action === "save") {
			const error = await saveEmailSettings(ctx, data);
			if (error) return { ok: false, error };
		}
		if (data.action === "test") {
			const to = normalizeEmail(data.to);
			if (!to) return { ok: false, error: "Enter a valid email address." };
			const mail = await getMailer(ctx);
			if (!mail) return { ok: false, error: "No email service is set up. Save your settings first." };
			const text = "Your member email is working.";
			try {
				await mail({ to, subject: `Test email from ${ctx.site.name || "your site"}`, html: layout(`<p>${text}</p>`), text });
			} catch (error) {
				return { ok: false, error: String(error.message ?? error) };
			}
		}
		return { email: await emailStatus(ctx) };
	}),

	members: admin(async (ctx) => {
		const data = input(ctx);
		if (data.action === "add") {
			const email = normalizeEmail(data.email);
			if (!email) return { ok: false, error: "Enter a valid email address." };
			const { created } = await createMember(ctx, email, String(data.name ?? "").trim().slice(0, 100), "admin");
			return created ? { ok: true } : { ok: false, error: "That address is already a member." };
		}
		if (data.action === "delete") {
			await removeMember(ctx, String(data.id));
			return { ok: true };
		}
		const page = await ctx.storage.members.query({
			orderBy: { createdAt: "desc" },
			limit: 100,
			cursor: data.cursor || undefined,
		});
		return {
			members: page.items.map(({ id, data: m }) => ({ id, ...view(m), source: m.source, createdAt: m.createdAt })),
			cursor: page.hasMore ? page.cursor : null,
			total: await ctx.storage.members.count(),
			subscribed: await ctx.storage.members.count({ newsletter: true }),
		};
	}),

	newsletters: admin(async (ctx) => {
		const data = input(ctx);
		if (data.action === "cancel") {
			const send = await ctx.storage.sends.get(String(data.id));
			if (send?.status === "sending") await ctx.storage.sends.put(String(data.id), { ...send, status: "cancelled" });
			return { ok: true };
		}
		if (data.action === "schedule") {
			const item = await ctx.content.get(NEWSLETTERS, String(data.id));
			if (!item) return { ok: false, error: "Newsletter not found. Save it first." };
			if (!String(item.data.title ?? "").trim()) return { ok: false, error: "Give the newsletter a title; it is the subject line." };
			const at = new Date(String(data.at));
			if (!(at.getTime() > Date.now())) return { ok: false, error: "Choose a time in the future." };
			if (!ctx.cron) return { ok: false, error: "This site cannot run scheduled jobs." };
			if (!(await getMailer(ctx))) return { ok: false, error: "No email service is set up. Add one under Members → Settings." };
			await ctx.cron.schedule(SCHEDULE_JOB + item.id, { schedule: at.toISOString(), data: siteOf(ctx) });
			return { ok: true };
		}
		if (data.action === "unschedule") {
			await ctx.cron?.cancel(SCHEDULE_JOB + String(data.id));
			return { ok: true };
		}
		if (data.action === "preview") {
			const item = await ctx.content.get(NEWSLETTERS, String(data.id));
			if (!item) return { ok: false, error: "Newsletter not found. Save it first." };
			const { subject, html } = addressed(await composeNewsletter(ctx, item), "preview");
			return { ok: true, subject, html };
		}
		if (data.action === "test" || data.action === "send") {
			const mail = await getMailer(ctx);
			if (!mail) return { ok: false, error: "No email service is set up. Add one under Members → Settings." };
			const item = await ctx.content.get(NEWSLETTERS, String(data.id));
			if (!item) return { ok: false, error: "Newsletter not found. Save it first." };
			const send = await composeNewsletter(ctx, item);
			if (!send.subject) return { ok: false, error: "Give the newsletter a title; it is the subject line." };

			if (data.action === "test") {
				const email = normalizeEmail(data.email);
				if (!email) return { ok: false, error: "Enter a valid email address." };
				try {
					await mail({ to: email, ...addressed(send, "test"), subject: `[Test] ${send.subject}` });
				} catch (error) {
					return { ok: false, error: String(error.message ?? error) };
				}
				return { ok: true };
			}

			if (await isSending(ctx, item.id)) return { ok: false, error: "This newsletter is already being sent." };
			if (!(await ctx.storage.members.count({ newsletter: true }))) return { ok: false, error: "There are no subscribers yet." };
			// Sending now replaces a waiting time, so it does not go out twice.
			await ctx.cron?.cancel(SCHEDULE_JOB + item.id);
			await startSend(ctx, item.id, send);
			return { ok: true };
		}

		const { items } = await ctx.storage.sends.query({ orderBy: { createdAt: "desc" }, limit: 50 });
		return {
			sends: items.map(({ id, data: s }) => ({
				id,
				newsletterId: s.newsletterId,
				subject: s.subject,
				status: s.status,
				total: s.total,
				sent: s.sent,
				failed: s.failed,
				lastError: s.lastError,
				createdAt: s.createdAt,
			})),
			subscribed: await ctx.storage.members.count({ newsletter: true }),
			scheduled: await scheduled(ctx),
		};
	}),
};

export const routes = { ...publicRoutes, ...adminRoutes };
