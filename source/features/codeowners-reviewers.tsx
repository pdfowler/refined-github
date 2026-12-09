import './codeowners-reviewers.css';

import React from 'dom-chef';
import * as pageDetect from 'github-url-detection';
import {$, $$, $optional, elementExists} from 'select-dom';

import features from '../feature-manager.js';
import {buildRepoUrl, getConversationNumber} from '../github-helpers/index.js';
import fetchDom from '../helpers/fetch-dom.js';
import observe from '../helpers/selector-observer.js';

type CodeownersGroup = {
	lineUrl: string;
	lineNumber: number;
	owners: string[];
	patterns: string[];
	paths: string[];
};

const fileHeaderSelector = '.js-file-header[data-path]';
const sidebarSelector = ['#partial-discussion-sidebar', '[data-testid="sticky-sidebar"]'] as const;
const reviewersSectionSelector = [
	'.discussion-sidebar-item:has([aria-label="Select reviewers"])',
	'[data-overview-sidebar-item="true"][aria-label="Reviewers"]',
].join(', ');
const pendingSidebars = new WeakSet<Element>();

async function getOwnersForHeader(header: HTMLElement): Promise<CodeownersGroup | undefined> {
	const {path} = header.dataset;
	if (!path) {
		return;
	}

	const codeownersLink = $('a[href*="CODEOWNERS#L"]', header);
	const codeownersUrl = new URL(codeownersLink.href, location.origin);
	const lineNumberMatch = /#L(?<line>\d+)$/.exec(codeownersUrl.hash);
	if (!lineNumberMatch) {
		return;
	}

	const lineNumber = Number(lineNumberMatch.groups!.line);

	codeownersUrl.hash = '';
	const codeownersPage = await fetchDom(codeownersUrl.href);
	const codeownersLine = $(`#LC${lineNumber}`, codeownersPage);
	if (!codeownersLine) {
		return;
	}

	const rule = codeownersLine.textContent.trim().replace(/\s+#.*$/, '');
	const [pattern, ...owners] = rule.split(/\s+/);
	if (owners.length === 0) {
		return;
	}

	return {
		lineUrl: codeownersUrl.href + `#L${lineNumber}`,
		lineNumber,
		owners,
		patterns: [pattern],
		paths: [path],
	};
}

async function getCodeownersPattern(lineUrl: string, lineNumber: number): Promise<string | undefined> {
	const codeownersUrl = new URL(lineUrl);
	codeownersUrl.hash = '';
	const codeownersPage = await fetchDom(codeownersUrl.href);
	const codeownersLine = $(`#LC${lineNumber}`, codeownersPage);
	if (!codeownersLine) {
		return;
	}

	return codeownersLine.textContent.trim().replace(/\s+#.*$/, '').split(/\s+/, 1)[0];
}

async function getCodeownersGroupsFromPageData(conversationNumber: number): Promise<CodeownersGroup[] | undefined> {
	type CodeownersResponse = {
		isEnabled: boolean;
		ownershipByPath: Record<string, {
			owners: string[];
			ruleLineNumber: number;
			ruleUrl: string;
		}>;
	};

	const response = await fetch(buildRepoUrl('pull', conversationNumber, 'page_data', 'codeowners'), {
		headers: {
			accept: 'application/json, text/javascript, */*; q=0.01',
			'X-Requested-With': 'XMLHttpRequest',
		},
	});
	if (!response.ok) {
		return;
	}

	const data = await response.json() as CodeownersResponse;
	if (!data.isEnabled) {
		return;
	}

	const groups = new Map<string, CodeownersGroup>();
	for (const [path, match] of Object.entries(data.ownershipByPath)) {
		const lineUrl = new URL(match.ruleUrl, location.origin).href;
		const existing = groups.get(lineUrl);
		if (existing) {
			existing.paths.push(path);
		} else {
			groups.set(lineUrl, {
				lineUrl,
				lineNumber: match.ruleLineNumber,
				owners: match.owners,
				patterns: [],
				paths: [path],
			});
		}
	}

	const result = [...groups.values()];
	await Promise.all(result.map(async group => {
		const pattern = await getCodeownersPattern(group.lineUrl, group.lineNumber);
		if (pattern) {
			group.patterns = [pattern];
		}
	}));

	return result
		.map(group => ({
			...group,
			paths: [...new Set(group.paths)].toSorted(),
		}))
		.toSorted((a, b) => a.lineNumber - b.lineNumber);
}

async function getCodeownersGroups(): Promise<CodeownersGroup[]> {
	const conversationNumber = getConversationNumber();
	if (!conversationNumber) {
		return [];
	}

	const pageDataGroups = await getCodeownersGroupsFromPageData(conversationNumber);
	if (pageDataGroups) {
		return pageDataGroups;
	}

	const filesPage = await fetchDom(buildRepoUrl('pull', conversationNumber, 'files'));
	const fileHeaders = $$(fileHeaderSelector, filesPage);
	const fileGroups = await Promise.all(fileHeaders.map(async header => {
		if ($$('a[href*="CODEOWNERS#L"]', header).length === 0) {
			return;
		}

		return getOwnersForHeader(header);
	}));

	const groups = new Map<string, CodeownersGroup>();
	for (const group of fileGroups) {
		if (!group) {
			continue;
		}

		const key = group.lineUrl;
		const existing = groups.get(key);
		if (existing) {
			existing.paths.push(...group.paths);
			existing.patterns.push(...group.patterns);
		} else {
			groups.set(key, group);
		}
	}

	return [...groups.values()]
		.map(group => ({
			...group,
			patterns: [...new Set(group.patterns)],
			paths: [...new Set(group.paths)].toSorted(),
		}))
		.toSorted((a, b) => a.lineNumber - b.lineNumber);
}

type ApprovalRoute = string[];

function getMinimumApprovalRoutes(groups: CodeownersGroup[]): ApprovalRoute[] {
	const ownerOrder = new Map<string, number>();
	for (const owner of groups.flatMap(group => group.owners)) {
		if (!ownerOrder.has(owner)) {
			ownerOrder.set(owner, ownerOrder.size);
		}
	}

	let routes: ApprovalRoute[] = [[]];
	for (const group of groups) {
		const candidates = routes.flatMap(route => group.owners.map(owner =>
			[...new Set([...route, owner])]
				.toSorted((a, b) => ownerOrder.get(a)! - ownerOrder.get(b)!)
		));
		const uniqueRoutes = [...new Map(candidates.map(route => [route.join('\0'), route])).values()];
		routes = uniqueRoutes.filter(route =>
			uniqueRoutes.every(other => other.length >= route.length || other.some(owner => !route.includes(owner)))
		);
	}

	return routes.toSorted((a, b) =>
		a.length - b.length
		|| a.map(owner => ownerOrder.get(owner)!).join(',').localeCompare(b.map(owner => ownerOrder.get(owner)!).join(','))
	);
}

function ownerLabel(owner: string): string {
	return owner.replace(/^@[^/]+\//, '').replace(/^@/, '');
}

function renderApprovalRoutes(routes: ApprovalRoute[]): React.ReactNode {
	return routes.map((route, index) => (
		<React.Fragment>
			{index > 0 && <div className="rgh-codeowners-route__or">OR</div>}
			<div className="rgh-codeowners-route">
				{routes.length > 1 && route.length > 1 && <span className="rgh-codeowners-route__paren">(</span>}
				{route.map((owner, ownerIndex) => (
					<React.Fragment>
						{ownerIndex > 0 && <span className="rgh-codeowners-route__and">AND</span>}
						<span className="rgh-codeowners-owner" title={owner}>{ownerLabel(owner)}</span>
					</React.Fragment>
				))}
				{routes.length > 1 && route.length > 1 && <span className="rgh-codeowners-route__paren">)</span>}
			</div>
		</React.Fragment>
	));
}

function renderGroups(groups: CodeownersGroup[]): HTMLElement {
	const routes = getMinimumApprovalRoutes(groups);
	return (
		<section
			aria-label="CODEOWNERS"
			data-overview-sidebar-item="true"
			className="discussion-sidebar-item rgh-codeowners-reviewers"
		>
			<h4 className="discussion-sidebar-heading rgh-codeowners-reviewers__heading">CODEOWNERS</h4>
			<div className="rgh-codeowners-reviewers__content">
				<div className="rgh-codeowners-reviewers__label">Minimum approvals</div>
				<div className="rgh-codeowners-routes">{renderApprovalRoutes(routes)}</div>
				<div className="rgh-codeowners-reviewers__rules">
					{groups.map(group => (
						<details className="rgh-codeowners-rule">
							<summary className="rgh-codeowners-rule__summary">
								{group.owners.map((owner, index) => (
									<React.Fragment>
										{index > 0 && <span className="rgh-codeowners-rule__or">OR</span>}
										<span className="rgh-codeowners-owner" title={owner}>{ownerLabel(owner)}</span>
									</React.Fragment>
								))}
							</summary>
							<div className="rgh-codeowners-rule__content">
								<a href={group.lineUrl}>CODEOWNERS line {group.lineNumber}</a>
								<div className="rgh-codeowners-rule__caption">Matched CODEOWNERS pattern</div>
								<ul className="rgh-codeowners-rule__patterns">
									{group.patterns.map(pattern => <li>{pattern}</li>)}
								</ul>
								<details className="rgh-codeowners-rule__files">
									<summary>Changed files ({group.paths.length})</summary>
									<ul className="rgh-codeowners-rule__paths">
										{group.paths.map(path => <li>{path}</li>)}
									</ul>
								</details>
							</div>
						</details>
					))}
				</div>
				<p className="rgh-codeowners-reviewers__note">
					CODEOWNERS only; GitHub’s merge box is authoritative.
				</p>
			</div>
		</section>
	);
}

async function addCodeownersDisclosure(sidebar: Element): Promise<void> {
	if (elementExists('.rgh-codeowners-reviewers', sidebar) || pendingSidebars.has(sidebar)) {
		return;
	}

	const reviewersSection = $optional(reviewersSectionSelector, sidebar);
	if (!reviewersSection) {
		return;
	}

	pendingSidebars.add(sidebar);
	const pagePath = location.pathname;
	const groups = await getCodeownersGroups();
	if (groups.length === 0 || location.pathname !== pagePath || !reviewersSection.isConnected) {
		return;
	}

	reviewersSection.after(renderGroups(groups));
}

function init(signal: AbortSignal): void {
	observe(sidebarSelector, sidebar => {
		void addCodeownersDisclosure(sidebar);
	}, {signal});
}

void features.add(import.meta.url, {
	include: [
		pageDetect.isPRConversation,
	],
	awaitDomReady: true,
	init,
});

/*

Test URLs:

https://togithub.com/grafana/loki/pull/26979

*/
