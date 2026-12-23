<script lang="ts">
	import FoodRow from './FoodRow.svelte';
	import Sheet from './Sheet.svelte';
	import ThumbIcon from './ThumbIcon.svelte';
	import Field from '../burrow/Field.svelte';
	import Icon from '../burrow/Icon.svelte';
	import { Loader, Mascot, Peek, type Mood } from 'warren/burrow';
	import { MEAL_LABEL, type Turn, type TurnChange } from '../types.ts';
	import { get, post, put } from 'warren/web';
	import { messages } from '../messages.svelte.ts';
	import { prepareImage } from '../photo.ts';
	import { parseReply, type Span } from '../reply.ts';
	import { countText, dayLabel, portionText } from '../format.ts';
	import { session, toasts } from '../state.svelte.ts';
	import { tick } from 'svelte';
	import { fade, fly, haptic, scale } from 'warren/web';

	let {
		date,
		onchanged,
		inline = false
	}: {
		date: string;
		onchanged: () => void;
		/** Desktop: the message button sits in the page where it's placed, instead of floating over the nav. */
		inline?: boolean;
	} = $props();

	let open = $state(false);
	let text = $state('');
	// Same limit as the server (MAX_PHOTOS in api.py).
	const MAX_PHOTOS = 6;
	let photos = $state<{ blob: Blob; url: string }[]>([]);
	let turns = $state<Turn[]>([]);
	// The day's turns from earlier Bao sessions, shown above this one. Display only: the agent never sees them.
	let earlier = $state<Turn[]>([]);
	let fileInput: HTMLInputElement | undefined = $state();
	let cameraInput: HTMLInputElement | undefined = $state();
	let textarea: HTMLTextAreaElement | undefined = $state();
	let photoMenu = $state(false);
	let end: HTMLDivElement | undefined = $state();
	// Each time Bao opens is a new conversation; the server returns its thread with the first turn.
	let threadId = $state<number | null>(null);
	let conversation = $state(crypto.randomUUID() as string);
	let shownDate = '';

	// Bao, the app's host in Burrow, is the face of the assistant.
	const when = $derived(dayLabel(date, session.me?.today ?? date));
	// The day's messages without an outcome yet, this session's and any left from before.
	const outgoing = $derived(messages.items.filter((i) => i.message.scope === date));
	const sending = $derived(messages.items.some((i) => i.state === 'sending'));
	const canSend = $derived(!sending && (text.trim().length > 0 || photos.length > 0));
	const shownEarlier = $derived(
		earlier.filter(
			(t) => t.thread_id !== threadId && !turns.some((x) => x.id === t.id) && !outgoing.some((i) => i.message.id === t.client_id)
		)
	);

	function reset() {
		conversation = crypto.randomUUID();
		threadId = null;
		turns = [];
	}

	$effect(() => {
		if (date !== shownDate) {
			shownDate = date;
			earlier = [];
			reset();
		}
	});

	let historySeq = 0;
	async function loadEarlier(d: string) {
		const mine = ++historySeq;
		try {
			const res = await get<{ turns: Turn[] }>(`/api/agent/turns?scope=${d}`);
			if (mine === historySeq && d === date) {
				earlier = res.turns;
				pin();
			}
		} catch {
			/* the live conversation still works without the earlier one */
		}
	}

	$effect(() => {
		if (open) loadEarlier(date);
	});

	// Keyboards and pointers start typing straight away; on a phone the keyboard waits for a tap, so the history stays in view.
	$effect(() => {
		if (open && !matchMedia('(pointer: coarse)').matches) {
			tick().then(() => requestAnimationFrame(() => textarea?.focus()));
		}
	});

	// Closing Bao ends the conversation, but a reply still streaming finishes first.
	$effect(() => {
		if (!open && !sending) reset();
	});

	// Photos load after the first scroll and push the end down; keep pinning to the bottom briefly.
	let pinUntil = 0;
	function pin(ms = 2500) {
		pinUntil = Date.now() + ms;
		scrollDown();
	}
	function onImageLoad() {
		scrollDown(Date.now() < pinUntil);
	}

	$effect(() => {
		if (open) pin();
	});

	function scroller(): HTMLElement | null {
		return end?.closest<HTMLElement>('.overflow-y-auto') ?? null;
	}

	function nearBottom(): boolean {
		const el = scroller();
		return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 160;
	}

	async function scrollDown(force = true) {
		if (!force && !nearBottom()) return;
		await tick();
		const el = scroller();
		if (el) el.scrollTop = el.scrollHeight;
	}

	async function pickPhotos(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const files = [...(input.files ?? [])];
		input.value = '';
		const room = MAX_PHOTOS - photos.length;
		if (files.length > room) toasts.error(`Up to ${MAX_PHOTOS} photos in one message`);
		for (const file of files.slice(0, Math.max(room, 0))) {
			const blob = await prepareImage(file);
			photos.push({ blob, url: URL.createObjectURL(blob) });
		}
	}

	// Phones get a choice of camera or library; elsewhere `capture` is ignored, so go straight to the file picker.
	function attachPhoto() {
		if (matchMedia('(pointer: coarse)').matches) photoMenu = !photoMenu;
		else fileInput?.click();
	}

	function choosePhoto(input: HTMLInputElement | undefined) {
		photoMenu = false;
		input?.click();
	}

	function closePhotoMenu(e: Event) {
		if (!photoMenu) return;
		if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest?.('[data-photo-menu]')) photoMenu = false;
	}

	function removePhoto(i: number) {
		URL.revokeObjectURL(photos[i].url);
		photos.splice(i, 1);
	}

	function send() {
		if (!canSend) return;
		messages.send({ scope: date, text: text.trim(), photos: photos.map((p) => p.blob), conversation, thread_id: threadId });
		photos.forEach((p) => URL.revokeObjectURL(p.url));
		text = '';
		photos = [];
		pin();
	}

	// A finished turn takes its message's place: in this conversation, or among the day's earlier ones.
	$effect(() =>
		messages.onturn((turn, message) => {
			if (message.scope !== date) return;
			if (message.conversation === conversation) {
				threadId = turn.thread_id;
				turns = [...turns, turn];
			} else earlier = [...earlier.filter((t) => t.id !== turn.id), turn].sort((a, b) => a.id - b.id);
			pin();
		})
	);

	// Follow the reply as it streams in, unless the person has scrolled up.
	$effect(() => {
		if (outgoing.some((i) => i.reply)) scrollDown(false);
	});

	// Undo and ratings work on earlier sessions' turns too.
	function replace(updated: Turn) {
		const merge = (t: Turn) => (t.id === updated.id ? { ...t, ...updated } : t);
		turns = turns.map(merge);
		earlier = earlier.map(merge);
	}

	async function undo(turn: Turn) {
		try {
			replace(await post<Turn>(`/api/agent/turns/${turn.id}/undo`));
			haptic('select');
			onchanged();
		} catch (err) {
			toasts.error(err);
		}
	}

	async function rate(turn: Turn, rating: 1 | -1 | null, note?: string) {
		try {
			replace(await put<Turn>(`/api/agent/turns/${turn.id}/rating`, { rating, note }));
		} catch (err) {
			toasts.error(err);
		}
	}

	function saveNote(turn: Turn, e: Event) {
		const note = (e.currentTarget as HTMLInputElement).value.trim();
		if (turn.rating === -1 && note !== (turn.rating_note ?? '')) rate(turn, -1, note);
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
			e.preventDefault();
			send();
		}
	}

	function autosize(node: HTMLTextAreaElement) {
		const resize = () => {
			node.style.height = 'auto';
			node.style.height = `${Math.min(node.scrollHeight, 120)}px`;
		};
		$effect(() => {
			void text;
			resize();
		});
		node.addEventListener('input', resize);
		return { destroy: () => node.removeEventListener('input', resize) };
	}

	// Glad when a message logged something, worried when it failed.
	function replyMood(turn: Turn): Mood {
		if (turn.status === 'error') return 'worried';
		if (turn.status === 'running') return 'busy';
		return turn.changes.length && !turn.undone ? 'joy' : 'happy';
	}

	interface ChangeGroup {
		/** "Logged 4 to lunch", "Saved 2 foods": the card's heading when it is the only group. */
		title: string;
		/** "Logged to lunch", "Saved": the group's label when a card mixes kinds of change. */
		label: string;
		changes: TurnChange[];
	}

	const VERB: Record<string, [string, string]> = {
		'foods create': ['Saved', ''],
		'foods update': ['Updated', ''],
		'foods delete': ['Deleted', ''],
		'entries create': ['Logged', 'to'],
		'entries update': ['Changed', 'in'],
		'entries delete': ['Removed', 'from']
	};

	// What a turn changed, grouped by kind (and, for entries, by meal), in the order it happened.
	function changeGroups(changes: TurnChange[]): ChangeGroup[] {
		const groups = new Map<string, TurnChange[]>();
		for (const c of changes) {
			const key = `${c.table} ${c.action}${c.table === 'entries' && c.meal ? ` ${c.meal}` : ''}`;
			groups.set(key, [...(groups.get(key) ?? []), c]);
		}
		return [...groups.values()].map((list) => {
			const c = list[0];
			const [verb, prep] = VERB[`${c.table} ${c.action}`];
			const n = list.length;
			const where = c.table === 'entries' && c.meal ? ` ${prep} ${MEAL_LABEL[c.meal].toLowerCase()}` : '';
			const what = c.table === 'foods' ? ` food${n === 1 ? '' : 's'}` : '';
			return { title: `${verb} ${n}${what}${where}`, label: `${verb}${where}`, changes: list };
		});
	}

	// One heading for the card: the group's, or every group's in turn when it mixes kinds of change.
	function changesHeading(groups: ChangeGroup[]): string {
		return groups.map((g, i) => (i ? g.title[0].toLowerCase() + g.title.slice(1) : g.title)).join(', ');
	}

	function changePortion(c: TurnChange): string {
		if (c.table === 'foods') return c.serving ? `per ${countText(1, c.serving)}` : '';
		return portionText(c.servings ?? null, c.serving_label ?? null, c.grams ?? null);
	}
