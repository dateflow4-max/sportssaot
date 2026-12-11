import type { StorePolicy } from "../custom/policies/policy-text";

// A tiny PDF writer for the store's policies (Whop takes a policy only as a
// PDF): plain text in Helvetica, a title, headings and paragraphs wrapped to
// the page, on as many US Letter pages as it needs, each numbered. No
// dependency: PDF 1.4 with the standard 14 fonts, which every reader has, so
// nothing is embedded. Only printable ASCII is written; common typography
// (curly quotes, dashes, the ellipsis) is turned into it first. Pure.

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 72;
const TEXT_WIDTH = PAGE_WIDTH - 2 * MARGIN;

type Face = "regular" | "bold";
type Style = { face: Face; size: number; before: number; leading: number };

const TITLE: Style = { face: "bold", size: 18, before: 0, leading: 24 };
const HEADING: Style = { face: "bold", size: 12.5, before: 14, leading: 17 };
const BODY: Style = { face: "regular", size: 10.5, before: 6, leading: 14.5 };
const FOOTER_SIZE = 8.5;

// Helvetica's and Helvetica-Bold's advance widths (Adobe's AFM files), per
// 1000 units of the font size, for the characters 32 to 126.
const WIDTHS: Record<Face, number[]> = {
	regular: [
		278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
		556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
		500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
		556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
		278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
	],
	bold: [
		278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
		556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278,
		556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584,
		556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556,
		333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
	],
};

/** The text as printable ASCII: typography turned into its plain form, anything else left out. */
export function pdfSafeText(text: string): string {
	return text
		.normalize("NFKD")
		.replace(/[\u2018\u2019\u201a\u2032]/g, "'")
		.replace(/[\u201c\u201d\u201e\u2033]/g, '"')
		.replace(/\s*[\u2014\u2015]\s*/g, ", ")
		.replace(/[\u2010-\u2013\u2212]/g, "-")
		.replace(/\u2026/g, "...")
		.replace(/[\u2022\u00b7]/g, "-")
		.replace(/[\u00a0\t]/g, " ")
		.replace(/[^\x20-\x7e]/g, "");
}

function textWidth(text: string, style: Style): number {
	let units = 0;
	for (const char of text) units += WIDTHS[style.face][char.charCodeAt(0) - 32] ?? 556;
	return (units * style.size) / 1000;
}

/** The paragraph's lines, each fitting `width` at `style` (a word longer than a line is split). */
export function wrapText(text: string, style: Style, width = TEXT_WIDTH): string[] {
	const lines: string[] = [];
	let line = "";
	for (const word of pdfSafeText(text).split(/\s+/).filter(Boolean)) {
		const tried = line ? `${line} ${word}` : word;
		if (textWidth(tried, style) <= width) {
			line = tried;
			continue;
		}
		if (line) lines.push(line);
		// A word wider than the line goes on in pieces.
		let rest = word;
		while (textWidth(rest, style) > width) {
			let cut = rest.length - 1;
			while (cut > 1 && textWidth(rest.slice(0, cut), style) > width) cut -= 1;
			lines.push(rest.slice(0, cut));
			rest = rest.slice(cut);
		}
		line = rest;
	}
	if (line) lines.push(line);
	return lines;
}

function escaped(text: string): string {
	return text.replace(/[\\()]/g, (char) => `\\${char}`);
}

type Placed = { text: string; style: Style; y: number };

/** The document's lines, placed on pages from the top margin down. */
function layout(policy: StorePolicy, heading: string | null): Placed[][] {
	const blocks: { text: string; style: Style }[] = [];
	blocks.push({ text: heading ? `${heading}: ${policy.title}` : policy.title, style: TITLE });
	for (const section of policy.sections) {
		if (section.heading) blocks.push({ text: section.heading, style: HEADING });
		for (const paragraph of section.paragraphs) blocks.push({ text: paragraph, style: BODY });
	}
	const pages: Placed[][] = [[]];
	let y = PAGE_HEIGHT - MARGIN;
	for (const block of blocks) {
		const lines = wrapText(block.text, block.style);
		const current = pages[pages.length - 1] as Placed[];
		y -= current.length > 0 ? block.style.before : 0;
		// A heading never ends a page alone.
		const keep = block.style === HEADING ? 2 : 1;
		if (y - block.style.leading * keep < MARGIN && current.length > 0) {
			pages.push([]);
			y = PAGE_HEIGHT - MARGIN;
		}
		for (const text of lines) {
			if (y - block.style.leading < MARGIN) {
				pages.push([]);
				y = PAGE_HEIGHT - MARGIN;
			}
			y -= block.style.leading;
			(pages[pages.length - 1] as Placed[]).push({ text, style: block.style, y });
		}
	}
	return pages;
}

function fontName(face: Face): string {
	return face === "bold" ? "F2" : "F1";
}

/**
 * The policy as a PDF file's bytes: its title (after `heading`, the
 * business's name, when given), then each section's heading and
 * paragraphs, with "Page n of m" at the foot of each page.
 */
export function policyPdf(policy: StorePolicy, options: { heading?: string | null } = {}): Uint8Array {
	const pages = layout(policy, options.heading ? pdfSafeText(options.heading).trim() || null : null);
	const objects: string[] = [];
	// 1 catalog, 2 pages, 3 and 4 the fonts, 5 the document's info, then a page and its contents each.
	const pageIds = pages.map((_, index) => 6 + index * 2);
	objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
	objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
	objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
	objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
	objects[5] = `<< /Title (${escaped(pdfSafeText(policy.title))}) >>`;
	pages.forEach((lines, index) => {
		const pageId = pageIds[index] as number;
		const footer = `Page ${index + 1} of ${pages.length}`;
		const footerStyle: Style = { face: "regular", size: FOOTER_SIZE, before: 0, leading: 0 };
		const drawn = [
			...lines.map(
				(line) =>
					`BT /${fontName(line.style.face)} ${line.style.size} Tf 1 0 0 1 ${MARGIN} ${line.y.toFixed(2)} Tm (${escaped(line.text)}) Tj ET`,
			),
			`BT /F1 ${FOOTER_SIZE} Tf 1 0 0 1 ${(PAGE_WIDTH - MARGIN - textWidth(footer, footerStyle)).toFixed(2)} ${(MARGIN / 2).toFixed(2)} Tm (${footer}) Tj ET`,
		].join("\n");
		objects[pageId] =
			`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
		objects[pageId + 1] = `<< /Length ${drawn.length} >>\nstream\n${drawn}\nendstream`;
	});
	// Every byte is ASCII, so a string's length is its byte count.
	let out = "%PDF-1.4\n";
	const offsets: number[] = [];
	for (let id = 1; id < objects.length; id += 1) {
		offsets[id] = out.length;
		out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
	}
	const xref = out.length;
	out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
	for (let id = 1; id < objects.length; id += 1) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
	out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return new TextEncoder().encode(out);
}
