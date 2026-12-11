// Frame sequences for animated pieces (product metadata `frames: "1"`).
//
// Whop galleries hold at most 8 images, so a turning sequence cannot live
// in a product's gallery. Instead the processed frames ship with the site
// in public/frames/<source_slug>/frame_001.webp ... and the product's
// gallery carries the representative photos: first frame (front), last
// frame (side), and a middle frame. Keyed by source_slug (the same key
// catalog.config.ts uses for a product's photos), never by a Whop id, so
// a copied store keeps working: its products keep their slugs.
//
// To animate a new piece: process its frames to transparent WebPs with a
// consistent crop, copy them to public/frames/<slug>/, add its count here,
// and set `frames: "1"` in its Whop metadata.
export const FRAME_COUNTS: Record<string, number> = {
	"racing-stripe-football-jersey": 92,
};

/** The piece's frame URLs in turning order, or [] when it has no sequence. */
export function frameSequence(slug: string | null | undefined): string[] {
	if (!slug) return [];
	const count = FRAME_COUNTS[slug] ?? 0;
	if (count < 3) return [];
	return Array.from(
		{ length: count },
		(_, i) => `/frames/${slug}/frame_${String(i + 1).padStart(3, "0")}.webp`,
	);
}
