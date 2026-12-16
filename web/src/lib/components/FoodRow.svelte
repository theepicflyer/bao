<script lang="ts">
	import type { Snippet } from 'svelte';
	import MacroAmounts from './MacroAmounts.svelte';
	import NutrientIcon from './NutrientIcon.svelte';
	import { kcal as kcalText } from '../format.ts';

	/* A food in a list, laid out like every row in the household's apps: the name is the one loud thing, the portion
	   and the macros sit small and quiet on the line under it, and the kcal stands alone at the end. Neither line
	   wraps. The tile is optional (the chat's change card has none); `end` puts a badge after the name. */
	let {
		name,
		portion,
		protein,
		carbs,
		fat,
		kcal,
		removed = false,
		tile,
		end,
		href,
		onclick,
		onpointerdown,
		disabled = false
	}: {
		name: string;
		portion: string;
		protein: number | null;
		carbs: number | null;
		fat: number | null;
		kcal: number | null;
		/** Struck through with its numbers dimmed: an entry a turn removed. */
		removed?: boolean;
		tile?: Snippet;
		end?: Snippet;
		/** A link (Foods) or a button (Today, the add sheet); neither makes a plain row. */
		href?: string;
		onclick?: () => void;
		onpointerdown?: () => void;
		disabled?: boolean;
	} = $props();

	const cls = $derived(`bh-row bh-row--food mk-food ${removed ? 'is-removed' : ''}`);
</script>

{#snippet content()}
	{#if tile}<span class="bh-row__tile">{@render tile()}</span>{/if}
	<span class="mk-food__main">
		<span class="bh-row__body">
			<span class="mk-food__head"><span class="bh-row__title">{name}</span>{#if end}{@render end()}{/if}</span>
			<span class="mk-food__sub"><span class="mk-food__portion">{portion}</span><MacroAmounts {protein} {carbs} {fat} size={12} /></span>
		</span>
		<span class="mk-food__kcal" title="Energy: {kcal == null ? 'not known' : `${kcalText(kcal)} kcal`}">
			<NutrientIcon kind="energy" size={16} />
			<span class="bh-sr">Energy </span>
			<span class={kcal == null ? 'is-none' : ''}>{kcalText(kcal)}</span>
			<span class="bh-sr">{kcal == null ? ' not known' : ' kcal'}</span>
		</span>
	</span>
{/snippet}

{#if href != null}
	<a class="{cls} mk-row-btn wn-press" {href} {onpointerdown}>{@render content()}</a>
{:else if onclick}
	<button class="{cls} mk-row-btn wn-press" {onclick} {disabled}>{@render content()}</button>
{:else}
	<div class={cls}>{@render content()}</div>
{/if}
