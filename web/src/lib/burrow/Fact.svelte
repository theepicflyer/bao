<script lang="ts">
	import type { Snippet } from 'svelte';
	import NutrientIcon, { type Nutrient } from '../components/NutrientIcon.svelte';

	/**
	 * Burrow's Fact: an amount as a short fact, a size up on a soft hand-drawn pebble, with its words quieter beside it.
	 * `tone`: `out` (tomato) for past a target where that's a warning, `in` (mint) where going past is good (protein).
	 * Without one the pebble is sunny. Words alone (a status, a note) stay tags. The amount is `value`, or the
	 * children when it needs markup (a `Count`).
	 */
	let {
		value,
		tone,
		nutrient,
		before,
		after,
		large = false,
		children
	}: {
		value?: string;
		tone?: 'in' | 'out';
		nutrient?: Nutrient;
		before?: string;
		after?: string;
		large?: boolean;
		children?: Snippet;
	} = $props();
</script>

<span class="bh-fact" class:bh-fact--in={tone === 'in'} class:bh-fact--out={tone === 'out'} class:bh-fact--lg={large}
	>{#if nutrient}<NutrientIcon kind={nutrient} size={14} />{/if}{#if before}<span>{before}</span>{/if}<span class="bh-fact__amount"
		>{#if children}{@render children()}{:else}{value}{/if}</span
	>{#if after}<span>{after}</span>{/if}</span
>