</script>

{#snippet composer()}
	<form
		class="mk-composer"
		onsubmit={(e) => {
			e.preventDefault();
			send();
		}}
	>
		<div class="relative shrink-0" data-photo-menu>
			<button
				type="button"
				class="bh-btn wn-press bh-btn--ghost bh-btn--icon min-h-11 w-11"
				aria-label="Attach a photo"
				aria-expanded={photoMenu}
				onclick={attachPhoto}
			>
				<Icon name="camera" size={22} />
			</button>
			{#if photoMenu}
				<div
					class="absolute bottom-full left-0 z-10 mb-2 flex w-48 origin-bottom-left flex-col rounded-[var(--radius-sm)] border-2 border-outline bg-surface p-1 shadow-[var(--shadow-lift)]"
					transition:scale={{ start: 0.85, duration: 160 }}
				>
					<button type="button" class="bh-btn wn-press bh-btn--ghost min-h-11 justify-start gap-2 px-3" onclick={() => choosePhoto(cameraInput)}>
						<Icon name="camera" size={20} />Take a photo
					</button>
					<button type="button" class="bh-btn wn-press bh-btn--ghost min-h-11 justify-start gap-2 px-3" onclick={() => choosePhoto(fileInput)}>
						<Icon name="image" size={20} />Choose a photo
					</button>
				</div>
			{/if}
		</div>
		<textarea
			bind:this={textarea}
			use:autosize
			bind:value={text}
			{onkeydown}
			rows="1"
			enterkeyhint="send"
			placeholder={turns.length || outgoing.length ? 'Reply or correct something…' : 'Tell Bao what you ate'}
			aria-label="Message Bao"
			class="body max-h-[120px] min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-ink outline-none placeholder:text-ink-muted focus-visible:outline-none"
		></textarea>
		<button type="submit" class="bh-btn wn-press bh-btn--primary bh-btn--icon shrink-0 min-h-11 w-11" aria-label="Send" disabled={!canSend}>
			<Icon name="arrow-up" size={20} />
		</button>
	</form>
{/snippet}

{#snippet attached()}
	{#if photos.length}
		<div class="mb-2 flex flex-wrap items-center gap-3 pt-2">
			{#each photos as p, i (p.url)}
				<div class="mk-pop-in relative" out:scale={{ start: 0.6, duration: 150 }}>
					<img src={p.url} alt="Attached" class="h-16 w-16 rounded-[var(--radius-sm)] border-2 border-outline object-cover" />
					<button
						class="absolute -top-2 -right-2 grid h-7 w-7 place-items-center rounded-full border-2 border-outline bg-surface text-ink"
						aria-label="Remove photo"
						onclick={() => removePhoto(i)}
					>
						<Icon name="close" size={14} />
					</button>
				</div>
			{/each}
			<span class="small rounded-full bg-surface px-3 py-1 text-ink-muted">Add a note, or send as is</span>
		</div>
	{/if}
{/snippet}

{#snippet spans(line: Span[])}
	{#each line as s, i (i)}{#if s.bold}<strong class="font-semibold">{s.text}</strong>{:else}{s.text}{/if}{/each}
{/snippet}

{#snippet replyText(text: string)}
	<div class="space-y-2 whitespace-normal">
		{#each parseReply(text) as block, i (i)}
			{#if block.kind === 'ul'}
				<ul class="list-disc space-y-1 pl-5">
					{#each block.items as item, j (j)}<li>{@render spans(item)}</li>{/each}
				</ul>
			{:else}
				<p>{#each block.lines as line, j (j)}{#if j}<br />{/if}{@render spans(line)}{/each}</p>
			{/if}
		{/each}
	</div>
{/snippet}

{#snippet sentPhotos(urls: string[])}
	{#if urls.length}
		<div class="flex flex-wrap justify-end gap-1">
			{#each urls as url (url)}
				<img
					src={url}
					alt="Sent"
					class="rounded-[20px] border-2 border-outline object-cover {urls.length > 1 ? 'h-28 w-28' : 'max-h-48'}"
					onload={onImageLoad}
				/>
			{/each}
		</div>
	{/if}
{/snippet}

{#snippet rating(turn: Turn)}
	<div class="mt-1 ml-12">
		<div class="flex items-center gap-1">
			<button
				class="bh-btn wn-press bh-btn--ghost bh-btn--sm bh-btn--icon {turn.rating === 1 ? 'text-accent' : 'text-ink-muted'}"
				aria-label="Good reply"
				aria-pressed={turn.rating === 1}
				onclick={() => rate(turn, turn.rating === 1 ? null : 1)}
			>
				<ThumbIcon size={18} filled={turn.rating === 1} />
			</button>
			<button
				class="bh-btn wn-press bh-btn--ghost bh-btn--sm bh-btn--icon {turn.rating === -1 ? 'text-tomato-text' : 'text-ink-muted'}"
				aria-label="Bad reply"
				aria-pressed={turn.rating === -1}
				onclick={() => rate(turn, turn.rating === -1 ? null : -1)}
			>
				<ThumbIcon down size={18} filled={turn.rating === -1} />
			</button>
		</div>
		{#if turn.rating === -1}
			<div class="mt-1" transition:fly={{ y: -6, duration: 180 }}>
				<Field
					label="What was off?"
					placeholder="Optional"
					value={turn.rating_note ?? ''}
					maxlength={1000}
					enterkeyhint="done"
					onblur={(e) => saveNote(turn, e)}
					onkeydown={(e) => {
						if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
					}}
				/>
			</div>
		{/if}
	</div>
{/snippet}

{#snippet turnView(turn: Turn)}
	<div class="space-y-2">
		{#if turn.user_text || turn.file_ids.length}
			<div class="ml-auto flex max-w-[85%] flex-col items-end gap-1">
				{@render sentPhotos(turn.file_ids.map((id) => `/api/files/${id}`))}
				{#if turn.user_text}
					<div class="mk-bubble mk-bubble--me">{turn.user_text}</div>
				{/if}
			</div>
		{/if}
		<div>
			<div class="flex max-w-[92%] items-end gap-2">
				<Mascot character="bao" mood={replyMood(turn)} size={40} />
				{#if turn.status === 'error'}
					<div class="mk-bubble min-w-0 border-2 border-tomato-text font-semibold text-tomato-text">{turn.error ?? "That one didn't go through. Try sending it again."}</div>
				{:else}
					<div class="mk-bubble mk-bubble--them min-w-0">
						{#if turn.reply_text}{@render replyText(turn.reply_text)}{:else}…{/if}
					</div>
				{/if}
			</div>
			{#if turn.changes.length}
				{@const groups = changeGroups(turn.changes)}
				<!-- Burrow's ChangeCard: a plain heading, Undo, then a food row for each change, as on Today but without tiles -->
				<section class="bh-changes mk-rise-in mt-1.5 ml-12 {turn.undone ? 'is-undone' : ''}" aria-label="What Bao changed">
					<header class="bh-changes__head">
						<span class="bh-changes__title">{changesHeading(groups)}</span>
						{#if turn.undone}
							<span class="bh-changes__undone">Undone</span>
						{:else}
							<button class="bh-btn wn-press bh-btn--ghost bh-btn--sm -mr-2" onclick={() => undo(turn)}>Undo</button>
						{/if}
					</header>
					<div class="bh-changes__rows">
						{#each groups as g, gi (gi)}
							{#if groups.length > 1}<p class="bh-changes__group">{g.label}</p>{/if}
							{#each g.changes as c, ci (ci)}
								<FoodRow
									name={c.name ?? '–'}
									portion={changePortion(c)}
									protein={c.protein_g}
									carbs={c.carb_g}
									fat={c.fat_g}
									kcal={c.kcal}
									removed={c.action === 'delete'}
									href={c.table === 'foods' && c.action !== 'delete' && !turn.undone ? `/foods/${c.row_id}` : undefined}
								/>
							{/each}
						{/each}
					</div>
				</section>
			{/if}
			{#if turn.status === 'ok' || turn.status === 'refused'}
				{@render rating(turn)}
			{/if}
		</div>
	</div>
{/snippet}

<svelte:window onpointerdown={closePhotoMenu} onkeydown={closePhotoMenu} />
<input bind:this={fileInput} type="file" accept="image/*" multiple class="hidden" onchange={pickPhotos} />
<input bind:this={cameraInput} type="file" accept="image/*" capture="environment" class="hidden" onchange={pickPhotos} />

{#if inline}
	<!-- desktop: Bao over a button in Today's left column -->
	<Peek character="bao" mood={sending ? 'busy' : 'happy'} size={52} side="left" offset={22}>
		<button class="bh-btn wn-press bh-btn--primary relative w-full gap-2" onclick={() => (open = true)}>
			<Icon name="chat" size={20} />Message Bao
			{#if sending}<span class="absolute top-2 right-3 h-2.5 w-2.5 rounded-full border-2 border-outline bg-surface motion-safe:animate-pulse"></span>{/if}
		</button>
	</Peek>
{:else}
	<!-- phones and tablets: Bao peeks over a round button above the nav, on the right of the page column -->
	<div
		data-wn-keep="fab"
		class="pointer-events-none fixed left-0 z-20 px-4"
		style="right: var(--fold-right); bottom: calc(env(safe-area-inset-bottom) + var(--dock-h) + 12px)"
	>
		<div class="mx-auto flex max-w-lg justify-end">
			<Peek character="bao" mood={sending ? 'busy' : 'happy'} size={44} side="left" offset={6}>
				<button class="mk-fab wn-press pointer-events-auto relative" aria-label="Message Bao" onclick={() => (open = true)}>
					<Icon name="chat" size={24} />
					{#if sending}<span class="absolute top-1 right-1 h-3 w-3 rounded-full border-2 border-outline bg-surface motion-safe:animate-pulse"></span>{/if}
				</button>
			</Peek>
		</div>
	</div>
{/if}

<Sheet bind:open title="Bao" {when} tall>
	<div class="space-y-4 pt-1 pb-2">
		{#if !shownEarlier.length && !turns.length && !outgoing.length}
			<div class="bh-card bh-card--tint flex gap-3">
				<Mascot character="bao" mood="happy" size={72} />
				<div class="body min-w-0">
					<p class="font-semibold">I'm Bao. Tell me what you ate, in any order.</p>
					<p class="mt-1 text-ink-muted">“Breakfast kopi c and 2 kaya toast, lunch chicken rice, dinner a bowl of yogurt.”</p>
					<p class="mt-1 text-ink-muted">Send a meal photo, or a nutrition label to save a food. I log straight away; just tell me if something's off.</p>
				</div>
			</div>
		{/if}
		<!-- earlier sessions this day, a thin line between each; this session below the last line -->
		{#each shownEarlier as turn, i (turn.id)}
			{#if i && turn.thread_id !== shownEarlier[i - 1].thread_id}<hr class="mk-session-break" />{/if}
			{@render turnView(turn)}
		{/each}
		{#if shownEarlier.length && (turns.length || outgoing.length)}<hr class="mk-session-break" />{/if}
		{#each turns as turn (turn.id)}
			{@render turnView(turn)}
		{/each}
		{#each outgoing as item (item.message.id)}
			<!-- the message just sent rises into the chat -->
			<div class="space-y-2" in:fly={{ y: 16, duration: 260 }}>
				<div class="ml-auto flex max-w-[85%] items-end justify-end gap-2">
					{#if item.state === 'waiting'}
						<span class="shrink-0 pb-2.5 text-ink-muted" in:fade={{ duration: 200 }}><Icon name="clock" size={18} label="Waiting to send" /></span>
					{/if}
					<div class="flex min-w-0 flex-col items-end gap-1">
						{@render sentPhotos(item.photoUrls)}
						{#if item.message.text}
							<div class="mk-bubble mk-bubble--me">{item.message.text}</div>
						{/if}
					</div>
				</div>
				{#if item.state === 'refused'}
					<div>
						<div class="flex max-w-[92%] items-end gap-2">
							<Mascot character="bao" mood="worried" size={40} />
							<div class="mk-bubble min-w-0 border-2 border-tomato-text font-semibold text-tomato-text">{item.error}</div>
						</div>
						<div class="mt-1 ml-12 flex items-center gap-1">
							<button class="bh-btn wn-press bh-btn--ghost bh-btn--sm bh-btn--icon text-ink-muted" aria-label="Send again" onclick={() => messages.retry(item)}>
								<Icon name="repeat" size={18} />
							</button>
							<button class="bh-btn wn-press bh-btn--ghost bh-btn--sm bh-btn--icon text-ink-muted" aria-label="Delete message" onclick={() => messages.discard(item)}>
								<Icon name="trash" size={18} />
							</button>
						</div>
					</div>
				{:else if item.state === 'sending'}
					<div class="flex max-w-[92%] items-end gap-2">
						<Mascot character="bao" mood="busy" size={40} />
						<div class="mk-bubble mk-bubble--them min-w-0">
							{#if item.reply}{@render replyText(item.reply)}{/if}
							{#if item.tool || !item.reply}
								<span class="flex items-center gap-2 text-ink-muted">
									<Loader kind="crumbs" />
									<span class="small">{item.tool ? `${item.tool}…` : 'Thinking…'}</span>
								</span>
							{/if}
						</div>
					</div>
				{/if}
			</div>
		{/each}
		<div bind:this={end}></div>
	</div>
	{#snippet footer()}
		{@render attached()}
		{@render composer()}
	{/snippet}
</Sheet>
