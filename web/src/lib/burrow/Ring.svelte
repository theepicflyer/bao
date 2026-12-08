<script lang="ts" module>
	/* Candidate outlines while the shape is chosen: petals round the edge, how deep, and their profile (a smooth
	   wave, or round petals meeting in a crease). */
	const OUTLINES = {
		flower: { petals: 8, depth: 0.045, scallop: false },
		blossom: { petals: 6, depth: 0.05, scallop: true },
		scallop: { petals: 10, depth: 0.035, scallop: true }
	};
	export const OUTLINE: keyof typeof OUTLINES = 'blossom';

	const shapes = new Map<string, string>();

	/** The outline's path, from the top and clockwise, so a full trace (pathLength 100) ends where it began. */
	function outline(size: number, stroke: number): string {
		const key = `${size}:${stroke}`;
		let d = shapes.get(key);
		if (d) return d;
		const { petals, depth, scallop } = OUTLINES[OUTLINE];
		const c = size / 2;
		const wave = size * depth;
		const r = c - stroke / 2 - 2 - wave;
		const steps = petals * 24;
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
	 * Bao's ring: a flower, outlined like a sticker, that fills clockwise from the top in the nutrient's colour; a
	 * full trace is the target. Past it, the fill laps round again striped, as a meter's does past its target.
	 */
	let {
		value,
		max,
		size = 88,
		stroke = 10,
		color = 'energy',
		label,
		children
	}: {
		value: number;
		max: number | null;
		size?: number;
		stroke?: number;
		/** A colour token with a `-soft` partner: energy, protein, carbs, fat. */
		color?: string;
		label: string;
		children?: Snippet;
	} = $props();

	const id = $props.id();
	const d = $derived(outline(size, stroke));
	const target = $derived(max != null && max > 0 ? max : null);
	const share = $derived(target ? Math.max(0, value || 0) / target : 0);
	const fill = $derived(Math.min(1, share) * 100);
	const over = $derived(Math.max(0, Math.min(1, share - 1)) * 100);
</script>

<div
	class="mk-ring"
	style="--ring-size: {size}px; --ring: var(--{color}); --ring-soft: var(--{color}-soft)"
	role="meter"
	aria-label={label}
	aria-valuemin={0}
	aria-valuemax={target ?? undefined}
	aria-valuenow={Math.round(value || 0)}
>
	<svg viewBox="0 0 {size} {size}" width={size} height={size} aria-hidden="true">
		<defs>
			<pattern id="{id}-stripes" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(45)">
				<rect width="7" height="7" style="fill: var(--ring-soft)" />
				<rect width="4" height="7" style="fill: var(--ring)" />
			</pattern>
		</defs>
		<path class="mk-ring__edge" {d} stroke-width={stroke + 4} />
		<path class="mk-ring__track" {d} stroke-width={stroke} />
		{#if fill > 0}<path class="mk-ring__fill" {d} stroke-width={stroke} pathLength="100" style="--p: {fill}" />{/if}
		{#if over > 0}<path class="mk-ring__over" {d} stroke-width={stroke} pathLength="100" style="--p: {over}; stroke: url(#{id}-stripes)" />{/if}
	</svg>
	{#if children}<div class="mk-ring__center">{@render children()}</div>{/if}
</div>
