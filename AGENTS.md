# Setting up Members (instructions for coding agents)

You are helping someone add `emdash-plugin-members` to their EmDash site: free email members, sign-in by emailed link, members-only content and newsletters. The plugin stores the data and sends the email. **The site supplies the pages**, so installing the package alone does nothing visible. Do every step below.

## Ask the user first

- Which content types should be able to be members-only (posts, docs and so on)?
- Which email service: Resend, or Cloudflare Email Sending? Both need a domain verified with that service.
- Should the header show Sign in, Subscribe and Account links?

Do not ask for API keys in chat and do not write them into files. The user enters them under **Members → Settings** in the admin.

## 1. Install and register

```sh
pnpm add github:Emrekt-Dev/emdash-plugin-members
```

```js
// astro.config.mjs
import { membersPlugin } from "emdash-plugin-members";
emdash({ plugins: [membersPlugin()] });
```

The site must be server-rendered (`output: "server"`).

## 2. Middleware (`src/middleware.ts`)

```ts
import { sequence } from "astro:middleware";
import { memberLinks, membersOnlySearch } from "emdash-plugin-members/middleware";

export const onRequest = sequence(memberLinks(), membersOnlySearch());
```

Keep any middleware the site already has in the same `sequence()`. `membersOnlySearch()` stops search quoting members-only text. `memberLinks()` serves custom page addresses and hides pages whose button is off.

## 3. Member pages

Create these in `src/pages/`, using the site's own layout and styles. All text comes from `getPage(Astro, page, screen, options)`, which returns parts to draw in order: `{ type: "text", blocks }` with `<PortableText>` from `emdash/ui`, and `form`, `button`, `signout` or `delete` parts, each with a `label`, drawn by the page.

| File | Plugin calls (`membersApi`) | Screens |
| --- | --- | --- |
| `subscribe.astro` | `subscribe { email, name, website, next }` | `subscribe`: `form`, `sent` |
| `signin.astro` | `subscribe { email, website, next }` | `signin`: `form`, `formClosed`, `sent`, `sentClosed` |
| `account/verify.astro` | `verify { token }` returns `{ ok, session, next, created }` | `signin`: `verifying`, `expired`; `subscribe`: `confirmed` |
| `account/index.astro` | `update { session, name, newsletter }`, `logout { session }`, `delete-account { session }` | `account`: `main`; `delete`: `request`, `requested` |
| `account/delete.astro` | `confirm-delete { token }` | `delete`: `confirm`, `deleted`, `expired` |
| `unsubscribe.astro` | `unsubscribe { token, confirm }` returns `{ ok, email, newsletter }` | `unsubscribe`: `confirm`, `done`, `unknown` |

The other helpers in `emdash-plugin-members/site` are `getMember`, `setSession`, `clearSession`, `sessionToken`, `getLinks`, `getSignupsOpen`, `isOwnPost` and `withNext`. Read `node_modules/emdash-plugin-members/src/site.ts` for their signatures and `src/pages.mjs` for every screen.

Rules that are easy to get wrong:

- Act on a form post only when `isOwnPost(Astro)` is true. EmDash turns off Astro's origin check.
- On `verify`, `account`, `delete` and `unsubscribe`, set `Cache-Control: private, no-store`. On the pages that take a `token`, set `Referrer-Policy: same-origin` (not `no-referrer`, which breaks the form post).
- `verify` must not sign in on a plain GET, or a mail scanner uses up the link. Render a `<form method="post">` and submit it with a small inline script, with a button inside `<noscript>`.
- After `verify` succeeds, call `setSession(Astro, result.session)`. If `result.created`, redirect to the same page with `?welcome` and show `subscribe.confirmed`, linking its button to the account page. Otherwise redirect to `result.next`.
- `delete` must wait for a button press. Never submit it automatically.
- The subscribe and sign-in forms need a hidden `website` field that people never see (it catches bots) and a hidden `next` field.
- Show the same wording to members and strangers, so a form does not reveal who is a member.

Example:

```astro
---
import { PortableText } from "emdash/ui";
import Base from "../layouts/Base.astro";
import { isOwnPost, membersApi, getPage } from "emdash-plugin-members/site";

Astro.response.headers.set("Cache-Control", "private, no-store");
Astro.response.headers.set("Referrer-Policy", "same-origin");

const token = Astro.url.searchParams.get("token") ?? "";
const result = await membersApi(Astro, "unsubscribe", { token, confirm: isOwnPost(Astro) });
const screen = !result?.ok ? "unknown" : result.newsletter ? "confirm" : "done";
const parts = await getPage(Astro, "unsubscribe", screen, { email: result?.email });
---
<Base title="Unsubscribe">
  {parts.map((part) =>
    part.type === "text" ? <PortableText value={part.blocks as any} />
    : part.type === "button" ? <form method="post"><button>{part.label || "Unsubscribe"}</button></form>
    : null,
  )}
</Base>
```

## 4. Header links

```astro
---
import MemberButtons from "emdash-plugin-members/MemberButtons.astro";
---
<MemberButtons />
```

Style `.member-link` from a global stylesheet.

## 5. Members-only content

In every page that prints the body of a content type that can be members-only:

```astro
---
import { getGate } from "emdash-plugin-members/site";

const gate = await getGate(Astro, "posts", entry); // in the frontmatter
---
{gate.locked ? <YourSubscribePrompt cta={gate.cta} /> : <PortableText value={entry.data.content} />}
```

The prompt shows `cta.title` and `cta.text`; the subscribe button only when `cta.showSubscribe && cta.signupsOpen`; the sign-in line only when `cta.showSignIn`. Link with `withNext(url, Astro.url.pathname)` so the reader comes back.

Only pages that call `getGate` are protected. Check list pages, RSS feeds, API routes and meta descriptions for members-only text. Files and images in a locked body stay reachable by their direct address; tell the user.

## 6. Scheduled jobs

Newsletters are sent by a scheduled job. On Cloudflare the Worker needs `src/worker.ts` exporting the handler from `@emdash-cms/cloudflare/worker` and a cron trigger of `* * * * *`. Check the site has both before adding them.

## 7. What the user does in the admin

1. **Members → Settings**: choose the email service, enter the From address and key, save and send a test.
2. With Cloudflare, sign-ups stay off until they confirm the account has Workers Paid.
3. Switch on **Member content** for the chosen types, then **Members only** on each item (the **Visibility** panel).
4. **Members → Links** and **Members → Pages** change addresses and wording.

`EMDASH_ENCRYPTION_KEY` is recommended: see "Encryption key" in the README.

## Check it works

Restart the dev server, then: `/subscribe` loads; a test sign-up receives the email; its link shows the confirmation; a members-only entry is locked in a private window; unsubscribe works from a test newsletter.

- `/subscribe` or `/signin` is "not found": its button is off under **Members → Links**.
- `/subscribe` redirects to sign in, or no email arrives for a new address: sign-ups are closed (email not set up, or Cloudflare without the Workers Paid switch).
- A link says it has expired: links work once and last 30 minutes.
