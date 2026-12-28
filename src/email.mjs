/** Email bodies. Newsletter content is Portable Text; only text, lists and images are rendered. */
export function escapeHtml(s) {
	return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function absoluteUrl(url, base) {
	const u = String(url ?? "").trim();
	if (/^(https?:|mailto:)/i.test(u)) return u;
	if (/^\/(?!\/)/.test(u)) return base + u;
	return "";
}

const MARKS = { strong: "strong", em: "em", underline: "u", "strike-through": "s", code: "code" };

function spans(block, base) {
	const defs = new Map((block.markDefs ?? []).map((d) => [d._key, d]));
	let html = "";
	let text = "";
	for (const span of block.children ?? []) {
		let out = escapeHtml(span.text).replace(/\n/g, "<br>");
		let plain = span.text ?? "";
		for (const mark of span.marks ?? []) {
			const href = absoluteUrl(defs.get(mark)?.href, base);
			if (MARKS[mark]) out = `<${MARKS[mark]}>${out}</${MARKS[mark]}>`;
			else if (href) {
				out = `<a href="${escapeHtml(href)}">${out}</a>`;
				plain = `${plain} (${href})`;
			}
		}
		html += out;
		text += plain;
	}
	return { html, text };
}

export function renderBlocks(blocks, base) {
	const html = [];
	const text = [];
	let list = null;
	const closeList = () => {
		if (list) html.push(`</${list}>`);
		list = null;
	};
	for (const block of Array.isArray(blocks) ? blocks : []) {
		if (block._type === "block") {
			const s = spans(block, base);
			if (block.listItem) {
				const tag = block.listItem === "number" ? "ol" : "ul";
				if (list !== tag) {
					closeList();
					list = tag;
					html.push(`<${tag}>`);
				}
				html.push(`<li>${s.html}</li>`);
				text.push(`- ${s.text}`);
				continue;
			}
			closeList();
			const tag = /^(h[1-6]|blockquote)$/.test(block.style) ? block.style : "p";
			html.push(`<${tag}>${s.html || "&nbsp;"}</${tag}>`);
			text.push(s.text);
			continue;
		}
		closeList();
		if (block._type === "image") {
			const url = block.asset?.url ?? (block.asset?._ref ? `/_emdash/api/media/file/${block.asset._ref}` : "");
			const src = absoluteUrl(url, base);
			if (src) html.push(`<p><img src="${escapeHtml(src)}" alt="${escapeHtml(block.alt)}" style="max-width:100%;height:auto"></p>`);
		} else if (block._type === "break") {
			html.push("<hr>");
			text.push("---");
		}
	}
	closeList();
	return { html: html.join("\n"), text: text.join("\n\n") };
}

export function layout(inner, footer = "") {
	return `<!doctype html><html><body style="margin:0;padding:24px;font:16px/1.6 -apple-system,'Segoe UI',sans-serif;color:#111;background:#fff">
<div style="max-width:600px;margin:0 auto">${inner}${footer ? `<hr style="margin:32px 0 16px;border:0;border-top:1px solid #ddd"><p style="font-size:13px;color:#666">${footer}</p>` : ""}</div></body></html>`;
}

export function deleteEmail({ siteName, link }) {
	const note = "The link works once and expires in 30 minutes. If you did not ask for this, ignore this email and your account stays.";
	return {
		subject: `Delete your account — ${siteName}`,
		text: `Delete your account on ${siteName}:\n\n${link}\n\n${note}`,
		html: layout(
			`<p>Delete your account on ${escapeHtml(siteName)}:</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#111;color:#fff;border-radius:8px;text-decoration:none">Delete my account</a></p>
<p style="font-size:13px;color:#666">${note}</p>`,
		),
	};
}

export function signInEmail({ siteName, link, isNew }) {
	const action = isNew ? "Confirm your subscription" : "Sign in";
	return {
		subject: `${action} — ${siteName}`,
		text: `${action} to ${siteName}:\n\n${link}\n\nThe link works once and expires in 30 minutes. If you did not ask for this, ignore this email.`,
		html: layout(
			`<p>${escapeHtml(action)} to ${escapeHtml(siteName)}:</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#111;color:#fff;border-radius:8px;text-decoration:none">${escapeHtml(action)}</a></p>
<p style="font-size:13px;color:#666">The link works once and expires in 30 minutes. If you did not ask for this, ignore this email.</p>`,
		),
	};
}
