<script lang="ts" module>
	import type { Nutrient } from '../components/NutrientIcon.svelte';

	type Outline = { petals: number; depth: number; scallop: boolean };

	/* Each nutrient's ring has its own outline: petals round the edge, how deep, and their profile (round petals
	   meeting in a crease, or a smooth wave). Two candidate sets while one is chosen. */
	const SETS: Record<string, Record<Nutrient, Outline>> = {
		garden: {
			energy: { petals: 10, depth: 0.035, scallop: true },
			protein: { petals: 6, depth: 0.05, scallop: true },
			carbs: { petals: 9, depth: 0.04, scallop: false },
			fat: { petals: 4, depth: 0.06, scallop: true }
		},
		counts: {
			energy: { petals: 10, depth: 0.035, scallop: true },
			protein: { petals: 5, depth: 0.055, scallop: true },
			carbs: { petals: 7, depth: 0.045, scallop: true },
			fat: { petals: 3, depth: 0.07, scallop: true }
		}
	};
	export const SET: keyof typeof SETS = 'garden';

	const shapes = new Map<string, string>();

	/** The outline's path, from the top and clockwise, so a full trace (pathLength 100) ends where it began. */
	function outline(kind: Nutrient, size: number, stroke: number): string {
		const key = `${kind}:${size}:${stroke}`;
		let d = shapes.get(key);
		if (d) return d;
		const { petals, depth, scallop } = SETS[SET][kind];
		const c = size / 2;
		const wave = size * depth;
		const r = c - stroke / 2 - 2 - wave;
		const steps = petals * 36;
		const points: string[] = [];
		for (let i = 0; i < steps; i++) {
			const t = (i / steps) * Math.PI * 2;
			const shape = scallop ? 2 * Math.abs(Math.cos((petals * t) / 2)) - 1 : Math.cos(petals * t);
			const rr = r + wave * shape;
			points.push(`${(c + rr * Math.sin(t)).toFixed(1)} ${(c - rr * Math.cos(t)).toFixed(1)}`);
		}
		d = `M${points.join('L')}Z`;
		shapes.set(key, d);
		return d;
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';

	/*
	 * Bao's ring: outlined like a sticker, in the nutrient's own shape and colour, filling clockwise from the top; a
	 * full trace is the target. Past it, the fill laps round again shaded with the over colour's stripes.
	 */
	let {
		value,
		max,
		kind,
		size = 96,
		stroke = 11,
		label,
		children
	}: {
		value: number;
		max: number | null;
		kind: Nutrient;
		size?: number;
		stroke?: number;
		label: string;
		children?: Snippet;
	} = $props();

	const id = $props.id();
	const d = $derived(outline(kind, size, stroke));
	const target = $derived(max != null && max > 0 ? max : null);
	const share = $derived(target ? Math.max(0, value || 0) / target : 0);
	const fill = $derived(Math.min(1, share) * 100);
	const over = $derived(Math.max(0, Math.min(1, share - 1)) * 100);
</script>

<div
	class="mk-ring"
	style="--ring-size: {size}px; --ring: var(--{kind})"
	role="meter"
	aria-label={label}
	aria-valuemin={0}
	aria-valuemax={target ?? undefined}
	aria-valuenow={Math.round(value || 0)}
>
	<svg viewBox="0 0 {size} {size}" width={size} height={size} aria-hidden="true">
		<defs>
			<pattern id="{id}-over" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(45)">
				<rect width="7" height="7" style="fill: var(--ring)" />
				<rect width="3.5" height="7" style="fill: var(--ring-over)" />
			</pattern>
		</defs>
		<path class="mk-ring__edge" {d} stroke-width={stroke + 4} />
		<path class="mk-ring__track" {d} stroke-width={stroke} />
		{#if fill > 0}<path class="mk-ring__fill" {d} stroke-width={stroke} pathLength="100" style="--p: {fill}" />{/if}
		{#if over > 0}<path class="mk-ring__over" {d} stroke-width={stroke} pathLength="100" style="--p: {over}; stroke: url(#{id}-over)" />{/if}
	</svg>
	{#if children}<div class="mk-ring__center">{@render children()}</div>{/if}
</div>
