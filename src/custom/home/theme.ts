import { BRAND } from "../../blueprint/brand";

// The store's looks. `theme` in store.config.ts picks one by name; the
// home, policy and info pages draw every color, font and corner from it
// (styles.ts). Each look's colors are in src/blueprint/brand.ts (`themes`);
// add a preset there and here, then name it in store.config.ts.

export type ThemeName = "neutral" | "holiday" | "maren";

export type Theme = {
	/** The buy button, the selected bundle's border, links that stand out. */
	accent: string;
	/** Page background. */
	page: string;
	/** A selected card's fill, and inputs. */
	card: string;
	/** Unselected cards and quiet panels. */
	soft: string;
	ink: string;
	muted: string;
	line: string;
	/** The percent-off pill on a bundle. */
	pill: string;
	pillInk: string;
	/** The announcement bar. */
	bar: string;
	barInk: string;
	/** Stars on reviews. */
	star: string;
	alert: string;
	/** Headings, the buy button and bundle names. */
	display: string;
	displayWeight: number;
	body: string;
	/** Card corners, in px. */
	radius: number;
	/** Soft wave dividers between the page's sections. */
	waves: boolean;
	/** A stylesheet that loads the display font, or null for system fonts. */
	fontSheet: string | null;
};

const SYSTEM =
	'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

// shop: "maren" is the storefront's own look (src/shop/styles.ts), for the
// checkout and order pages, where Whop's payment elements are designed
// light.
export const THEMES: Record<ThemeName, Theme> = {
	maren: {
		...BRAND.themes.maren,
		display: `Archivo, "Helvetica Neue", ${SYSTEM}`,
		displayWeight: 700,
		body: `Archivo, "Helvetica Neue", ${SYSTEM}`,
		radius: 0,
		waves: false,
		fontSheet: "https://fonts.googleapis.com/css2?family=Archivo:ital,wdth,wght@0,62..125,100..900;1,62..125,100..900&family=Climate+Crisis&display=swap",
	},
	neutral: {
		...BRAND.themes.neutral,
		display: SYSTEM,
		displayWeight: 700,
		body: SYSTEM,
		radius: 12,
		waves: false,
		fontSheet: null,
	},
	holiday: {
		...BRAND.themes.holiday,
		display: `"Nunito", ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", ${SYSTEM}`,
		displayWeight: 900,
		body: SYSTEM,
		radius: 16,
		waves: true,
		fontSheet:
			"https://fonts.googleapis.com/css2?family=Nunito:wght@700;800;900&display=swap",
	},
};

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHexColor(value: string): boolean {
	return HEX.test(value.trim());
}

function channels(hex: string): [number, number, number] {
	const raw = hex.trim().slice(1);
	const full =
		raw.length === 3
			? raw
					.split("")
					.map((digit) => digit + digit)
					.join("")
			: raw;
	return [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16)) as [
		number,
		number,
		number,
	];
}

/** White or near-black, whichever reads better on `hex`. */
export function inkOn(hex: string): string {
	if (!isHexColor(hex)) return BRAND.colors.onDark;
	const [r, g, b] = channels(hex).map((value) => {
		const c = value / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
	return luminance > 0.4 ? BRAND.colors.onLight : BRAND.colors.onDark;
}

/**
 * The theme `name` names (neutral for an unknown one), with `accent` in
 * place of its own when that is a hex color.
 */
export function themeFor(name: string, accent = ""): Theme {
	const base = THEMES[name as ThemeName] ?? THEMES.neutral;
	return isHexColor(accent) ? { ...base, accent: accent.trim() } : base;
}
