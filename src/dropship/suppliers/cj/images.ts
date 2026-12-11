// CJ's photos live on these hosts; the store fetches no other. Pure.
const IMAGE_HOST = /(^|\.)(cjdropshipping\.com|aliyuncs\.com|alicdn\.com)$/i;

/** True for an https address on one of CJ's image hosts. */
export function cjImageUrl(value: string | null | undefined): value is string {
	if (!value || value.length > 1_000) return false;
	try {
		const url = new URL(value);
		return url.protocol === "https:" && IMAGE_HOST.test(url.hostname) && !url.username && !url.password;
	} catch {
		return false;
	}
}
