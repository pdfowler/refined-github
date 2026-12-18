import OptionsSyncPerDomain from 'webext-options-sync-per-domain';

import {importedFeatures} from './feature-data.js';

export type RghOptions = typeof defaults;

// eslint-disable-next-line prefer-object-spread -- Preserve inference for dynamic feature keys.
const defaults = Object.assign(
	{personalToken: [''], logging: false, logHttp: false},
	Object.fromEntries(importedFeatures.map(id => [`feature:${id}`, true])),
);

export function isFeatureDisabled(options: RghOptions, id: string): boolean {
	// An undefined value can occur when loading settings from an older version.
	const enabled = Reflect.get(options, `feature:${id}`) as boolean | undefined;
	return enabled === false;
}

const migrations = [OptionsSyncPerDomain.migrations.removeUnused];

export const perDomainOptions = new OptionsSyncPerDomain({defaults, migrations});
const optionsStorage = perDomainOptions.getOptionsForOrigin();
export default optionsStorage;
