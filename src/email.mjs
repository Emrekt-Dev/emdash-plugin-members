/**
 * Email bodies. Mail apps ignore most stylesheets, so newsletter content is
 * Portable Text rendered with inline styles, and tables where a layout needs one.
 */
export function escapeHtml(s) {
	return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function absoluteUrl(url, base) {
	const u = String(url ?? "").trim();
	if (/^(https?:|mailto:)/i.test(u)) return u;
	if (/^\/(?!\/)/.test(u)) return base + u;
	return "";
}

const MARKS = { strong: "strong", em: "em", underline: "u", "strike-through": "s", code: "code", subscript: "sub", superscript: "sup" };
const ALIGN = new Set(["center", "right", "justify"]);
const align = (value) => (ALIGN.has(value) ? ` style="text-align:${value}"` : "");
const CODE = "font-family:ui-monospace,Menlo,Consolas,monospace;font-size:14px;background:#f4f4f4;border-radius:6px";
const TABLE = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse"';

function inline(children, markDefs, base) {
	const defs = new Map((markDefs ?? []).map((d) => [d._key, d]));
	let html = "";
	let text = "";
	for (const span of children ?? []) {
		let out = escapeHtml(span.text).replace(/\n/g, "<br>");
		let plain = span.text ?? "";
		for (const mark of span.marks ?? []) {
			const href = absoluteUrl(defs.get(mark)?.href, base);
			if (mark === "code") out = `<code style="${CODE};padding:1px 4px">${out}</code>`;
			else if (MARKS[mark]) out = `<${MARKS[mark]}>${out}</${MARKS[mark]}>`;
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

const link = (url, label) => ({
	html: `<p><a href="${escapeHtml(url)}">${escapeHtml(label)}</a></p>`,
	text: `${label}: ${url}`,
});

const caption = (value) =>
	value ? `<div style="font-size:13px;color:#666;margin-top:4px">${escapeHtml(value)}</div>` : "";

const MEDIA = "/_emdash/api/media/file/";

/** `fill` stretches to `maxWidth`, as for a wide or full image. */
function imageTag(image, base, maxWidth, fill = false) {
	const url = image.asset?.url || (image.asset?._ref ? MEDIA + image.asset._ref : "");
	let src = absoluteUrl(url, base);
	if (!src) return "";
	const { displayWidth, displayHeight } = image;
	const width = Math.round(fill ? maxWidth : Math.min(Number(displayWidth || image.width) || 0, maxWidth));
	let height = 0;
	// Mail apps cannot crop, so a chosen size is cropped by the site. GIFs are
	// left alone to keep their animation.
	if (displayWidth > 0 && displayHeight > 0 && url.startsWith(MEDIA) && !/\.gif$/i.test(url)) {
		height = Math.round((width * displayHeight) / displayWidth);
		const format = /\.(png|webp|svg)$/i.test(url) ? "png" : "jpeg";
		// Twice the size shown, for sharp screens.
		src = `${base}/_image?href=${encodeURIComponent(url)}&w=${width * 2}&h=${height * 2}&fit=cover&f=${format}`;
	}
	// Outlook ignores max-width, so a known size is also set as an attribute.
	const size = `${width ? ` width="${width}"` : ""}${height ? ` height="${height}"` : ""}`;
	return `<img src="${escapeHtml(src)}" alt="${escapeHtml(image.alt)}"${size} style="max-width:100%;height:auto">`;
}

function image(block, base) {
	const fill = block.alignment === "wide" || block.alignment === "full";
	let tag = imageTag(block, base, 600, fill);
	if (!tag) return null;
	const href = absoluteUrl(typeof block.link === "string" ? block.link : block.link?.href, base);
	if (href) tag = `<a href="${escapeHtml(href)}">${tag}</a>`;
	const side = block.alignment === "center" || block.alignment === "right" ? block.alignment : "";
	return {
		html: `<div style="margin:16px 0${side ? `;text-align:${side}` : ""}">${tag}${caption(block.caption)}</div>`,
		text: [block.caption || block.alt, href].filter(Boolean).join(": "),
	};
}

/** Cells side by side in rows of `columns`. */
function grid(cells, columns) {
	const width = Math.floor(100 / columns);
	const rows = [];
	for (let i = 0; i < cells.length; i += columns) {
		const row = Array.from({ length: columns }, (_, j) => `<td width="${width}%" valign="top" style="padding:4px">${cells[i + j] ?? ""}</td>`);
		rows.push(`<tr>${row.join("")}</tr>`);
	}
	return `<table ${TABLE}>${rows.join("")}</table>`;
}

function table(block, base) {
	const text = [];
	const rows = (block.rows ?? []).map((row) => {
		const plain = [];
		const cells = (row.cells ?? []).map((cell) => {
			const s = inline(cell.content, [...(block.markDefs ?? []), ...(cell.markDefs ?? [])], base);
			plain.push(s.text);
			const tag = cell.isHeader ? "th" : "td";
			const span = ["colspan", "rowspan"].map((k) => (cell[k] > 1 ? ` ${k}="${Number(cell[k])}"` : "")).join("");
			const side = ALIGN.has(cell.textAlign) ? cell.textAlign : "left";
			return `<${tag}${span} style="border:1px solid #ddd;padding:8px;vertical-align:top;text-align:${side}${cell.isHeader ? ";background:#f4f4f4" : ""}">${s.html}</${tag}>`;
		});
		text.push(plain.join(" | "));
		return `<tr>${cells.join("")}</tr>`;
	});
	return { html: `<table width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:16px 0">${rows.join("")}</table>`, text: text.join("\n") };
}

const button = (block, base) => {
	const href = absoluteUrl(block.url, base);
	const label = escapeHtml(block.text);
	if (!href) return { html: label, text: block.text ?? "" };
	const look = block.style === "outline" ? "border:1px solid #111;color:#111" : "border:1px solid #111;background:#111;color:#fff";
	return {
		html: `<a href="${escapeHtml(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 20px;border-radius:8px;text-decoration:none;${look}">${label}</a>`,
		text: `${block.text}: ${href}`,
	};
};

/** One block that is not text: `{ html, text }`, or null to leave it out. */
function other(block, base) {
	switch (block._type) {
		case "image":
			return image(block, base);
		case "break":
			return { html: "<hr>", text: "---" };
		case "code":
			return {
				html: `<pre style="${CODE};padding:12px;white-space:pre-wrap;word-break:break-word">${escapeHtml(block.code)}</pre>`,
				text: block.code ?? "",
			};
		case "table":
			return table(block, base);
		case "gallery": {
			const cells = (block.images ?? []).map((i) => {
				const columns = Math.min(Math.max(Number(block.columns) || 3, 1), 4);
				const tag = imageTag(i, base, Math.floor(600 / columns) - 8);
				return tag && `${tag}${caption(i.caption)}`;
			}).filter(Boolean);
			if (!cells.length) return null;
			return {
				html: grid(cells, Math.min(Math.max(Number(block.columns) || 3, 1), 4)),
				text: (block.images ?? []).map((i) => i.caption || i.alt).filter(Boolean).join("\n"),
			};
		}
		case "columns": {
			const parts = (block.columns ?? []).map((c) => renderBlocks(c.content, base));
			if (!parts.length) return null;
			return { html: grid(parts.map((p) => p.html), parts.length), text: parts.map((p) => p.text).join("\n\n") };
		}
		case "cover":
			return renderBlocks(block.content, base);
		case "pullquote":
			return {
				html: `<blockquote style="margin:24px 0;text-align:center;font-size:20px">${escapeHtml(block.text)}${caption(block.citation)}</blockquote>`,
				text: [block.text, block.citation].filter(Boolean).join(" — "),
			};
		case "button":
			return button(block, base);
		case "buttons": {
			const parts = (block.buttons ?? []).map((b) => button(b, base));
			return { html: `<div style="margin:16px 0">${parts.map((p) => p.html).join("")}</div>`, text: parts.map((p) => p.text).join("\n") };
		}
		// As written. Mail apps drop scripts themselves.
		case "htmlBlock": {
			const html = String(block.html ?? "");
			return { html, text: html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() };
		}
		default: {
			// Email cannot play video or show frames and embeds, so link to them.
			const url = absoluteUrl(block.asset?.url ?? block.src ?? block.url ?? block.id, base);
			if (!url) return null;
			const label = block.caption || block.title || block.filename || { video: "Watch the video", file: "Download the file" }[block._type] || "View online";
			return link(url, label);
		}
	}
}

export function renderBlocks(blocks, base) {
	const html = [];
	const text = [];
	// Open lists, outermost first. Each keeps its last <li> open for a nested list.
	const lists = [];
	const closeLists = (depth = 0) => {
		while (lists.length > depth) html.push(`</li></${lists.pop()}>`);
	};
	for (const block of Array.isArray(blocks) ? blocks : []) {
		if (block._type !== "block") {
			closeLists();
			const part = other(block, base);
			if (part?.html) html.push(part.html);
			if (part?.text) text.push(part.text);
			continue;
		}
		const s = inline(block.children, block.markDefs, base);
		if (block.listItem) {
			const tag = block.listItem === "number" ? "ol" : "ul";
			const level = Math.max(Number(block.level) || 1, 1);
			closeLists(level);
			if (lists.length === level && lists[level - 1] !== tag) closeLists(level - 1);
			if (lists.length === level) html.push("</li>");
			while (lists.length < level) {
				const start = tag === "ol" && block.listStart > 1 ? ` start="${Number(block.listStart)}"` : "";
				lists.push(tag);
				html.push(`<${tag}${start}>`);
				if (lists.length < level) html.push("<li>");
			}
			html.push(`<li${align(block.textAlign)}>${s.html}`);
			text.push(`${"  ".repeat(level - 1)}- ${s.text}`);
			continue;
		}
		closeLists();
		if (block.style === "blockquote") {
			html.push(`<blockquote style="margin:16px 0;padding-left:16px;border-left:3px solid #ddd;color:#555${ALIGN.has(block.textAlign) ? `;text-align:${block.textAlign}` : ""}">${s.html}</blockquote>`);
		} else {
			const tag = /^h[1-6]$/.test(block.style) ? block.style : "p";
			html.push(`<${tag}${align(block.textAlign)}>${s.html || "&nbsp;"}</${tag}>`);
		}
		text.push(s.text);
	}
	closeLists();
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
