import * as React from "react";
import { Banner, Button, DatePicker, Input, InputArea, LayerDialog, Link, Loader, Radio, Surface, Switch, Table, Tabs, Text } from "@cloudflare/kumo";
import { PortableTextEditor } from "@emdash-cms/admin";
import { apiFetch } from "emdash/plugin-utils";
import type { PluginAdminExports } from "emdash";
import { matchEmailLook } from "./email-look.mjs";
import { PAGES as MEMBER_PAGES, TOKENS } from "./pages.mjs";
import { ICONS, NEWSLETTERS } from "./shared.mjs";

const PLUGIN_API = "/_emdash/api/plugins/members";

// Layout uses inline styles: the admin ships precompiled CSS, so new utility
// classes written here would not exist in it.
const page: React.CSSProperties = { maxWidth: 900, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 20 };
const card: React.CSSProperties = { padding: 20, display: "grid", gap: 16, justifyItems: "start" };
const row: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" };

async function api(url: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<any> {
	const res = await apiFetch(url, body === undefined
		? { method }
		: { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
	const json: any = await res.json().catch(() => null);
	if (!res.ok) throw new Error(json?.error?.message ?? `Request failed (${res.status})`);
	return json?.data;
}

// Plugin routes report expected failures as { ok: false, error }.
async function plugin(route: string, body?: unknown) {
	const data = await api(`${PLUGIN_API}/${route}`, body);
	if (data?.ok === false) throw new Error(data.error ?? "That did not work.");
	return data;
}

type Note = { kind: "default" | "error"; text: string } | null;

/** One status message and a busy flag shared by a page's actions. */
function useAction() {
	const [note, setNote] = React.useState<Note>(null);
	const [busy, setBusy] = React.useState(false);
	const run = async (task: () => Promise<string | void>) => {
		setBusy(true);
		setNote(null);
		try {
			const text = await task();
			if (text) setNote({ kind: "default", text });
		} catch (error: any) {
			setNote({ kind: "error", text: error.message });
		} finally {
			setBusy(false);
		}
	};
	const banner = note && <Banner role="alert" variant={note.kind} description={note.text} />;
	return { run, busy, banner };
}

function Confirm({ ask, onClose }: { ask: { title: string; body: string; action: string; run: () => void } | null; onClose: () => void }) {
	// Kept while closing so the dialog does not empty as it animates out.
	const last = React.useRef(ask);
	if (ask) last.current = ask;
	return (
		<LayerDialog.Alert open={Boolean(ask)} onOpenChange={(open: boolean) => !open && onClose()}>
			<LayerDialog.Content size="sm">
				<LayerDialog.Title>{last.current?.title}</LayerDialog.Title>
				<LayerDialog.Body>
					<Text>{last.current?.body}</Text>
				</LayerDialog.Body>
				<LayerDialog.Actions dismissLabel="Cancel">
					<LayerDialog.Action variant="primary" onClick={() => { ask?.run(); onClose(); }}>
						{last.current?.action}
					</LayerDialog.Action>
				</LayerDialog.Actions>
			</LayerDialog.Content>
		</LayerDialog.Alert>
	);
}

interface Collection {
	slug: string;
	label: string;
}

// Only collections with a "content" editor have a body that can be replaced.
async function loadCollections(): Promise<Collection[]> {
	const { items } = await api("/_emdash/api/schema/collections");
	const all = await Promise.all(
		items
			.filter((c: any) => c.slug !== NEWSLETTERS)
			.map(async (c: any) => {
				const { item } = await api(`/_emdash/api/schema/collections/${c.slug}?includeFields=true`);
				const fields: any[] = item.fields ?? [];
				return fields.some((f) => f.slug === "content" && f.type === "portableText")
					? { slug: c.slug, label: c.label }
					: null;
			}),
	);
	return all.filter(Boolean) as Collection[];
}

// What to say under a token field once one is saved.
const SAVED_TOKEN: Record<string, string> = {
	site: "A token is saved and encrypted. Leave empty to keep it.",
	own: "A token is saved and encrypted. Add EMDASH_ENCRYPTION_KEY to the site to keep the key out of the database. Leave empty to keep it.",
	plain: "A token is saved but could not be encrypted. Check EMDASH_ENCRYPTION_KEY. Leave empty to keep it.",
	unreadable: "The saved token cannot be read with this site’s encryption key. Enter it again.",
};

// Saved apart from the other settings, so a key is only sent when this section is saved.
function EmailCard() {
	const [email, setEmail] = React.useState<any>(null);
	const [apiKey, setApiKey] = React.useState("");
	const [testTo, setTestTo] = React.useState("");
	const { run, busy, banner } = useAction();

	const show = (status: any) => {
		setEmail({ ...status, service: status.service ?? "resend", unset: !status.service });
	};
	React.useEffect(() => { run(async () => show((await plugin("email", {})).email)); }, []);

	if (!email) return banner || <Loader />;

	const set = (patch: any) => setEmail((e: any) => ({ ...e, ...patch }));
	const save = () =>
		run(async () => {
			show((await plugin("email", { action: "save", ...email, apiKey })).email);
			setApiKey("");
			return "Email settings saved.";
		});

	return (
		<Surface className="rounded-lg" style={{ ...card, justifyItems: "stretch" }}>
			<Text variant="heading3" as="h2">Email</Text>
			{email.unset && (
				<Text variant="secondary">Add an email service here, or sign-ups and newsletters will not work.</Text>
			)}
			<Radio.Group legend="Send with" value={email.service} onValueChange={(service: string) => { set({ service }); setApiKey(""); }}>
				<Radio.Item value="resend" label="Resend" />
				<Radio.Item value="cloudflare" label="Cloudflare" />
			</Radio.Group>
			<Input label="From address" type="email" placeholder="no-reply@yourdomain.com" description="Its domain must be set up with the service." value={email.from} onChange={(e) => set({ from: e.target.value })} />
			<Input label="From name" value={email.fromName} onChange={(e) => set({ fromName: e.target.value })} />
			{email.service === "cloudflare" && (
				<Input label="Cloudflare account ID" value={email.accountId} onChange={(e) => set({ accountId: e.target.value })} />
			)}
			<Input
				label="API token"
				type="password"
				autoComplete="off"
				description={SAVED_TOKEN[email.keyStates[email.service]] ?? (email.service === "cloudflare" ? "A Cloudflare token with the Email Sending permission." : "An API key from your Resend dashboard.") + (!email.siteKey ? " Add EMDASH_ENCRYPTION_KEY to the site to keep the key out of the database." : "")}
				placeholder={email.keys[email.service] ? "••••••••••••••••" : ""}
				value={apiKey}
				onChange={(e) => setApiKey(e.target.value)}
			/>
			{email.service === "cloudflare" && (
				<>
					<Switch
						label="My Cloudflare account has Workers Paid"
						checked={email.paid}
						onCheckedChange={(paid: boolean) => set({ paid })}
					/>
					{!email.paid && (
						<Banner
							variant="alert"
							description={
								<>
									Without Workers Paid, Cloudflare only sends to verified email addresses, so subscriptions are off. Existing members can still sign in.{" "}
									<Link href="https://dash.cloudflare.com/?to=/:account/workers/plans" target="_blank" rel="noopener noreferrer">
										Get Workers Paid
									</Link>
								</>
							}
						/>
					)}
				</>
			)}
			<div>
				<Button type="button" variant="primary" loading={busy} disabled={busy} onClick={save}>Save email settings</Button>
			</div>
			<div style={row}>
				<Input label="Send a test to" type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
				<Button
					type="button"
					disabled={busy || !testTo}
					onClick={() => run(async () => { await plugin("email", { action: "test", to: testTo }); return `Test sent to ${testTo}.`; })}
				>
					Send test
				</Button>
			</div>
			<Text variant="secondary">The test uses your saved settings.</Text>
			{banner}
		</Surface>
	);
}

const EMAIL_FIELDS: [string, [string, string][]][] = [
	["New sign-up", [["confirmSubject", "Subject"], ["confirmMessage", "Message"], ["confirmButton", "Button"]]],
	["Sign in", [["signInSubject", "Subject"], ["signInMessage", "Message"], ["signInButton", "Button"]]],
	["Note under both links", [["linkNote", "Note"]]],
	["Delete account", [["deleteSubject", "Subject"], ["deleteMessage", "Message"], ["deleteButton", "Button"], ["deleteNote", "Note"]]],
];

function SettingsTab() {
	const [settings, setSettings] = React.useState<any>(null);
	const [collections, setCollections] = React.useState<Collection[]>([]);
	const { run, busy, banner } = useAction();

	React.useEffect(() => {
		run(async () => {
			const [data, list] = await Promise.all([plugin("settings"), loadCollections()]);
			setCollections(list);
			setSettings(data.settings);
		});
	}, []);

	if (!settings) return banner || <Loader />;

	const set = (patch: any) => setSettings((s: any) => ({ ...s, ...patch }));
	const save = () =>
		run(async () => {
			setSettings((await plugin("settings", settings)).settings);
			return "Saved";
		});

	return (
		<div style={{ display: "grid", gap: 20 }}>
			<Text variant="secondary">
				Choose which content is members-only, then save.
			</Text>
			<EmailCard />
			<Surface className="rounded-lg" style={{ ...card, justifyItems: "stretch" }}>
				<Text variant="heading3" as="h2">Content types</Text>
				<Table>
					<Table.Header>
						<Table.Row>
							<Table.Head>Type</Table.Head>
							<Table.Head>Member content</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{collections.map((c) => (
							<Table.Row key={c.slug}>
								<Table.Cell>{c.label}</Table.Cell>
								<Table.Cell>
									<Switch
										aria-label={`Member content for ${c.label}`}
										checked={settings.collections.includes(c.slug)}
										onCheckedChange={(on: boolean) =>
											set({
												collections: on
													? [...settings.collections, c.slug]
													: settings.collections.filter((s: string) => s !== c.slug),
											})
										}
									/>
								</Table.Cell>
							</Table.Row>
						))}
					</Table.Body>
				</Table>
				<Text variant="secondary">
					Adds a "Members only" switch to the content editor sidebar.
				</Text>
			</Surface>
			<Surface className="rounded-lg" style={{ ...card, justifyItems: "stretch" }}>
				<Text variant="heading3" as="h2">Subscribe prompt</Text>
				<Input label="Heading" value={settings.ctaTitle} onChange={(e) => set({ ctaTitle: e.target.value })} />
				<Input label="Text" value={settings.ctaText} onChange={(e) => set({ ctaText: e.target.value })} />
				<Input label="Button label" value={settings.ctaButton} onChange={(e) => set({ ctaButton: e.target.value })} />
				<Input label="Text before the sign in link" value={settings.ctaMemberText} onChange={(e) => set({ ctaMemberText: e.target.value })} />
				<Input label="Sign in link text" value={settings.ctaSignInText} onChange={(e) => set({ ctaSignInText: e.target.value })} />
				<Input label="Sign-ups closed message" value={settings.ctaClosedText} onChange={(e) => set({ ctaClosedText: e.target.value })} />
				<Text variant="secondary">
					Turning off the Subscribe button under Links also removes the button here. Turning off the Sign in button removes the sign in line.
				</Text>
			</Surface>
			<Surface className="rounded-lg" style={{ ...card, justifyItems: "stretch" }}>
				<Text variant="heading3" as="h2">Newsletter footer</Text>
				<InputArea label="Footer text" rows={4} maxLength={1000} value={settings.footerText} onChange={(e) => set({ footerText: e.target.value })} />
				<Input label="Unsubscribe link text" maxLength={100} value={settings.unsubscribeText} onChange={(e) => set({ unsubscribeText: e.target.value })} />
				<Text variant="secondary">
					Shown under every newsletter, followed by the unsubscribe link, which is always there. {"{site}"} in the footer text becomes your site's name. Leave either field empty to use the standard text.
				</Text>
			</Surface>
			<Surface className="rounded-lg" style={{ ...card, justifyItems: "stretch" }}>
				<Text variant="heading3" as="h2">Account emails</Text>
				<Text variant="secondary">{"{site}"} becomes your site's name. Leave a field empty to use the standard text.</Text>
				{EMAIL_FIELDS.map(([title, fields]) => (
					<React.Fragment key={title}>
						<Text bold>{title}</Text>
						{fields.map(([key, label]) => (
							<Input
								key={key}
								label={label}
								aria-label={`${title}: ${label}`}
								maxLength={500}
								value={settings.emails[key]}
								onChange={(e) => set({ emails: { ...settings.emails, [key]: e.target.value } })}
							/>
						))}
					</React.Fragment>
				))}
			</Surface>
			{banner}
			<div>
				<Button type="button" variant="primary" loading={busy} disabled={busy} onClick={save}>Save settings</Button>
			</div>
		</div>
	);
}

function ButtonCard({ title, showLabel, offNote, textLabel, keys, settings, set }: {
	title: string;
	showLabel: string;
	offNote: string;
	textLabel: string;
	keys: { show: string; text: string; style: string; icon: string };
	settings: any;
	set: (patch: any) => void;
}) {
	return (
		<Surface className="rounded-lg" style={{ ...card, justifyItems: "stretch" }}>
			<Text variant="heading3" as="h2">{title}</Text>
			<Switch label={showLabel} checked={settings[keys.show]} onCheckedChange={(show: boolean) => set({ [keys.show]: show })} />
			{!settings[keys.show] && <Text variant="secondary">{offNote}</Text>}
			<Input label={textLabel} value={settings[keys.text]} onChange={(e) => set({ [keys.text]: e.target.value })} />
			<Radio.Group legend="Button style" value={settings[keys.style]} onValueChange={(style: string) => set({ [keys.style]: style })}>
				<Radio.Item value="text" label="Text only" />
				<Radio.Item value="icon-text" label="Icon and text" />
				<Radio.Item value="icon" label="Icon only" />
			</Radio.Group>
			{settings[keys.style] !== "text" && (
				<div style={{ display: "grid", gap: 8 }}>
					<Text as="span">Icon</Text>
					<div style={row}>
						{Object.entries(ICONS).map(([name, path]) => (
							<Button
								key={name}
								type="button"
								variant={settings[keys.icon] === name ? "primary" : "secondary"}
								aria-label={`${name} icon`}
								aria-pressed={settings[keys.icon] === name}
								onClick={() => set({ [keys.icon]: name })}
							>
								<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
									<path d={path} />
								</svg>
							</Button>
						))}
					</div>
				</div>
			)}
		</Surface>
	);
}

function LinksTab() {
	const [settings, setSettings] = React.useState<any>(null);
	const { run, busy, banner } = useAction();
	React.useEffect(() => { run(async () => setSettings((await plugin("settings")).settings)); }, []);

	if (!settings) return banner || <Loader />;

	const set = (patch: any) => setSettings((s: any) => ({ ...s, ...patch }));
	const save = () =>
		run(async () => {
			// The server returns what it kept, so a rejected address shows its default.
			setSettings((await plugin("settings", settings)).settings);
			return "Saved";
		});
	const full = (url: string) => (url.startsWith("/") ? window.location.origin + url : url);

	return (
		<div style={{ display: "grid", gap: 20 }}>
			<Surface className="rounded-lg" style={{ ...card, justifyItems: "stretch" }}>
				<Text variant="heading3" as="h2">Links</Text>
				<Text variant="secondary">A path on this site, such as /join. Sign in and Sign up can also be a full https address. Emailed sign-in and delete links open under the Account address.</Text>
				<Input label="Sign in" description={full(settings.signInUrl)} value={settings.signInUrl} onChange={(e) => set({ signInUrl: e.target.value })} />
				<Input label="Sign up" description={full(settings.subscribeUrl)} value={settings.subscribeUrl} onChange={(e) => set({ subscribeUrl: e.target.value })} />
				<Input label="Account" description={full(settings.accountUrl)} value={settings.accountUrl} onChange={(e) => set({ accountUrl: e.target.value })} />
				<Input label="Unsubscribe" description={full(settings.unsubscribeUrl)} value={settings.unsubscribeUrl} onChange={(e) => set({ unsubscribeUrl: e.target.value })} />
			</Surface>
			<ButtonCard
				title="Sign in button" showLabel="Show the Sign in button" offNote="The sign in page is closed, so members cannot sign back in." textLabel="Sign in button text"
				keys={{ show: "showSignIn", text: "signInText", style: "signInStyle", icon: "signInIcon" }}
				settings={settings} set={set}
			/>
			<ButtonCard
				title="Subscribe button" showLabel="Show the Subscribe button" offNote="The subscribe page is closed and no new members can join." textLabel="Signup button text"
				keys={{ show: "showSubscribe", text: "buttonText", style: "buttonStyle", icon: "buttonIcon" }}
				settings={settings} set={set}
			/>
			<ButtonCard
				title="Account button" showLabel="Show the Account button to signed-in members" offNote="The header link is hidden. The account page stays open." textLabel="Account button text"
				keys={{ show: "showAccount", text: "accountText", style: "accountStyle", icon: "accountIcon" }}
				settings={settings} set={set}
			/>
			{banner}
			<div>
				<Button type="button" variant="primary" loading={busy} disabled={busy} onClick={save}>Save links</Button>
			</div>
		</div>
	);
}

type Screens = Record<string, any[]>;

function PageCard({ page, content, edited, version, onChange, onReset }: {
	page: (typeof MEMBER_PAGES)[number];
	content: Screens;
	edited: Screens;
	version: number;
	onChange: (key: string, blocks: any[]) => void;
	onReset: (key: string) => void;
}) {
	const [screenId, setScreenId] = React.useState(page.screens[0].id);
	const screen = page.screens.find((s) => s.id === screenId) ?? page.screens[0];
	const key = `${page.id}.${screen.id}`;
	return (
		<Surface className="rounded-lg" style={{ ...card, justifyItems: "stretch" }}>
			<Text variant="heading3" as="h2">{page.label}</Text>
			{page.screens.length > 1 && (
				<div style={row} role="group" aria-label={`${page.label} screens`}>
					{page.screens.map((s) => (
						<Button key={s.id} type="button" size="sm" variant={s.id === screen.id ? "primary" : "secondary"} aria-pressed={s.id === screen.id} onClick={() => setScreenId(s.id)}>
							{s.label}
						</Button>
					))}
				</div>
			)}
			{/* The editor reads its content once, so a new screen or a reset needs a new one. */}
			<PortableTextEditor key={`${key}-${version}`} value={content[key]} onChange={(blocks: any[]) => onChange(key, blocks)} />
			<div style={{ display: "grid", gap: 4 }}>
				{screen.tokens.map((name) => (
					<Text key={name} variant="secondary" size="sm">
						<code>{`{${name}}`}</code> {TOKENS[name as keyof typeof TOKENS]}
					</Text>
				))}
			</div>
			{edited[key] && (
				<div>
					<Button type="button" size="sm" onClick={() => onReset(key)}>Use the standard text</Button>
				</div>
			)}
		</Surface>
	);
}

function PagesTab() {
	const [state, setState] = React.useState<{ defaults: Screens; saved: Screens } | null>(null);
	const [version, setVersion] = React.useState(0);
	const { run, busy, banner } = useAction();
	React.useEffect(() => { run(async () => setState(await plugin("pages"))); }, []);

	if (!state) return banner || <Loader />;

	const save = () =>
		run(async () => {
			setState(await plugin("pages", { saved: state.saved }));
			return "Saved";
		});
	const change = (key: string, blocks: any[]) => setState((s) => s && { ...s, saved: { ...s.saved, [key]: blocks } });
	const reset = (key: string) => {
		setState((s) => {
			if (!s) return s;
			const { [key]: _gone, ...saved } = s.saved;
			return { ...s, saved };
		});
		setVersion((v) => v + 1);
	};
	const content = { ...state.defaults, ...state.saved };

	return (
		<div style={{ display: "grid", gap: 20 }}>
			<Text variant="secondary">
				What members see on each page. Put <code>{"{form}"}</code>, <code>{"{button}"}</code>, <code>{"{signout}"}</code> and <code>{"{delete}"}</code> on a line of their own. Text after a colon is the label, as in <code>{"{form:Join now}"}</code>.
			</Text>
			{MEMBER_PAGES.map((p) => (
				<PageCard key={p.id} page={p} content={content} edited={state.saved} version={version} onChange={change} onReset={reset} />
			))}
			{banner}
			<div>
				<Button type="button" variant="primary" loading={busy} disabled={busy} onClick={save}>Save pages</Button>
			</div>
		</div>
	);
}

function MembersList() {
	const [data, setData] = React.useState<any>(null);
	const [email, setEmail] = React.useState("");
	const [name, setName] = React.useState("");
	const [ask, setAsk] = React.useState<any>(null);
	const { run, busy, banner } = useAction();

	const load = async (cursor?: string) => {
		const next = await plugin("members", { cursor });
		setData((current: any) => (cursor ? { ...next, members: [...current.members, ...next.members] } : next));
	};
	React.useEffect(() => { run(() => load()); }, []);

	const add = (event: React.FormEvent) => {
		event.preventDefault();
		run(async () => {
			await plugin("members", { action: "add", email, name });
			setEmail("");
			setName("");
			await load();
			return "Member added.";
		});
	};

	const exportCsv = () =>
		run(async () => {
			const all: any[] = [];
			let cursor: string | undefined;
			do {
				const next = await plugin("members", { cursor });
				all.push(...next.members);
				cursor = next.cursor ?? undefined;
			} while (cursor);
			// A leading quote stops spreadsheets running a name as a formula.
			const cell = (v: unknown) => `"${String(v ?? "").replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
			const lines = [["email", "name", "newsletter", "source", "joined"], ...all.map((m) => [m.email, m.name, m.newsletter, m.source, m.createdAt])];
			const link = document.createElement("a");
			link.href = URL.createObjectURL(new Blob([lines.map((l) => l.map(cell).join(",")).join("\n")], { type: "text/csv" }));
			link.download = "members.csv";
			link.click();
			URL.revokeObjectURL(link.href);
		});

	return (
		<div style={{ display: "grid", gap: 20 }}>
			<Text variant="secondary">
				{data ? `${data.total} members, ${data.subscribed} subscribed to the newsletter.` : "Loading members."}
			</Text>
			<Surface className="rounded-lg" style={card}>
				<form onSubmit={add} style={row}>
					<Input label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
					<Input label="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
					<Button type="submit" variant="primary" disabled={busy}>Add member</Button>
				</form>
				<Text variant="secondary">Only add people who have asked to receive your email.</Text>
			</Surface>
			{banner}
			{!data ? (
				<Loader />
			) : (
				<Surface className="rounded-lg" style={{ overflowX: "auto" }}>
					<Table>
						<Table.Header>
							<Table.Row>
								<Table.Head>Email</Table.Head>
								<Table.Head>Name</Table.Head>
								<Table.Head>Newsletter</Table.Head>
								<Table.Head>Joined</Table.Head>
								<Table.Head />
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{data.members.map((m: any) => (
								<Table.Row key={m.id}>
									<Table.Cell>{m.email}</Table.Cell>
									<Table.Cell>{m.name}</Table.Cell>
									<Table.Cell>{m.newsletter ? "Yes" : "No"}</Table.Cell>
									<Table.Cell>{new Date(m.createdAt).toLocaleDateString()}</Table.Cell>
									<Table.Cell>
										<Button
											type="button"
											variant="secondary-destructive"
											size="sm"
											onClick={() =>
												setAsk({
													title: "Delete member?",
													body: `${m.email} will be removed and signed out. This cannot be undone.`,
													action: "Delete",
													run: () => run(async () => { await plugin("members", { action: "delete", id: m.id }); await load(); }),
												})
											}
										>
											Delete
										</Button>
									</Table.Cell>
								</Table.Row>
							))}
						</Table.Body>
					</Table>
				</Surface>
			)}
			<div style={row}>
				{data?.cursor && <Button type="button" onClick={() => run(() => load(data.cursor))}>Load more</Button>}
				<Button type="button" disabled={busy || !data?.total} onClick={exportCsv}>Export CSV</Button>
			</div>
			<Confirm ask={ask} onClose={() => setAsk(null)} />
		</div>
	);
}

function MembersPage() {
	const [tab, setTab] = React.useState(() => new URLSearchParams(window.location.search).get("tab") ?? "members");
	const open = (next: string) => {
		setTab(next);
		window.history.replaceState(window.history.state, "", `?tab=${next}`);
	};
	return (
		<div style={page}>
			<Text variant="heading1" as="h1">Members</Text>
			<div>
				<Tabs
					value={tab}
					onValueChange={open}
					tabs={[
						{ value: "members", label: "Members" },
						{ value: "newsletter", label: "Send newsletter" },
						{ value: "pages", label: "Pages" },
						{ value: "links", label: "Links" },
						{ value: "settings", label: "Settings" },
					]}
				/>
			</div>
			{tab === "pages" ? <PagesTab /> : tab === "links" ? <LinksTab /> : tab === "settings" ? <SettingsTab /> : tab === "newsletter" ? <NewsletterTab /> : <MembersList />}
		</div>
	);
}

// A newsletter is an ordinary content entry that is never published: no revisions,
// so what is saved is what gets sent, and no public page.
async function createNewsletterType() {
	await api("/_emdash/api/schema/collections", {
		slug: NEWSLETTERS,
		label: "Newsletters",
		labelSingular: "Newsletter",
		supports: [],
		routable: false,
	});
	const fields = `/_emdash/api/schema/collections/${NEWSLETTERS}/fields`;
	await api(fields, { slug: "title", label: "Subject", type: "string", required: true });
	await api(fields, { slug: "content", label: "Content", type: "portableText" });
}

function NewsletterTab() {
	const [state, setState] = React.useState<any>(null);
	const [testEmail, setTestEmail] = React.useState("");
	const [ask, setAsk] = React.useState<any>(null);
	const { run, busy, banner } = useAction();

	const load = async () => {
		const { items: types } = await api("/_emdash/api/schema/collections");
		if (!types.some((c: any) => c.slug === NEWSLETTERS)) return setState({ missing: true });
		const [content, sends] = await Promise.all([
			api(`/_emdash/api/content/${NEWSLETTERS}?limit=50`),
			plugin("newsletters", {}),
		]);
		setState({ items: content.items, sends: sends.sends, subscribed: sends.subscribed, scheduled: sends.scheduled });
	};
	React.useEffect(() => { run(load); }, []);

	// Refresh progress while a send is running.
	const sending = state?.sends?.some((s: any) => s.status === "sending");
	React.useEffect(() => {
		if (!sending) return;
		const timer = setInterval(() => load().catch(() => {}), 10_000);
		return () => clearInterval(timer);
	}, [sending]);

	if (!state) return banner || <Loader />;

	if (state.missing) {
		return (
			<div style={{ display: "grid", gap: 20 }}>
				<Text variant="secondary">Newsletters are written in the normal editor. Create the content type to start.</Text>
				{banner}
				<div>
					<Button
						type="button"
						variant="primary"
						loading={busy}
						onClick={() => run(async () => { await createNewsletterType(); window.location.reload(); })}
					>
						Create Newsletters
					</Button>
				</div>
			</div>
		);
	}

	const send = (item: any, previous: any) =>
		setAsk({
			title: previous ? "Send this newsletter again?" : "Send newsletter?",
			body: `"${item.data.title}" will be emailed to ${state.subscribed} subscribers${previous ? ", including anyone who already received it" : ""}. Save any edits first.${state.scheduled[item.id] ? " Its scheduled send will be cancelled." : ""}`,
			action: "Send",
			run: () => run(async () => { await plugin("newsletters", { action: "send", id: item.id }); await load(); return "Sending started."; }),
		});

	return (
		<div style={{ display: "grid", gap: 20 }}>
			<Text variant="secondary">
				{state.subscribed} subscribers. Write and save a newsletter, send yourself a test, then send it.
			</Text>
			<div style={row}>
				<Button type="button" variant="primary" onClick={() => window.location.assign(`/_emdash/admin/content/${NEWSLETTERS}/new`)}>
					New newsletter
				</Button>
				<Input label="Test address" type="email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} />
			</div>
			{banner}
			{state.items.length === 0 && <Text variant="secondary">No newsletters yet.</Text>}
			{state.items.map((item: any) => {
				const latest = state.sends.find((s: any) => s.newsletterId === item.id);
				return (
					<Surface key={item.id} className="rounded-lg" style={card}>
						<Text variant="heading3" as="h2">{item.data.title || "Untitled"}</Text>
						{latest && (
							<Text variant="secondary">
								{latest.status === "done" ? "Sent" : latest.status === "cancelled" ? "Cancelled" : latest.lastError ? "Waiting to retry" : "Sending"}: {latest.sent} of {latest.total}
								{latest.failed ? `, ${latest.failed} failed` : ""}
								{latest.lastError ? ` (${latest.lastError})` : ""}. Started {new Date(latest.createdAt).toLocaleString()}.
							</Text>
						)}
						{state.scheduled[item.id] && (
							<Text variant="secondary">Scheduled for {when(state.scheduled[item.id])}.</Text>
						)}
						<div style={row}>
							<Button type="button" onClick={() => window.location.assign(`/_emdash/admin/content/${NEWSLETTERS}/${item.id}`)}>Edit</Button>
							<Button
								type="button"
								disabled={busy || !testEmail}
								onClick={() => run(async () => { await plugin("newsletters", { action: "test", id: item.id, email: testEmail }); return `Test sent to ${testEmail}.`; })}
							>
								Send test
							</Button>
							<Button
								type="button"
								variant="primary"
								disabled={busy || latest?.status === "sending" || !state.subscribed}
								onClick={() => send(item, latest)}
							>
								Send to subscribers
							</Button>
							{state.scheduled[item.id] && (
								<Button
									type="button"
									disabled={busy}
									onClick={() => run(async () => { await plugin("newsletters", { action: "unschedule", id: item.id }); await load(); })}
								>
									Cancel schedule
								</Button>
							)}
							{latest?.status === "sending" && (
								<Button
									type="button"
									variant="secondary-destructive"
									onClick={() => run(async () => { await plugin("newsletters", { action: "cancel", id: latest.id }); await load(); })}
								>
									Stop sending
								</Button>
							)}
						</div>
					</Surface>
				);
			})}
			<Confirm ask={ask} onClose={() => setAsk(null)} />
		</div>
	);
}

const visibility = (collection: string, id: string, membersOnly?: boolean) =>
	plugin("visibility", { collection, id, membersOnly });

/** The "Visibility" panel beside the editor, for member content types. */
function VisibilityPanel({ collection, entry }: { collection: string; entry: { id: string } }) {
	const [locked, setLocked] = React.useState<boolean | null>(null);
	const { run, busy, banner } = useAction();
	React.useEffect(() => { run(async () => setLocked((await visibility(collection, entry.id)).membersOnly)); }, [collection, entry.id]);

	if (locked === null) return banner || <Loader />;

	return (
		<div style={{ display: "grid", gap: 12 }}>
			<Switch
				label="Members only"
				checked={locked}
				disabled={busy}
				onCheckedChange={(on: boolean) => run(async () => setLocked((await visibility(collection, entry.id, on)).membersOnly))}
			/>
			<Text variant="secondary">
				{locked ? "Only members can read this." : "Anyone can read this."} Changes here save at once.
			</Text>
			{banner}
		</div>
	);
}

matchEmailLook();

const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/** The chosen day at the chosen "HH:MM", in the browser's time zone. */
function atTime(day: Date, time: string) {
	const [hours, minutes] = time.split(":").map(Number);
	const at = new Date(day);
	at.setHours(hours, minutes, 0, 0);
	return at;
}

/** The "Send later" panel beside a newsletter. */
function SchedulePanel({ entry }: { entry: { id: string } }) {
	const [state, setState] = React.useState<{ at?: string; sentAt?: string; subscribed: number } | null>(null);
	const [day, setDay] = React.useState<Date | undefined>();
	const [time, setTime] = React.useState("09:00");
	const { run, busy, banner } = useAction();
	const load = async () => {
		const data = await plugin("newsletters", {});
		const sent = data.sends.find((s: any) => s.newsletterId === entry.id && s.status !== "cancelled");
		setState({ at: data.scheduled[entry.id], sentAt: sent?.createdAt, subscribed: data.subscribed });
	};
	React.useEffect(() => { run(load); }, [entry.id]);

	if (!state) return banner || <Loader />;

	const change = (body: object) => run(async () => { await plugin("newsletters", { ...body, id: entry.id }); await load(); });
	const today = new Date();
	today.setHours(0, 0, 0, 0);

	return (
		<div style={{ display: "grid", gap: 12, justifyItems: "start" }}>
			{state.sentAt && <Text variant="secondary">Already sent {when(state.sentAt)}. Scheduling sends it again.</Text>}
			{state.at ? (
				<>
					<Text>Scheduled for {when(state.at)}.</Text>
					<Text variant="secondary">The version saved at that time is sent to your subscribers.</Text>
					<Button type="button" variant="secondary-destructive" loading={busy} onClick={() => change({ action: "unschedule" })}>
						Cancel schedule
					</Button>
				</>
			) : (
				<>
					<DatePicker mode="single" selected={day} onChange={setDay} disabled={{ before: today }} />
					<Input label="Time" type="time" description="Your local time." value={time} onChange={(e) => setTime(e.target.value)} />
					<Text variant="secondary">
						{state.subscribed} subscribers. The version saved at that time is sent.
					</Text>
					<Button
						type="button"
						variant="primary"
						loading={busy}
						disabled={busy || !day || !time}
						onClick={() => day && change({ action: "schedule", at: atTime(day, time).toISOString() })}
					>
						Schedule send
					</Button>
				</>
			)}
			{banner}
		</div>
	);
}

/** The "Email preview" panel beside a newsletter: the same HTML that gets sent. */
function PreviewPanel({ entry }: { entry: { id: string } }) {
	const [email, setEmail] = React.useState<{ subject: string; html: string } | null>(null);
	const { run, busy, banner } = useAction();
	return (
		<div style={{ display: "grid", gap: 12, justifyItems: "start" }}>
			<Text variant="secondary">Shows the last saved version, so save first.</Text>
			<Button type="button" loading={busy} onClick={() => run(async () => setEmail(await plugin("newsletters", { action: "preview", id: entry.id })))}>
				Preview email
			</Button>
			{banner}
			<LayerDialog.Root open={Boolean(email)} onOpenChange={(open: boolean) => !open && setEmail(null)}>
				<LayerDialog.Content size="xl">
					<LayerDialog.Title>{email?.subject || "No subject yet"}</LayerDialog.Title>
					<LayerDialog.Body>
						<iframe title="Email preview" sandbox="" srcDoc={email?.html ?? ""} style={{ width: "100%", height: "65vh", border: 0, background: "#fff" }} />
					</LayerDialog.Body>
				</LayerDialog.Content>
			</LayerDialog.Root>
		</div>
	);
}

export const contentEditorPanels: PluginAdminExports["contentEditorPanels"] = [
	{
		id: "schedule",
		title: "Send later",
		component: SchedulePanel,
		minRole: 50,
		order: 1,
		isVisible: ({ collection }) => collection === NEWSLETTERS,
	},
	{
		id: "preview",
		order: 2,
		title: "Email preview",
		component: PreviewPanel,
		// The preview route needs the same rights as sending.
		minRole: 50,
		isVisible: ({ collection }) => collection === NEWSLETTERS,
	},
	{
		id: "visibility",
		title: "Visibility",
		component: VisibilityPanel,
		// Editors and above, matching the route.
		minRole: 40,
		isVisible: async ({ collection, entry }) => (await visibility(collection, entry.id)).limited,
	},
];

export const pages: PluginAdminExports["pages"] = {
	"/members": MembersPage,
};
