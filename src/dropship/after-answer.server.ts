// Work a webhook starts but doesn't wait for: it runs after the answer is
// sent, through the platform's `waitUntil` (Cloudflare's, which whop.site
// hosting runs the store on). whop.site keeps such work alive for about 30 to
// 90 seconds after the answer, and nothing retries it, so only follow-up
// work that something else would catch goes here: routing an order CJ
// already has to a warehouse with the stock, adding it to the owner's CJ
// cart and, with Auto-pay, paying it (an order left unrouted, out of the
// cart or unpaid shows in the hub's Needs attention, and Retry finishes it),
// finishing a CJ order a retried delivery found, and log lines.
//
// Never the order itself: the order webhook makes its one CJ create inside
// the answer, so a failure can still ask Whop to deliver again.

type WaitUntil = (work: Promise<unknown>) => void;

/** Starts `work` now; it may finish after the answer is sent. */
export type AfterAnswer = (label: string, work: () => Promise<void>) => void;

let platform: Promise<WaitUntil | null> | null = null;

// Imported by name at run time, so the build bundles nothing for it and the
// page's build never sees it. Off Cloudflare's runtime it isn't there, and
// the work just runs without it.
function platformWaitUntil(): Promise<WaitUntil | null> {
	platform ??= (async () => {
		try {
			const name = "cloudflare:workers";
			const workers: unknown = await import(/* @vite-ignore */ name);
			const waitUntil =
				typeof workers === "object" && workers !== null && "waitUntil" in workers
					? workers.waitUntil
					: null;
			return typeof waitUntil === "function"
				? (work: Promise<unknown>) => waitUntil(work)
				: null;
		} catch {
			return null;
		}
	})();
	return platform;
}

/**
 * The request's runner for after-answer work. Await it at the start of the
 * request, before anything else, so `waitUntil` is called while the request
 * is still open. Each task's failure is logged, never thrown.
 */
export async function afterAnswerRunner(): Promise<AfterAnswer> {
	const waitUntil = await platformWaitUntil();
	return (label, work) => {
		const task = work().catch((failure: unknown) => {
			console.error(
				`[dropship] ${label} didn't finish:`,
				failure instanceof Error ? failure.message : String(failure),
			);
		});
		if (waitUntil) {
			try {
				waitUntil(task);
			} catch {
				// The request already ended: the task runs as long as the
				// isolate lets it.
			}
		}
	};
}
