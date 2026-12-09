<script lang="ts">
	import {tick} from 'svelte';
	import {assertError} from 'ts-extras';

	import {allowOnlyPaste, copyText} from './paste-only.js';
	import {
		checkToken,
		getApiUrl,
		TokenExpiredError,
		type TokenValidation,
	} from './validate-token.js';

	const {host}: {host?: string} = $props();
	let tokenField: HTMLInputElement;
	let tokenValue = $state('');
	let copied = $state(false);

	async function validateToken(
		value: string,
	): Promise<TokenValidation | undefined> {
		if (!value.trim()) {
			return;
		}

		try {
			return await checkToken(getApiUrl(host), value.trim());
		} catch (error) {
			assertError(error);
			throw error instanceof TokenExpiredError
				? error
				: new Error(`${error.message} (expired?)`, {cause: error});
		}
	}

	const tokenPromise = $derived(validateToken(tokenValue));

	async function copy(): Promise<void> {
		await copyText(tokenValue);
		copied = true;
		setTimeout(() => {
			copied = false;
		}, 1500);
	}

	async function remove(): Promise<void> {
		tokenField.value = '';
		tokenField.dispatchEvent(new InputEvent('input', {bubbles: true}));
		await tick();
		tokenField.focus();
	}
</script>

<label for="personal-token">GitHub personal access token</label>
<fieldset>
	<input
		bind:this={tokenField}
		bind:value={tokenValue}
		id="personal-token"
		type="password"
		name="personalToken[]"
		placeholder="Paste token"
		spellcheck="false"
		autocomplete="off"
		autocapitalize="off"
		size="30"
		onbeforeinput={allowOnlyPaste}
	/>
	{#if tokenValue}
		<button type="button" onclick={copy}>{
			copied ? 'Copied' : 'Copy token'
		}</button>
		<button type="button" onclick={remove}>Remove</button>
	{/if}
	{#await tokenPromise}
		{#if tokenValue}<span>Validating token…</span>{/if}
	{:then result}
		{#if result}<span>{result.message}</span>{/if}
	{:catch error}
		<span class="error">{error.message}</span>
	{/await}
</fieldset>

<style>
	fieldset {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5em;
		margin: 0;
		padding: 0;
	}

	input {
		flex: 1;
		min-width: 14em;
	}

	.error {
		color: var(--rgh-red);
	}
</style>
