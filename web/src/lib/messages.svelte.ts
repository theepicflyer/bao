import { changes, get, haptic } from 'warren/web';
import { type AgentEvent, Refused, sendTurn, TOOL_LABEL } from './agent.ts';
import * as outbox from './outbox.ts';
import type { Message } from './outbox.ts';
import type { Turn } from './types.ts';

/** A message on its way: what the chat shows until its turn is finished. */
export class Outgoing {
	/** `sending`: on its way or being answered. `waiting`: the server can't be reached; it goes by itself later. `refused`: the server said no. */
	state = $state<'sending' | 'waiting' | 'refused'>('sending');
	reply = $state('');
	tool = $state<string | null>(null);
	error = $state<string | null>(null);
	photoUrls: string[];

	constructor(
		public message: Message,
		/** An earlier try may have reached the server, so ask before sending it again. */
		public unsure: boolean
	) {
		this.photoUrls = message.photos.map((p) => URL.createObjectURL(p));
		if (message.refused) {
			this.state = 'refused';
			this.error = message.refused;
		} else if (unsure && !message.delivered) this.state = 'waiting';
	}
}

const FIRST_RETRY_MS = 2000;
const LAST_RETRY_MS = 30_000;
/** Away longer than this, a connection that still looks open may be dead. */
const AWAY_MS = 5000;

/**
 * Sends messages to Bao one at a time and follows each to its outcome, outside any screen, so a
 * closed sheet, another day or a dropped connection changes nothing. Lost the connection, it asks
 * the server what became of the message instead of guessing.
 */
class Messages {
	items = $state<Outgoing[]>([]);
	#user: number | null = null;
	#listeners = new Set<(turn: Turn, message: Message) => void>();
	#working = false;
	#retry: ReturnType<typeof setTimeout> | undefined;
	#wait = FIRST_RETRY_MS;
	#connection: AbortController | null = null;
	#hiddenAt = 0;

	constructor() {
		if (typeof window === 'undefined') return;
		window.addEventListener('online', () => this.#now());
		document.addEventListener('visibilitychange', () => {
			if (document.hidden) this.#hiddenAt = Date.now();
			else {
				if (Date.now() - this.#hiddenAt > AWAY_MS) this.#connection?.abort();
				this.#now();
			}
		});
	}

	/** Pick up what this person's last visit left unfinished. Null when nobody is signed in. */
	async resume(user: number | null): Promise<void> {
		if (user === this.#user) return;
		this.#user = user;
		this.items = [];
		this.#connection?.abort();
		if (user === null) return;
		const left = await outbox.stored(user).catch(() => []);
		if (user !== this.#user) return;
		const known = new Set(this.items.map((i) => i.message.id));
		this.items = [...left.filter((m) => !known.has(m.id)).map((m) => new Outgoing(m, true)), ...this.items];
		void this.#work();
	}

	send(input: Pick<Message, 'scope' | 'text' | 'photos' | 'conversation' | 'thread_id'>): void {
		if (this.#user === null) return;
		const message: Message = {
			...input,
			id: crypto.randomUUID(),
			user: this.#user,
			created_at: Date.now(),
			delivered: false,
			refused: null
		};
		this.items.push(new Outgoing(message, false));
		// Kept and sent at the same time: whichever is quicker saves it if the app closes now.
		outbox
			.save(message)
			.then(outbox.sendInBackground)
			.catch(() => {});
		void this.#work();
	}

	/** Send a refused message again. */
	retry(item: Outgoing): void {
		item.state = 'sending';
		item.error = null;
		item.message.refused = null;
		outbox.save(item.message).catch(() => {});
		void this.#work();
	}

	discard(item: Outgoing): void {
		this.#remove(item);
	}

	/** Hear of each finished turn. Returns the way to stop. */
	onturn(listener: (turn: Turn, message: Message) => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	#next(): Outgoing | undefined {
		return this.items.find((i) => i.state !== 'refused');
	}

	#now(): void {
		this.#wait = FIRST_RETRY_MS;
		void this.#work();
	}

	async #work(): Promise<void> {
		if (this.#working) return;
		this.#working = true;
		clearTimeout(this.#retry);
		try {
			await outbox.alone(async () => {
				for (let item = this.#next(); item; item = this.#next()) await this.#deliver(item);
			}, 10_000);
			this.#wait = FIRST_RETRY_MS;
		} catch {
			for (const item of this.items) if (item.state === 'sending') item.state = 'waiting';
			this.#retry = setTimeout(() => this.#work(), this.#connection?.signal.aborted ? 0 : this.#wait);
			this.#wait = Math.min(this.#wait * 2, LAST_RETRY_MS);
			return;
		} finally {
			this.#working = false;
		}
		// one sent while the last was finishing
		if (this.#next()) void this.#work();
	}

	/** Follow one message to its outcome. Throws when the server can't be reached. */
	async #deliver(item: Outgoing): Promise<void> {
		const { message } = item;
		const connection = (this.#connection = new AbortController());
		if (item.unsure) {
			const turn = await this.#find(message);
			if (turn) this.#arrived(item, turn.thread_id);
			else message.delivered = false;
		}
		item.unsure = true;
		if (!message.delivered) {
			item.reply = '';
			try {
				for await (const event of sendTurn(message, connection.signal)) {
					this.#show(item, event);
					if (event.type === 'done') return this.#finish(item, event.turn);
				}
			} catch (err) {
				if (err instanceof Refused) {
					item.state = 'refused';
					item.error = message.refused = err.message;
					outbox.save(message).catch(() => {});
					return;
				}
				if (!message.delivered) throw err;
			}
		}
		// The server has it but the answer was cut off here: wait for it to finish.
		for (;;) {
			const turn = await this.#find(message);
			if (!turn) throw new Error('Not there');
			if (turn.status !== 'running') return this.#finish(item, turn);
			await new Promise((resolve) => setTimeout(resolve, 1500));
		}
	}

	async #find(message: Message): Promise<Turn | undefined> {
		const { turns } = await get<{ turns: Turn[] }>(`/api/agent/turns?scope=${message.scope}`);
		return turns.find((t) => t.client_id === message.id);
	}

	#arrived(item: Outgoing, threadId: number): void {
		const { message } = item;
		item.state = 'sending';
		message.delivered = true;
		message.thread_id = threadId;
		for (const { message: m } of this.items) if (m.conversation === message.conversation) m.thread_id ??= threadId;
		outbox.delivered(message, threadId).catch(() => {});
	}

	#show(item: Outgoing, event: AgentEvent): void {
		if (event.type === 'turn') this.#arrived(item, event.thread_id);
		else if (event.type === 'text') {
			item.reply += event.delta;
			item.tool = null;
		} else if (event.type === 'tool') item.tool = TOOL_LABEL[event.name] ?? 'Working';
		else if (event.type === 'changed') changes.changed();
		else if (event.type === 'error') item.error = event.message;
	}

	#finish(item: Outgoing, turn: Turn): void {
		if (turn.changes.length) haptic('success');
		for (const listener of this.#listeners) listener({ ...turn, error: item.error }, item.message);
		this.#remove(item);
		changes.changed();
	}

	#remove(item: Outgoing): void {
		this.items = this.items.filter((i) => i !== item);
		item.photoUrls.forEach((url) => URL.revokeObjectURL(url));
		outbox.forget(item.message.id).catch(() => {});
	}
}

export const messages = new Messages();
