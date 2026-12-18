// Run `npm run vitest` to update these files
import featuresMetasRaw from '../build/__snapshots__/features-meta.json' with {type: 'json'};
import importedFeaturesRaw from '../build/__snapshots__/imported-features.json' with {type: 'json'};

export const importedFeatures = importedFeaturesRaw as FeatureId[];
export const featuresMeta = featuresMetasRaw as FeatureMeta[];
