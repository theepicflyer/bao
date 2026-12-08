<script lang="ts" module>
	import type { Nutrient } from '../components/NutrientIcon.svelte';

	/* Each nutrient's ring has its own outline, so the four tell apart at a glance: calories a scalloped flower,
	   protein a rounded square, carbs a rounded triangle and fat a drop, like its symbol. Outlines are drawn at unit
	   size, from the top and clockwise, then fitted to the ring. Two candidate sets while one is chosen. */
	type Point = [number, number];
	const TAU = Math.PI * 2;

	function flower(petals: number, depth: number): Point[] {
		const points: Point[] = [];
		const steps = petals * 36;
		for (let i = 0; i < steps; i++) {
			const t = (i / steps) * TAU;
			const r = 1 + depth * (2 * Math.abs(Math.cos((petals * t) / 2)) - 1);
			points.push([r * Math.sin(t), -r * Math.cos(t)]);
		}
		return points;
	}

	/** A regular polygon with a corner at the top (or turned by `turn`), its corners rounded by `round` of a side. */
	function polygon(sides: number, round: number, turn = 0): Point[] {
		const corners: Point[] = Array.from({ length: sides }, (_, i) => {
			const t = (i / sides) * TAU + turn;
			return [Math.sin(t), -Math.cos(t)];
		});
		const points: Point[] = [];
		const side = Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]);
		const cut = side * round;
		for (let i = 0; i < sides; i++) {
			const [a, v, b] = [corners[(i + sides - 1) % sides], corners[i], corners[(i + 1) % sides]];
			const from: Point = [v[0] + ((a[0] - v[0]) * cut) / side, v[1] + ((a[1] - v[1]) * cut) / side];
			const to: Point = [v[0] + ((b[0] - v[0]) * cut) / side, v[1] + ((b[1] - v[1]) * cut) / side];
			for (let j = 0; j <= 24; j++) {
				const s = j / 24;
				const u = 1 - s;
				points.push([
					u * u * from[0] + 2 * u * s * v[0] + s * s * to[0],
					u * u * from[1] + 2 * u * s * v[1] + s * s * to[1]
				]);
			}
		}
		return points;
	}

	function squircle(power: number): Point[] {
		const points: Point[] = [];
		for (let i = 0; i < 360; i++) {
			const t = (i / 360) * TAU;
			const [s, c] = [Math.sin(t), Math.cos(t)];
			points.push([Math.sign(s) * Math.abs(s) ** (2 / power), -Math.sign(c) * Math.abs(c) ** (2 / power)]);
		}
		return points;
	}

	/** A drop, its point at the top. */
	function drop(): Point[] {
		const points: Point[] = [];
		for (let i = 0; i < 360; i++) {
			const t = (i / 360) * TAU;
			points.push([Math.sin(t) * Math.sin(t / 2), -Math.cos(t)]);
		}
		return points;
	}

	type Outline = { points: Point[]; scale?: number };
	const SETS: Record<string, Record<Nutrient, Outline>> = {
		shapes: {
			energy: { points: flower(10, 0.085) },
			protein: { points: polygon(4, 0.42, Math.PI / 4), scale: 0.93 },
			carbs: { points: polygon(3, 0.4) },
			fat: { points: drop() }
		},
		soft: {
			energy: { points: flower(10, 0.085) },
			protein: { points: squircle(4.5), scale: 0.92 },
			carbs: { points: polygon(6, 0.3), scale: 0.97 },
			fat: { points: drop() }
		}
	};
	export const SET: keyof typeof SETS = 'shapes';

	type Shape = { d: string; cx: number; cy: number };
	const shapes = new Map<string, Shape>();

	/** The outline fitted to the ring, starting at its top so a full trace (pathLength 100) ends where it began, and
	    the middle of its area, where the words go. */
	function outline(kind: Nutrient, size: number, stroke: number): Shape {
		const key = `${kind}:${size}:${stroke}`;
		let shape = shapes.get(key);
		if (shape) return shape;
		const { points, scale = 1 } = SETS[SET][kind];
		let top = 0;
		points.forEach(([x, y], i) => {
			const [tx, ty] = points[top];
			if (y < 0 && Math.abs(x) * 10 + y < Math.abs(tx) * 10 + ty) top = i;
		});
		const ordered = points.slice(top).concat(points.slice(0, top));
		const xs = ordered.map((p) => p[0]);
		const ys = ordered.map((p) => p[1]);
		const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
		const k = ((size - stroke - 6) / Math.max(x1 - x0, y1 - y0)) * scale;
		const c = size / 2;
		const fitted = ordered.map(([x, y]): Point => [c + (x - (x0 + x1) / 2) * k, c + (y - (y0 + y1) / 2) * k]);
		let [area, cx, cy] = [0, 0, 0];
		fitted.forEach(([xa, ya], i) => {
			const [xb, yb] = fitted[(i + 1) % fitted.length];
			const f = xa * yb - xb * ya;
			area += f;
			cx += (xa + xb) * f;
			cy += (ya + yb) * f;
		});
		shape = {
			d: `M${fitted.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`,
			cx: cx / (3 * area),
			cy: cy / (3 * area)
		};
		shapes.set(key, shape);
		return shape;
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
	const shape = $derived(outline(kind, size, stroke));
	const d = $derived(shape.d);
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
	{#if children}<div class="mk-ring__center" style="left: {shape.cx}px; top: {shape.cy}px">{@render children()}</div>{/if}
</div>
