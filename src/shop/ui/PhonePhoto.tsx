// A piece's photo where a phone shows it small (the grid of every piece, the
// pieces under a piece's buy box): on a phone, a Whop-hosted photo comes 450
// px wide as AVIF through Whop's own image service, the way whop.com serves
// its images, about a third of the bytes. Wider screens, browsers without
// AVIF and photos hosted anywhere else get the photo as it is.

const WHOP_PHOTO_HOSTS = new Set(["assets-2-prod.whop.com", "assets.whop.com"]);
const PHONE_WIDTH = 450;

function phoneSized(url: string): string | null {
	try {
		const parsed = new URL(url);
		if (parsed.protocol !== "https:" || !WHOP_PHOTO_HOSTS.has(parsed.hostname)) return null;
		return `https://img-v2-prod.whop.com/unsafe/rs:fit:${PHONE_WIDTH}:0/plain/${encodeURIComponent(url)}@avif?w=${PHONE_WIDTH}&q=75`;
	} catch {
		return null;
	}
}

export function PhonePhoto(props: { src: string; loading: "eager" | "lazy" }) {
	const small = phoneSized(props.src);
	return (
		<picture>
			{small ? <source type="image/avif" media="(max-width: 760px)" srcSet={small} /> : null}
			<img src={props.src} alt="" loading={props.loading} draggable={false} />
		</picture>
	);
}
