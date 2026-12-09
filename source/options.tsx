import 'webext-base-css/webext-base.css';
import './options.css';

// eslint-disable-next-line import-x/no-unassigned-import -- Side effects
import './options/options.svelte';

// eslint-disable-next-line import-x/no-unassigned-import -- Side effects
import 'webext-bugs/target-blank';

import elementReady from 'element-ready';
import {$, $$} from 'select-dom';
import {assertDefined} from 'ts-extras';

import {perDomainOptions} from './options-storage.js';

function informComponentOfExternalUpdate(field: HTMLInputElement): void {
	field.dispatchEvent(new InputEvent('input', {bubbles: true}));
}

assertDefined(
	await elementReady('.js-features', {
		stopOnDomReady: false,
		signal: AbortSignal.timeout(1000),
	}),
);

const syncedForm = await perDomainOptions.syncForm('form');

for (const tokenField of $$('input[name="personalToken[]"]')) {
	informComponentOfExternalUpdate(tokenField);
}

$('#js-failed', document)?.remove();

syncedForm.onChange(domain => {
	const options = $('rgh-options', document) as (HTMLElement & {domain: string}) | undefined;
	if (options) {
		options.domain = domain;
	}

	for (const input of $$('input[name="personalToken[]"]')) {
		informComponentOfExternalUpdate(input);
	}
});
