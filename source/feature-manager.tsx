/* eslint-disable no-await-in-loop -- Event loops */
import domLoaded from 'dom-loaded';
import * as pageDetect from 'github-url-detection';
import oneEvent from 'one-event';
import {elementExists} from 'select-dom';
import {assertError} from 'ts-extras';
import type {Arrayable, Promisable} from 'type-fest';
import {isWebPage} from 'webext-detect';

import {expectToken} from './github-helpers/github-token.js';
import asyncForEach from './helpers/async-for-each.js';
import {catchErrors, disableErrorLogging, logError} from './helpers/errors.js';
import {getFeatureId, listenToAjaxedLoad, log, shortcutMap} from './helpers/feature-helpers.js';
import {isFeaturePrivate, type RunConditions, shouldFeatureRun} from './helpers/feature-utils.js';
import ArrayMap from './helpers/map-of-arrays.js';
import waitFor from './helpers/wait-for.js';
import optionsStorage, {isFeatureDisabled, type RghOptions} from './options-storage.js';

type FeatureInitResult = void | false;
type FeatureInit = (signal: AbortSignal) => Promisable<FeatureInitResult>;

type FeatureLoader = RunConditions & {
	/**
	This only adds the shortcut to the help screen, it doesn't enable it.
	@default {}
	*/
	shortcuts?: Record<string, string>;

	/**
	Whether to wait for DOM ready before running `init`. By default, it runs `init` as soon as `body` is found.
	@default false
	*/
	awaitDomReady?: true;

	/**
	Whether to require a personal token before running `init`.
	@default false
	*/
	requiresToken?: true;

	/**
	When pressing the back button, DOM changes and listeners are still there. Using a selector here would use the integrated deduplication logic, but it cannot be used with `delegate` and it shouldn't use `has-rgh` and `has-rgh-inner` anymore. #5871
	@deprecated
	@default false
	*/
	deduplicate?: string;

	init: Arrayable<FeatureInit>;
};

const currentFeatureControllers = new ArrayMap<FeatureId, AbortController>();
const extensionMarkerAttribute = 'enhanced-github';

function unloadAll(): void {
	for (const feature of currentFeatureControllers.values()) {
		for (const controller of feature) {
			controller.abort();
		}
	}

	currentFeatureControllers.clear();
}

// eslint-disable-next-line no-async-promise-executor -- Rule assumes we don't want to leave it pending
const globalReady = new Promise<RghOptions>(async resolve => {
	if (!isWebPage()) {
		throw new Error('This script should only be run on web pages');
	}

	listenToAjaxedLoad();

	const options = await optionsStorage.getAll();

	log.setup(options);

	await waitFor(() => document.body);

	if (pageDetect.is500() || pageDetect.isPasswordConfirmation()) {
		return;
	}

	if (elementExists(`[${extensionMarkerAttribute}]`)) {
		console.warn('Enhanced GitHub loaded twice on this page.');
		return;
	}

	document.documentElement.setAttribute(extensionMarkerAttribute, '');

	if (elementExists('body.logged-out')) {
		console.warn('Enhanced GitHub is intended for signed-in GitHub users. Errors are suppressed while signed out.');
		disableErrorLogging();
	} else {
		catchErrors();
	}

	// Detect unload via two events to catch both clicks and history navigation
	// https://github.com/refined-github/refined-github/issues/6437#issuecomment-1489921988
	document.addEventListener('turbo:before-fetch-request', unloadAll); // Clicks
	document.addEventListener('turbo:visit', unloadAll); // Back/forward button

	resolve(options);
});

function castArray<Item>(value: Arrayable<Item>): Item[] {
	return Array.isArray(value) ? value : [value];
}

async function add(url: string, ...loaders: FeatureLoader[]): Promise<void> {
	const id = getFeatureId(url);

	/* Feature filtering and running */
	const options = await globalReady;

	// Skip disabled features, unless the feature is private
	if (isFeatureDisabled(options, id) && !isFeaturePrivate(id)) {
		if (loaders.length === 0) {
			// CSS-only https://github.com/refined-github/refined-github/issues/7944
			// GitHub cleans up the CSS disabling attributes after navigation.
			// https://github.com/refined-github/refined-github/issues/8172
			do {
				document.documentElement.setAttribute('rgh-OFF-' + id, '');
				log.info('↩️', 'Skipping', id);
			} while (await oneEvent(document, ['turbo:render', 'soft-nav:react-done']));
		} else {
			log.info('↩️', 'Skipping', id);
		}

		return;
	}

	if (loaders.length === 0) {
		// CSS-only
		return;
	}

	void asyncForEach(loaders, async loader => {
		// Input defaults and validation
		const {
			shortcuts = {},
			asLongAs,
			include,
			exclude,
			init,
			awaitDomReady = false,
			requiresToken = false,
			deduplicate = false,
		} = loader;

		if (include?.length === 0) {
			throw new Error(`${id}: \`include\` cannot be an empty array, it means "run nowhere"`);
		}

		let isFirstLoop = true;
		let previousController: AbortController | undefined;
		do {
			// React navigations don't fire the Turbo events that call `unloadAll`, so stop the previous run here or its listeners and `observe` styles pile up
			// https://github.com/refined-github/refined-github/issues/10311
			previousController?.abort();
			previousController = undefined;

			if (awaitDomReady) {
				await domLoaded;
			}

			if (isFirstLoop) {
				isFirstLoop = false;
			} else if (deduplicate !== false && elementExists(deduplicate)) {
				continue;
			}

			if (!await shouldFeatureRun({asLongAs, include, exclude})) {
				continue;
			}

			if (requiresToken) {
				await expectToken();
			}

			const featureController = new AbortController();
			previousController = featureController;
			currentFeatureControllers.append(id, featureController);

			// Do not await, or else an error on a page will break the feature completely until a reload
			void asyncForEach(castArray(init), async singleInit => {
				const didRun = await singleInit(featureController.signal);
				// Features can return `false` when they decide not to run on the current page
				if (didRun === false || isFeaturePrivate(id)) {
					return;
				}

				log.info('✅', id);
				// Register feature shortcuts
				for (const [hotkey, description] of Object.entries(shortcuts)) {
					shortcutMap.set(hotkey, description);
				}
			}, error => {
				// Pass the id because Safari masks the feature name in the stack
				assertError(error);
				logError(error, id);
			});
		} while (await oneEvent(document, ['turbo:render', 'soft-nav:react-done']));
	});
}

async function addCssFeature(url: string): Promise<void> {
	void add(url);
}

function unload(featureUrl: string): void {
	const id = getFeatureId(featureUrl);
	for (const controller of currentFeatureControllers.get(id) ?? []) {
		controller.abort();
	}
}

const features = {
	add,
	unload,
	addCssFeature,
};

export default features;
