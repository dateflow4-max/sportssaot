import { WhopError } from "@whop/sdk";
import { STORE_POLICIES, type StorePolicySlug, storePolicy } from "../custom/policies/policy-text";
import { storefrontAccountId, whopClient } from "../whop.server";
import { policyPdf } from "./policy-pdf";

// The store's four policies on the business's Whop account (refund,
// privacy, terms and shipping: what /api/setup-status's `policiesPublished`
// reads, and what Whop attaches to a dispute as evidence). `bun run
// import`'s Connect CJ calls this with the owner's own Whop login: for each
// policy the account has no document for, it makes a PDF from the same text
// the store's /policies/<slug> page shows (custom/policies/policy-text.ts,
// policy-pdf.ts), uploads it (POST /files, PUT the bytes) and sets it on the
// account (PATCH /accounts/{id}: return_policy, privacy_policy,
// terms_of_service, shipping_policy, each `{ id: <file id> }`).
//
// Never over a policy the business already has: the account is read again
// right before the write, and only the policies still missing are set. The
// store's own key can't edit its account (AGENTS.md, "Facts that bite"),
// so the live store never runs this. A refusal is reported, never retried.

/** The Whop account field each policy is published under. */
export const POLICY_FIELDS = {
	"refund-policy": "return_policy",
	"privacy-policy": "privacy_policy",
	"terms-of-service": "terms_of_service",
	"shipping-policy": "shipping_policy",
} as const satisfies Record<StorePolicySlug, string>;

type PolicyField = (typeof POLICY_FIELDS)[StorePolicySlug];

type AccountRead = { title?: string | null } & Partial<Record<PolicyField, { url?: string | null } | null>>;

/** The few Whop calls this needs: the SDK's, or a stand-in in offline checks. */
export type PolicyCalls = {
	readAccount: (id: string) => Promise<AccountRead>;
	createFile: (filename: string) => Promise<{ id: string; upload_url?: string | null; upload_headers?: Record<string, unknown> | null }>;
	fileReady: (id: string) => Promise<"ready" | "pending" | "failed">;
	setPolicies: (id: string, files: Partial<Record<PolicyField, { id: string }>>) => Promise<void>;
	/** PUT the bytes to the upload address; true when it took them. */
	put: (url: string, headers: Record<string, string>, bytes: Uint8Array) => Promise<boolean>;
	sleep: (ms: number) => Promise<void>;
};

/**
 * published: every missing policy was set (`published` names them).
 * already: the account had all four. refused: Whop said no to this login
 * (401 or 403). failed: anything else; `published` names any set before it.
 */
export type PoliciesOutcome = {
	state: "published" | "already" | "refused" | "failed";
	published: StorePolicySlug[];
	missing: StorePolicySlug[];
};

const WRITES = { timeoutInSeconds: 12, maxRetries: 1 };
const READS = { timeoutInSeconds: 6, maxRetries: 1 };
const FILE_ID = /^file_[A-Za-z0-9]{1,64}$/;

function realCalls(): PolicyCalls {
	return {
		readAccount: async (id) => (await whopClient(READS).accounts.retrieve({ id })) as unknown as AccountRead,
		createFile: async (filename) => {
			const file = await whopClient(WRITES).files.create({ filename, visibility: "public" });
			return {
				id: file.id,
				upload_url: file.upload_url ?? null,
				upload_headers: (file.upload_headers ?? null) as Record<string, unknown> | null,
			};
		},
		fileReady: async (id) => {
			const file = await whopClient(READS).files.retrieve({ id });
			return file.upload_status === "ready" ? "ready" : file.upload_status === "failed" ? "failed" : "pending";
		},
		setPolicies: async (id, files) => {
			await whopClient(WRITES).accounts.update({ id, ...files });
		},
		put: async (url, headers, bytes) => {
			const response = await fetch(url, {
				method: "PUT",
				headers,
				// The bytes as they are, as the photo uploads send them (create.server.ts).
				body: bytes.slice().buffer as ArrayBuffer,
				signal: AbortSignal.timeout(20_000),
			});
			return response.ok;
		},
		sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	};
}

function missingOf(account: AccountRead): StorePolicySlug[] {
	return STORE_POLICIES.filter((slug) => !account[POLICY_FIELDS[slug]]?.url);
}

function refused(failure: unknown): boolean {
	return failure instanceof WhopError && (failure.statusCode === 401 || failure.statusCode === 403);
}

/** One policy's PDF uploaded to Whop: its file id, or null. */
async function upload(calls: PolicyCalls, slug: StorePolicySlug, bytes: Uint8Array): Promise<string | null> {
	const file = await calls.createFile(`${slug}.pdf`);
	if (!FILE_ID.test(file.id) || typeof file.upload_url !== "string" || !file.upload_url.startsWith("https://")) {
		return null;
	}
	const headers: Record<string, string> = {};
	for (const [name, value] of Object.entries(file.upload_headers ?? {})) {
		if (typeof value === "string" || typeof value === "number") headers[name] = String(value);
	}
	if (!(await calls.put(file.upload_url, headers, bytes))) return null;
	for (let attempt = 0; attempt < 5; attempt += 1) {
		const state = await calls.fileReady(file.id);
		if (state === "ready") return file.id;
		if (state === "failed") return null;
		await calls.sleep(800);
	}
	// Still processing: Whop takes a file id it made, ready or not.
	return file.id;
}

/**
 * Publishes the store's policies the business's Whop account is missing,
 * as PDFs of the store's own policy text. `origin`: the live store's
 * address, so the documents name its pages in full.
 */
export async function publishMissingPolicies(
	origin: string | null,
	calls: PolicyCalls = realCalls(),
): Promise<PoliciesOutcome> {
	const accountId = storefrontAccountId();
	let missing: StorePolicySlug[] = [];
	const published: StorePolicySlug[] = [];
	try {
		const account = await calls.readAccount(accountId);
		missing = missingOf(account);
		if (missing.length === 0) return { state: "already", published, missing };
		const businessName = account.title?.trim() || null;
		const files: Partial<Record<StorePolicySlug, string>> = {};
		for (const slug of missing) {
			const policy = storePolicy(slug, { businessName, origin });
			const id = await upload(calls, slug, policyPdf(policy, { heading: businessName }));
			if (!id) return { state: "failed", published, missing };
			files[slug] = id;
		}
		// Read again right before the write: a policy added meanwhile stays as it is.
		const still = missingOf(await calls.readAccount(accountId));
		const update: Partial<Record<PolicyField, { id: string }>> = {};
		for (const slug of still) {
			const id = files[slug];
			if (id) update[POLICY_FIELDS[slug]] = { id };
		}
		if (Object.keys(update).length > 0) await calls.setPolicies(accountId, update);
		const after = missingOf(await calls.readAccount(accountId));
		published.push(...still.filter((slug) => !after.includes(slug)));
		return { state: after.length === 0 ? "published" : "failed", published, missing: after };
	} catch (failure) {
		console.error(
			`[dropship] Publishing the store's policies failed (${failure instanceof WhopError ? (failure.statusCode ?? "no answer") : "no answer"}).`,
		);
		return { state: refused(failure) ? "refused" : "failed", published, missing };
	}
}
