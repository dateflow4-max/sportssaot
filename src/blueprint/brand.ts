// The store's brand: its name, the address buyers write to, and the colors
// code needs as plain values. Edit freely; everything else reads them from
// here (src/custom/store.config.ts, src/custom/home/theme.ts,
// src/custom/catalog.config.ts, src/custom/store.ts).
//
// The colors every page draws with are CSS variables in
// src/blueprint/theme.css. The ones below are the few that can't be CSS
// variables: the checkout hands the accent to Whop's payment fields, the
// checkout header's logo is an image, and the checkout and order pages'
// themes work out text colors from them. Keep `accent` the same as
// --color-accent in theme.css.
//
// Prices and plans are not here: they come from each product's plans on
// Whop, and the pages read them at runtime.
//
// This file is public: it ships in the site's source archive.

export const BRAND = {
	// The store's name: the header, footer, hang tag, checkout and order
	// pages, and the browser tab. Empty: the Whop business's name, so a copy
	// shows its own business's name everywhere.
	name: "",
	// Where buyers write with questions about an order. Replace it before
	// taking orders. An address at example.com is treated as unset and never
	// shown to buyers.
	supportEmail: "support@example.com",
	colors: {
		// Buttons, links and highlights on the checkout and order pages
		// (store.config.ts `accentColor`).
		accent: "#2236ff",
		// The checkout header's logo, drawn as an image (store.ts `wordmarkSrc`).
		wordmark: "#161514",
		// Text on a colored fill: white on dark, near-black on light (theme.ts `inkOn`).
		onDark: "#ffffff",
		onLight: "#111111",
	},
	// The checkout and order pages' looks, by name (store.config.ts `theme`
	// picks one; theme.ts adds the fonts and corners).
	themes: {
		maren: {
			accent: "#2236ff",
			page: "#ffffff",
			card: "#ffffff",
			soft: "#F3F1EE",
			ink: "#121212",
			muted: "#6B665F",
			line: "#E6E2DC",
			pill: "#161514",
			pillInk: "#ffffff",
			bar: "#161514",
			barInk: "#ffffff",
			star: "#161514",
			alert: "#b3261e",
		},
		neutral: {
			accent: "#111111",
			page: "#ffffff",
			card: "#ffffff",
			soft: "#f4f4f2",
			ink: "#111111",
			muted: "#5f5f5f",
			line: "#e2e2e0",
			pill: "#111111",
			pillInk: "#ffffff",
			bar: "#111111",
			barInk: "#ffffff",
			star: "#111111",
			alert: "#b3261e",
		},
		holiday: {
			accent: "#0b2341",
			page: "#ffffff",
			card: "#ffffff",
			soft: "#eef2f8",
			ink: "#0b2341",
			muted: "#4a5874",
			line: "#d5dce8",
			pill: "#e3b341",
			pillInk: "#0b2341",
			bar: "#0b2341",
			barInk: "#ffffff",
			// A deep gold: at least 3:1 on white and on the soft panels.
			star: "#a87a0c",
			alert: "#b3261e",
		},
	},
	// Each color value's swatch on the Shop page (catalog.config.ts), and the
	// neutral swatch for a color with no entry.
	swatches: {
		Stone: "#CDBFAE",
		Onyx: "#1F1E1C",
		Sage: "#9AA58F",
		Cocoa: "#6B4A3A",
	} as Record<string, string>,
	swatchFallback: "#D9D4CC",
};
