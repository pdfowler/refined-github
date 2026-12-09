<script lang="ts">
	const {id, description}: {
		// eslint-disable-next-line no-undef
		id: FeatureId;
		description: string;
	} = $props();

	const fieldId = $derived(`field-${id}`);
</script>

<input
	type="checkbox"
	name={`feature:${id}`}
	id={fieldId}
	class="feature-checkbox"
>
<div class="info">
	<label class="feature-name" for={fieldId}>{id}</label>
	<div class="description">{description}</div>
</div>

<style>
	.feature-checkbox:not(:checked) + .info .feature-name {
		text-decoration: line-through;
	}

	.info {
		flex: 1;
	}

	.description {
		opacity: 80%;
	}
</style>
