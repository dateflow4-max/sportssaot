import { useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { storeStyles } from "../home/styles";
import type { PolicyPage, PolicySlug } from "../home/types";
import {
	POLICY_LINKS,
	storeName,
	storeText,
	supportEmail,
} from "../store";
import { STORE_CONFIG } from "../store.config";
import { isStorePolicy, storePolicy } from "./policy-text";

const TITLES: Record<PolicySlug, string> = {
	"refund-policy": "Refund policy",
	"privacy-policy": "Privacy policy",
	"terms-of-service": "Terms of service",
	"shipping-policy": "Shipping policy",
	"contact-information": "Contact information",
};

export function policyTitle(slug: PolicySlug): string {
	return TITLES[slug];
}

export function StorePage(props: { children: ReactNode }) {
	return (
		<div className="sp">
			<style>{storeStyles(STORE_CONFIG.accentColor)}</style>
			<article className="sp-wrap sp-narrow sp-doc">{props.children}</article>
		</div>
	);
}

// "Email" and the support email as a link, or "Contact us" linking the
// contact page while none is set.
export function SupportLink() {
	const email = supportEmail();
	return email ? (
		<>
			Email <a href={`mailto:${email}`}>{email}</a>
		</>
	) : (
		<a href="/policies/contact-information">Contact us</a>
	);
}

function ContactDetails(props: { businessName: string | null }) {
	const email = supportEmail();
	return (
		<dl>
			<dt>Business</dt>
			<dd>{props.businessName ?? storeName()}</dd>
			{email ? (
				<>
					<dt>Email</dt>
					<dd>
						<a href={`mailto:${email}`}>{email}</a>
					</dd>
				</>
			) : null}
			<dt>Orders</dt>
			<dd>
				Include the order number from your Whop receipt. To follow a parcel,
				use <a href="/track">Track your order</a>.
			</dd>
		</dl>
	);
}

// The store's own pages a policy's words name, as links.
const LINKED: [phrase: string, href: string][] = [
	["Track your order", "/track"],
	["Contact information page", "/policies/contact-information"],
	["shipping policy", "/policies/shipping-policy"],
	["refund policy", "/policies/refund-policy"],
];

function linkedText(text: string): ReactNode[] {
	const email = supportEmail();
	const phrases = [...LINKED, ...(email ? ([[email, `mailto:${email}`]] as [string, string][]) : [])];
	const parts: ReactNode[] = [];
	let rest = text;
	for (let guard = 0; rest && guard < 20; guard += 1) {
		const next = phrases
			.map(([phrase, href]) => ({ phrase, href, at: rest.indexOf(phrase) }))
			.filter((entry) => entry.at >= 0)
			.sort((a, b) => a.at - b.at)[0];
		if (!next) break;
		parts.push(rest.slice(0, next.at));
		parts.push(
			<a key={`${guard}-${next.href}`} href={next.href}>
				{next.phrase}
			</a>,
		);
		rest = rest.slice(next.at + next.phrase.length);
	}
	parts.push(rest);
	return parts;
}

// The store's own words for a policy the business hasn't published in
// Whop (policy-text.ts): the same text `bun run import` publishes as the
// business's document when it's missing.
function StorePolicyText(props: { page: PolicyPage }) {
	const { page } = props;
	if (!isStorePolicy(page.slug)) return null;
	const policy = storePolicy(page.slug, { businessName: page.businessName });
	return (
		<>
			{policy.sections.map((section, index) => (
				<section key={section.heading ?? index}>
					{section.heading ? <h2>{section.heading}</h2> : null}
					{section.paragraphs.map((paragraph) => (
						<p key={paragraph}>{linkedText(paragraph)}</p>
					))}
				</section>
			))}
		</>
	);
}

function PolicyBody(props: { page: PolicyPage }) {
	const { page } = props;
	const router = useRouter();
	const title = policyTitle(page.slug);
	if (page.slug === "contact-information") {
		return <ContactDetails businessName={page.businessName} />;
	}
	if (page.published) {
		const { url, filename, text } = page.published;
		const link = (
			<a href={url} target="_blank" rel="noopener noreferrer">
				{text ? "Download this policy" : `Open the ${title.toLowerCase()}`}
			</a>
		);
		return text ? (
			<>
				<div className="sp-doc-text">{text}</div>
				<p className="sp-note">{link}</p>
			</>
		) : (
			<p>
				{link}
				{filename ? <span className="sp-note"> ({filename})</span> : null}
			</p>
		);
	}
	if (page.unread) {
		return (
			<p role="alert" className="sp-alert">
				This policy didn't load.{" "}
				<button
					type="button"
					className="sp-link-button"
					onClick={() => void router.invalidate()}
				>
					Try again
				</button>
			</p>
		);
	}
	const own = STORE_CONFIG.policyText[page.slug].trim();
	if (own) return <div className="sp-doc-text">{storeText(own)}</div>;
	return <StorePolicyText page={page} />;
}

export function PolicyView(props: { page: PolicyPage }) {
	const { page } = props;
	return (
		<StorePage>
			<h1>{policyTitle(page.slug)}</h1>
			<PolicyBody page={page} />
			<nav className="sp-section" aria-label="Store policies">
				<ul className="sp-links">
					{POLICY_LINKS.filter(
						(link) => link.href !== `/policies/${page.slug}`,
					).map((link) => (
						<li key={link.href}>
							<a href={link.href}>{link.label}</a>
						</li>
					))}
				</ul>
			</nav>
		</StorePage>
	);
}

// The about page: who ships what, and how. No story the store can't stand
// behind.
export function AboutView() {
	return (
		<StorePage>
			<h1>About us</h1>
			<p>
				{storeName("This store")} is one rack of vintage. Every piece is
				found, washed, measured flat and graded by hand, and there is only
				one of each. A new rack goes up every Friday.
			</p>
			<h2>How your order works</h2>
			<ol>
				<li>
					You pay securely through Whop, which emails your receipt with your
					order number.
				</li>
				<li>
					We pack your order and ship it to you. {STORE_CONFIG.deliveryEstimate}
				</li>
				<li>
					Once it ships, its tracking number shows on{" "}
					<a href="/track">Track your order</a>.
				</li>
			</ol>
			<h2>Questions</h2>
			<p>
				<SupportLink /> with your order number, and see our{" "}
				<a href="/policies/shipping-policy">shipping</a> and{" "}
				<a href="/policies/refund-policy">refund</a> policies.
			</p>
		</StorePage>
	);
}
