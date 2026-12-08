<script lang="ts">
	import Ring from '../burrow/Ring.svelte';
	import NutrientIcon, { type Nutrient } from './NutrientIcon.svelte';
	import type { Targets } from '../types.ts';
	import { grams } from '../format.ts';

	/* Protein, carbs and fat as three of Bao's flower rings, each filling round to its target. On a day the line
	   under each says what's left (or how far over); for an average it says the average against the target. */
	let {
		title = 'Macros',
		note,
		protein,
		carbs,
		fat,
		targets,
		average = false,
		empty
	}: {
		title?: string;
		note?: string;
		protein: number;
		carbs: number;
		fat: number;
		targets: Targets;
		/** The numbers are a day's average over a range, not one day's: show value / target rather than what's left. */
		average?: boolean;
		/** Shown instead of the rings when there is nothing to average. */
		empty?: string;
	} = $props();

	const id = $props.id();
	const macros = $derived([
		{ kind: 'protein' as Nutrient, label: 'Protein', value: protein, target: targets.protein_g, overIsGood: true },
		{ kind: 'carbs' as Nutrient, label: 'Carbs', value: carbs, target: targets.carb_g, overIsGood: false },
		{ kind: 'fat' as Nutrient, label: 'Fat', value: fat, target: targets.fat_g, overIsGood: false }
	]);
</script>

<section class="bh-card" aria-labelledby="{id}-title">
	<header class="bh-card__head">
		{#if note}
			<div class="bh-card__heading">
				<h2 id="{id}-title" class="bh-card__title">{title}</h2>
				<p class="bh-card__sub">{note}</p>
			</div>
		{:else}
			<h2 id="{id}-title" class="bh-card__title">{title}</h2>
		{/if}
	</header>
	{#if empty}
		<p class="body text-ink-muted">{empty}</p>
	{:else}
		<div class="mk-rings">
			{#each macros as m (m.kind)}
				{@const v = Math.max(0, m.value || 0)}
				{@const left = m.target ? Math.round(m.target) - Math.round(v) : null}
				<div class="mk-ring-cell">
					<Ring
						value={v}
						max={m.target}
						color={m.kind}
						label="{m.label}: {grams(v)} g{m.target ? ` of a ${grams(m.target)} g target` : ''}"
					>
						<NutrientIcon kind={m.kind} size={26} />
					</Ring>
					<span class="mk-ring-cell__name">{m.label}</span>
					{#if !m.target}
						<span class="mk-ring-cell__left">{grams(v)} g</span>
					{:else if average}
						<span class="mk-ring-cell__left {left != null && left < 0 ? (m.overIsGood ? 'is-good' : 'is-over') : ''}"
							>{grams(v)}<span class="text-ink-muted"> / {grams(m.target)} g</span></span
						>
					{:else if left != null && left < 0}
						<span class="mk-ring-cell__left {m.overIsGood ? 'is-good' : 'is-over'}">{-left} g over</span>
					{:else}
						<span class="mk-ring-cell__left">{left} g left</span>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</section>
