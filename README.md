# emdash-plugin-members

Free email members for an EmDash site: sign-up with an emailed link, members-only content and newsletters.

## Install

```bash
pnpm add github:Emrekt-Dev/emdash-plugin-members
```

## Set up in a site

1. `astro.config.mjs`: add `membersPlugin()` to `emdash({ plugins })`.
2. `src/middleware.ts`: add `membersOnlySearch()` from `emdash-plugin-members/middleware`, so search does not quote members-only text.
3. Header: add the Sign in and Subscribe buttons (see below). The plugin does not add them by itself.
4. Pages: the site provides `/signin`, `/subscribe`, `/account`, `/account/verify`, `/account/delete` and `/unsubscribe` with the helpers in `emdash-plugin-members/site`. The emails link to the last three. `delete-account` only emails a link; the account is removed when `/account/delete` posts its token to `confirm-delete`.
5. In each content page, call `getGate(Astro, collection, entry)` and render a subscribe prompt instead of the body when `gate.locked`. `gate.cta` carries its wording from **Members → Settings**. Always show `text`; show `button` only when `showSubscribe` is true, and the sign in line only when `showSignIn` is true.

## Use in the admin

- **Members → Settings**: set up email, and switch on **Member content** for the types that can be members-only. That adds a **Members only** switch, off by default, in the **Visibility** panel beside each item's editor, which saves at once. Anyone signed in to the admin as Contributor or above can still read locked items. A "Members only" field added by 0.1.6 or earlier no longer does anything and can be deleted from the content type.
- **Members**: add, delete and export members.
- **Members → Send newsletter**: creates a Newsletters content type on first use. Write one in the editor, send a test, then send it. The line above the Unsubscribe link is **Newsletter footer** under **Members → Settings**. While a newsletter is open, the editor uses the email's styles rather than the admin's, and **Email preview** in the sidebar shows the saved newsletter exactly as built for sending. Use the preview for buttons, galleries, columns and other blocks the editor draws as cards.

## Links and header buttons

**Members → Links** sets where Sign in and Subscribe point, and, separately for the header Sign in and Subscribe buttons, whether each shows, with its text, style and icon. With `memberLinks()` added, turning a button off also makes its page (`/signin` or `/subscribe`) not found, and turning Subscribe off stops new sign-ups. Add them to your header:

```astro
---
import MemberButtons from "emdash-plugin-members/MemberButtons.astro";
---
<MemberButtons />
```

Members who are signed in get an Account link instead. Each link has the class `member-link`, or the one you pass as `class`. Style it from a global stylesheet, since a layout's scoped styles do not reach it. For your own markup, read the settings with `getLinks()` from `emdash-plugin-members/site`.

Add `memberLinks()` from `emdash-plugin-members/middleware` so a new path such as `/join` serves your `/subscribe` page.

## Email

Everything is set under **Members → Settings**: the service, From address, From name and token. No other email plugin is needed.

Sign-ups stay off with Cloudflare until you switch on that your Cloudflare account has Workers Paid and save. Existing members can still sign in.

- **Resend**: an API key and a From address on a domain verified with Resend.
- **Cloudflare Email Sending**: account ID, an API token with Email Sending Write, and a From address on an onboarded domain. Reaching anyone beyond your verified addresses needs Workers Paid, and Cloudflare describes the service as transactional: check its terms before sending newsletters.

No environment variables are needed. API keys are stored as plain text in the site's database, so treat database backups and exports as sensitive. A saved key is never shown again.

Newsletters are sent 20 a minute by a scheduled job, so the site needs a cron trigger. If the service refuses the key or hits a limit, sending waits and retries; **Stop sending** cancels it. Emails keep headings, alignment, lists (nested too), quotes, code, tables, galleries, image size and captions, and HTML blocks. Video, iframes and embeds become links, since mail apps cannot show them. Your site's theme is not applied.

Resend and Cloudflare sends carry a one-click `List-Unsubscribe` header.

Only pages that call `getGate` are protected. Images and files used in a members-only body are still reachable by their direct address.
