<svelte:options
	customElement={{
		tag: 'rgh-options',
		shadow: 'none',
		props: {
			domain: {
				reflect: true,
				type: 'String',
			},
		},
	}}
/>

<script lang="ts">
	import ArchiveIcon from 'octicons-plain-react/Archive';
	import KeyIcon from 'octicons-plain-react/Key';
	import ZapIcon from 'octicons-plain-react/Zap';

	import DomChef from '../components/dom-chef.svelte';
	import FeatureCount from './feature-count.svelte';
	import FeatureList from './feature-list.svelte';
	import HandleExpand from './handle-expand.svelte';
	import Header from './header.svelte';
	import TokenInputs from './token-inputs.svelte';

	const {domain = 'default'} = $props();
	const host = $derived(domain === 'default' ? 'github.com' : domain);
</script>

<Header title="Enhanced GitHub" withVersion>
	<p>
		Shows which CODEOWNERS rules match changed files in a pull request. It does
		not determine whether GitHub will allow the pull request to merge; use the
		merge box for that.
	</p>
</Header>

<form id="options-form" class="detail-view-container">
	<button type="submit" hidden>Capture Submit</button>

	<HandleExpand>
		<details id="features" open>
			<summary><DomChef as={ZapIcon} /> Features<FeatureCount /></summary>
			<FeatureList />
		</details>
	</HandleExpand>

	<HandleExpand>
		<details id="token">
			<summary><DomChef as={KeyIcon} /> Optional GitHub token</summary>
			<p>
				The CODEOWNERS summary works without a token. Leave this empty unless a
				future API-backed feature explains why it needs one and which
				permissions it requires.
			</p>
			<p>
				Tokens are stored with settings for this GitHub host. Exported settings
				include any token you have saved; treat the export file as a secret.
			</p>
			<TokenInputs {host} />
		</details>
	</HandleExpand>

	<HandleExpand>
		<details id="export">
			<summary><DomChef as={ArchiveIcon} /> Import or export settings</summary>
			<p>Move the feature toggle and token settings between browsers.</p>
			<p>
				<button type="button" class="js-export">Export</button>
				<button type="button" class="js-import">Import</button>
			</p>
		</details>
	</HandleExpand>
</form>
