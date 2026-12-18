import {readdirSync} from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const distribution = 'distribution/assets';

// Keep this aligned with the focused runtime: CODEOWNERS details and the SPA deduplicator.
const expectedFeatureFiles = 2;
const expectedCssFiles = 2;

const files = readdirSync(distribution, {recursive: true, withFileTypes: true})
	.filter(entry => entry.isFile())
	.map(entry => path.relative(distribution, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'));

const cssFiles = files.filter(file => file.endsWith('.css'));
const featureFiles = files.filter(file => file.startsWith('features/'));

const errors: string[] = [];

if (cssFiles.length !== expectedCssFiles) {
	errors.push(`Expected ${expectedCssFiles} CSS files, found ${cssFiles.length}: ${cssFiles.join(', ')}`);
}

if (featureFiles.length !== expectedFeatureFiles) {
	errors.push(
		`Expected ${expectedFeatureFiles} files in features/, found ${featureFiles.length}`,
	);
}

if (errors.length > 0) {
	console.error(errors.join('\n'));
	process.exitCode = 1;
}
