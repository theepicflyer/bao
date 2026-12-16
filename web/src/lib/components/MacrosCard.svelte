<script lang="ts">
	import Ring from '../burrow/Ring.svelte';
	import NutrientIcon, { type Nutrient } from './NutrientIcon.svelte';
	import { Count } from 'warren/web';
	import type { Targets } from '../types.ts';
	import { grams, kcal as kcalText } from '../format.ts';

	/* Calories (when given) big and centred, protein, carbs and fat in a row under them: each a ring in its own shape
	   that fills round to its target, the amount inside over its target, and under it the symbol and the name. Past
	   the target the ring laps round again and the amount turns tomato (mint for protein, where over is good). */
	let {
		title = 'Calories and macros',
		note,
		kcal,
		protein,
		carbs,
		fat,
		targets,
		average = false,
		empty
	}: {
		title?: string;
		note?: string;
		/** Leave out to show the macros alone. */
		kcal?: number;
		protein: number;
		carbs: number;
		fat: number;
		targets: Targets;
		/** The numbers are a day's average over a range rather than one day's. */
		average?: boolean;
		/** Shown instead of the rings when there is nothing to average. */
		empty?: string;
	} = $props();

	const id = $props.id();

	type Item = { kind: Nutrient; label: string; value: number; target: number | null; unit: string; text: (n: number) => string; overIsGood: boolean };
	const energy = $derived<Item | null>(
		kcal === undefined ? null : { kind: 'energy', label: 'Calories', value: Math.max(0, kcal || 0), target: targets.kcal, unit: 'kcal', text: kcalText, overIsGood: false }
	);
	const macros = $derived<Item[]>([
		{ kind: 'protein', label: 'Protein', value: Math.max(0, protein || 0), target: targets.protein_g, unit: 'g', text: grams, overIsGood: true },
		{ kind: 'carbs', label: 'Carbs', value: Math.max(0, carbs || 0), target: targets.carb_g, unit: 'g', text: grams, overIsGood: false },
		{ kind: 'fat', label: 'Fat', value: Math.max(0, fat || 0), target: targets.fat_g, unit: 'g', text: grams, overIsGood: false }
	]);
	const target = (m: Item) => (m.target != null && m.target > 0 ? m.target : null);
	// over the target in the numbers shown, so 65.4 of 65 g isn't over
	const over = (m: Item) => {
		const t = target(m);
		return t != null && Math.round(m.value) > Math.round(t);
	};
</script>

{#snippet cell(m: Item, big: boolean)}
	{@const t = target(m)}
	<div class="mk-ring-cell {big ? 'mk-ring-cell--big' : ''}">
		<Ring
			value={m.value}
			max={t}
			kind={m.kind}
			size={big ? 208 : 96}
			stroke={big ? 20 : 11}
			label="{m.label}: {m.text(m.value)} {m.unit}{t ? ` of a ${m.text(t)} ${m.unit} target` : ''}"
		>
			<span class="mk-ring__num {over(m) ? (m.overIsGood ? 'is-good' : 'is-over') : ''}"><Count value={m.value} format={m.text} /></span>
			<span class="mk-ring__of">{t ? `of ${m.text(t)} ${m.unit}` : m.unit}</span>
		</Ring>
		<span class="mk-ring-cell__name"><NutrientIcon kind={m.kind} size={big ? 16 : 14} />{m.label}</span>
		{#if t == null && big && !average}<a class="bh-btn wn-press bh-btn--secondary bh-btn--sm mt-1" href="/settings">Set a daily target</a>{/if}
	</div>
{/snippet}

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
		{#if energy}{@render cell(energy, true)}{/if}
		<div class="mk-rings {energy ? 'mt-5' : ''}">
			{#each macros as m (m.kind)}{@render cell(m, false)}{/each}
		</div>
	{/if}
</section>
