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
	paths: string[];
};

const fileHeaderSelector = '.js-file-header[data-path]';
const reviewersSectionSelector = '.discussion-sidebar-item:has([aria-label="Select reviewers"])';
const pendingSidebars = new WeakSet<Element>();

async function getOwnersForHeader(header: HTMLElement): Promise<CodeownersGroup | undefined> {
	const {path} = header.dataset;
	if (!path) {
		return;
	}

	const codeownersLink = $('a[href*="CODEOWNERS#L"]', header);
	const lineNumberMatch = /#L(?<line>\d+)$/.exec(codeownersLink.hash);
	if (!lineNumberMatch) {
		return;
	}

	const lineNumber = Number(lineNumberMatch.groups!.line);

	const codeownersUrl = new URL(codeownersLink.href);
	codeownersUrl.hash = '';
	const codeownersPage = await fetchDom(codeownersUrl.href);
	const codeownersLine = $$('[data-testid="code-cell"]', codeownersPage)
		.find(line => line.dataset.lineNumber === String(lineNumber));
	if (!codeownersLine) {
		return;
	}

	const rule = codeownersLine.textContent.trim().replace(/\s+#.*$/, '');
	const [, ...owners] = rule.split(/\s+/);
	if (owners.length === 0) {
		return;
	}

	return {
		lineUrl: codeownersUrl.href + `#L${lineNumber}`,
		lineNumber,
		owners,
		paths: [path],
	};
}

async function getCodeownersGroups(): Promise<CodeownersGroup[]> {
	const conversationNumber = getConversationNumber();
	if (!conversationNumber) {
		return [];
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
		} else {
			groups.set(key, group);
		}
	}

	return [...groups.values()]
		.map(group => ({
			...group,
			paths: [...new Set(group.paths)].toSorted(),
		}))
		.toSorted((a, b) => a.lineNumber - b.lineNumber);
}

function renderGroups(groups: CodeownersGroup[]): HTMLElement {
	return (
		<details className="discussion-sidebar-item rgh-codeowners-reviewers">
			<summary className="discussion-sidebar-heading">
				CODEOWNERS matches <span className="color-fg-muted">({groups.length})</span>
			</summary>
			<div className="rgh-codeowners-reviewers__content">
				<p className="color-fg-muted text-small">
					Each section lists a matched CODEOWNERS rule and the paths it covers. GitHub’s merge box remains authoritative.
				</p>
				{groups.map(group => (
					<section className="rgh-codeowners-rule">
						<a className="rgh-codeowners-rule__owners" href={group.lineUrl}>
							{group.owners.join(' OR ')}
						</a>
						<ul className="rgh-codeowners-rule__paths">
							{group.paths.map(path => <li>{path}</li>)}
						</ul>
					</section>
				))}
			</div>
		</details>
	);
}

async function addCodeownersDisclosure(sidebar: Element, signal: AbortSignal): Promise<void> {
	if (elementExists('.rgh-codeowners-reviewers', sidebar) || pendingSidebars.has(sidebar)) {
		return;
	}

	const reviewersSection = $optional(reviewersSectionSelector, sidebar);
	if (!reviewersSection) {
		return;
	}

	pendingSidebars.add(sidebar);
	const groups = await getCodeownersGroups();
	if (groups.length === 0 || signal.aborted || !reviewersSection.isConnected) {
		return;
	}

	reviewersSection.after(renderGroups(groups));
}

function init(signal: AbortSignal): void {
	observe('#partial-discussion-sidebar', sidebar => {
		void addCodeownersDisclosure(sidebar, signal);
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
