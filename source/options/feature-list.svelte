<script lang="ts">
	import {featuresMeta, importedFeatures} from '../feature-data.js';
	import FeatureItem from './feature-item.svelte';

	const activeFeatures = featuresMeta.filter(feature =>
		importedFeatures.includes(feature.id)
	);
</script>

<div class="js-features">
	{#each activeFeatures as feature (feature.id)}
		<div class="feature-item" data-text={feature.id}>
			<FeatureItem id={feature.id} description={feature.description} />
		</div>
	{/each}
</div>

<style>
	.feature-item {
		display: flex;
		align-items: baseline;
		gap: 0 0.4em;
		padding: 0.5em 0;
	}
</style>
