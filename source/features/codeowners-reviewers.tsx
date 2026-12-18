import './codeowners-reviewers.css';

import cx from 'clsx';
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

function getReviewerAvatars(reviewersSection: Element): Map<string, string> {
	const avatars = new Map<string, string>();
	for (const link of $$('a[href*="/teams/"]', reviewersSection)) {
		const image = $('img', link);
		const match = /\/orgs\/(?<organization>[^/]+)\/teams\/(?<team>[^/]+)/.exec(
			new URL(link.href, location.origin).pathname,
		);
		if (image && match) {
			avatars.set(`@${match.groups!.organization}/${match.groups!.team}`, image.src);
		}
	}

	return avatars;
}

function renderApprovalRoutes(routes: ApprovalRoute[], avatars: Map<string, string>): React.ReactNode {
	return routes.map((route, index) => (
		<React.Fragment>
			{index > 0 && <div className="rgh-codeowners-route__or">OR</div>}
			<div className="rgh-codeowners-route">
				{route.map((owner, ownerIndex) => (
					<span
						className={cx(
							'rgh-codeowners-route__term',
							route.length >= 3 && ownerIndex > 0 && 'rgh-codeowners-route__term--continuation',
						)}
					>
						{ownerIndex === 0 && routes.length > 1 && route.length > 1 && (
							<span className="rgh-codeowners-route__paren">(</span>
						)}
						{ownerIndex > 0 && <span className="rgh-codeowners-route__and">AND</span>}
						<span className="rgh-codeowners-owner rgh-codeowners-owner--route" title={owner}>
							{avatars.has(owner) && <img src={avatars.get(owner)} alt="" width="20" height="20" />}
							{ownerLabel(owner)}
						</span>
						{ownerIndex === route.length - 1 && routes.length > 1 && route.length > 1 && (
							<span className="rgh-codeowners-route__paren">)</span>
						)}
					</span>
				))}
			</div>
		</React.Fragment>
	));
}

function groupRulesByOwners(groups: CodeownersGroup[]): Array<{owners: string[]; rules: CodeownersGroup[]}> {
	const grouped = new Map<string, {owners: string[]; rules: CodeownersGroup[]}>();
	for (const group of groups) {
		const owners = [...group.owners].toSorted();
		const key = owners.join('\0');
		const existing = grouped.get(key);
		if (existing) {
			existing.rules.push(group);
		} else {
			grouped.set(key, {owners, rules: [group]});
		}
	}

	return [...grouped.values()];
}

function renderGroups(groups: CodeownersGroup[], reviewersSection: Element): HTMLElement {
	const routes = getMinimumApprovalRoutes(groups);
	const ownerGroups = groupRulesByOwners(groups);
	const avatars = getReviewerAvatars(reviewersSection);
	return (
		<section
			aria-label="Required Approvals"
			data-overview-sidebar-item="true"
			className="discussion-sidebar-item rgh-codeowners-reviewers"
		>
			<h4 className="discussion-sidebar-heading rgh-codeowners-reviewers__heading">Required Approvals</h4>
			<div className="rgh-codeowners-reviewers__content">
				<div className="rgh-codeowners-routes">{renderApprovalRoutes(routes, avatars)}</div>
				<div className="rgh-codeowners-reviewers__rules">
					{ownerGroups.map(({owners, rules}) => (
						<section className="rgh-codeowners-rule">
							<div className="rgh-codeowners-rule__summary">
								{owners.map((owner, index) => (
									<React.Fragment>
										{index > 0 && <span className="rgh-codeowners-rule__or">OR</span>}
										<span className="rgh-codeowners-owner" title={owner}>{ownerLabel(owner)}</span>
									</React.Fragment>
								))}
							</div>
							<div className="rgh-codeowners-rule__patterns">
								{rules.map(group => group.patterns.map(pattern => (
									<details className="rgh-codeowners-pattern">
										<summary>
											<code>{pattern}</code>
											<a
												className="rgh-codeowners-pattern__line"
												href={group.lineUrl}
												title={`CODEOWNERS line ${group.lineNumber}`}
											>
												:{group.lineNumber}
											</a>
											<span className="rgh-codeowners-pattern__count">
												({group.paths.length} {group.paths.length === 1 ? 'file' : 'files'})
											</span>
										</summary>
										<ul className="rgh-codeowners-rule__paths">
											{group.paths.map(path => <li>{path}</li>)}
										</ul>
									</details>
								)))}
							</div>
						</section>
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

	reviewersSection.after(renderGroups(groups, reviewersSection));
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
