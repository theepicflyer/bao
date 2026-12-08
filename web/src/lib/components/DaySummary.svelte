<script lang="ts">
	import Ring from '../burrow/Ring.svelte';
	import Fact from '../burrow/Fact.svelte';
	import { Count } from 'warren/web';
	import type { Nutrients, Targets } from '../types.ts';
	import { kcal } from '../format.ts';

	let { totals, targets }: { totals: Nutrients; targets: Targets } = $props();

	const eaten = $derived(totals.kcal ?? 0);
	const target = $derived(targets.kcal);
	const remaining = $derived(target != null ? target - eaten : null);
	const over = $derived(remaining != null && remaining < 0);
</script>

<!-- the day's calories: a flower that fills round to the target; the middle shows what's left -->
<div class="grid justify-items-center pt-3">
	<Ring value={eaten} max={target} size={208} stroke={20} color="energy" label="Calories: {kcal(eaten)} of {target ? kcal(target) : 'no'} kcal target">
		{#if remaining != null}
			<span class="mk-hero"><Count value={Math.abs(remaining)} format={kcal} /></span>
			<span class="small">{over ? 'kcal over' : 'kcal left'}</span>
		{:else}
			<span class="mk-hero"><Count value={eaten} format={kcal} /></span>
			<span class="small">kcal eaten</span>
		{/if}
	</Ring>
	<div class="mt-3 flex justify-center">
		{#if target != null}
			<Fact large tone={over ? 'out' : undefined} after="of {kcal(target)} kcal eaten"><Count value={eaten} format={kcal} /></Fact>
		{:else}
			<a class="bh-btn wn-press bh-btn--secondary bh-btn--sm" href="/settings">Set a daily target</a>
		{/if}
	</div>
</div>
