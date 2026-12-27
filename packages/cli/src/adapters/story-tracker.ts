import type {
  ParsedStoryParameters,
  ReportedStory,
  ShownStory,
  StoryCaptureParameters,
  StoryDescription,
  StorySelection,
} from '@targus/core';

import type { RenderSignal, StoryEvent } from './channel-events.ts';

/** Storybook says `rendered` once the play function, if there is one, is done. */
export type StoryProgress = 'rendering' | 'playing' | 'rendered';

/** What the app has said about one story since it was last selected. */
interface StoryState {
  /** From `storyPrepared`, or from the decorator when Storybook sent none. */
  parameters?: ParsedStoryParameters;
  /** `withTargus` committed the story. */
  mounted: boolean;
  /** The first error of this render; a later event never replaces it (ADR 0004). */
  error: string | null;
  playing: boolean;
  signal: RenderSignal | null;
  /** The app is mounting it anew, so whatever Storybook says, it is not on screen yet. */
  remounting: boolean;
  /** Remote images that were not there when `withTargus` committed it. */
  missingImages: number;
  /** Storybook was told to remount it, and so renders it again when it is selected once more. */
  tornDown: boolean;
  /** Selected once more after that: React keeps it mounted, and `withTargus` does not say so again. */
  kept: boolean;
}

const freshState = (): StoryState => ({
  mounted: false,
  error: null,
  playing: false,
  signal: null,
  remounting: false,
  missingImages: 0,
  tornDown: false,
  kept: false,
});

/** What was said of a story before it was selected once more still holds. */
function carryOver(earlier: StoryState, state: StoryState): void {
  state.mounted ||= earlier.mounted;
  state.error = earlier.error ?? state.error;
  state.playing ||= earlier.playing;
  state.missingImages ||= earlier.missingImages;
}

/**
 * What one connected app shows, from its channel events (ADR 0057). It never waits and never
 * sends: the channel asks it after each event whether a selection has its answer.
 */
export class StoryTracker {
  /** Whether a `targus/` event was seen, so the app runs `withTargus`. */
  decorated = false;
  /** The story the app opened by itself at start-up, or null until it has. */
  opened: string | null = null;
  /** How often the app has said that it mounts a story anew. */
  remounts = 0;
  private readonly states = new Map<string, StoryState>();
  private readonly descriptions = new Map<string, StoryDescription>();
  /** Stories seen running a play function. */
  private readonly players = new Set<string>();
  /** Each story's state before its last selection, for one that was on screen already. */
  private readonly earlier = new Map<string, StoryState>();
  /** The story Storybook last switched to, and the one last said to be rendered. */
  private selected: string | null = null;
  private rendered: string | null = null;
  /** The story `select` last named, and whether the app has switched to it. */
  private wanted: string | null = null;
  private acknowledged = false;
  private pendingException: string | null = null;
  private erroredStory: string | null = null;

  /** Start afresh for a story about to be selected: its new render reports again. */
  select(storyId: string): void {
    const earlier = this.states.get(storyId);
    const fresh = freshState();
    if (earlier !== undefined) this.earlier.set(storyId, earlier);
    if (earlier?.parameters !== undefined) fresh.parameters = earlier.parameters;
    fresh.kept = earlier?.tornDown === true && this.selected === storyId;
    this.states.set(storyId, fresh);
    this.wanted = storyId;
    this.acknowledged = false;
  }

  /** The story Storybook last switched to. */
  get onScreen(): string | null {
    return this.selected;
  }

  /** Whether `storyId` has a play function, which it was seen running. */
  hasPlay(storyId: string): boolean {
    return this.players.has(storyId);
  }

  /** How far `storyId` has got. */
  progressOf(storyId: string): StoryProgress {
    if (this.hasSignal(storyId)) return 'rendered';
    return this.states.get(storyId)?.playing === true ? 'playing' : 'rendering';
  }

  /** What Storybook said of `storyId` when it prepared it, or null when it has not. */
  description(storyId: string): ReportedStory | null {
    const description = this.descriptions.get(storyId);
    return description === undefined ? null : { ...description, hasPlay: this.hasPlay(storyId) };
  }

  /** The parameters the app has reported for `storyId`, when they are valid. */
  parametersOf(storyId: string): StoryCaptureParameters | undefined {
    const parsed = this.states.get(storyId)?.parameters;
    return parsed?.ok === true ? parsed.parameters : undefined;
  }

  /** What `storyId`, on screen, has come to by now: an error, or it is rendered. */
  outcomeOf(storyId: string): StorySelection {
    const answer = this.answer(storyId);
    return answer?.kind === 'error' ? answer : this.renderedStory(storyId);
  }

  /** Start afresh for a story that Storybook will render again where it is. */
  rerender(storyId: string): void {
    const { parameters, missingImages, tornDown } = this.state(storyId);
    const known = { missingImages, tornDown, ...(parameters ? { parameters } : {}) };
    this.states.set(storyId, { ...freshState(), ...known });
  }

  /** The same for one that Storybook is told to remount. `keepsMount` is for its play function only. */
  remount(storyId: string, { keepsMount }: { readonly keepsMount: boolean }): void {
    const { mounted } = this.state(storyId);
    this.rerender(storyId);
    const state = this.state(storyId);
    state.tornDown = true;
    state.mounted = keepsMount && mounted;
  }

  /** Whether Storybook is done with rendering `storyId`, and the app with mounting it, or it failed. */
  isRendered(storyId: string): boolean {
    const state = this.states.get(storyId);
    if (state === undefined) return false;
    return state.error !== null || (state.signal !== null && !state.remounting);
  }

  /** How many remote images of `storyId` were missing when it was last waited for. */
  missingImages(storyId: string): number {
    return this.states.get(storyId)?.missingImages ?? 0;
  }

  /** The app has waited for the images of `storyId` again, laid out higher. */
  setMissingImages(storyId: string, count: number): void {
    this.state(storyId).missingImages = count;
  }

  /**
   * The outcome of selecting `storyId`, or undefined while it is open. `skip` answers first, so a
   * story that cannot render on a device can be skipped. A story with a play function mounts
   * before the function has finished, so it answers only on `storyRendered` (ADR 0047).
   */
  answer(storyId: string): StorySelection | undefined {
    const state = this.states.get(storyId);
    if (state === undefined) return undefined;
    const { parameters } = state;
    if (parameters?.ok === false) return { kind: 'error', message: parameters.message };
    if (parameters?.parameters.skip === true) return this.renderedStory(storyId);
    if (state.error !== null) return { kind: 'error', message: state.error };
    if (state.playing && state.signal === null) return undefined;
    return state.mounted ? this.renderedStory(storyId) : undefined;
  }

  /** `rendered`, with the parameters the app reported for the story, if any. */
  renderedStory(storyId: string): StorySelection {
    const parameters = this.parametersOf(storyId);
    return parameters === undefined ? { kind: 'rendered' } : { kind: 'rendered', parameters };
  }

  /** Whether Storybook said it rendered `storyId`, which it says before React has drawn it. */
  hasSignal(storyId: string): boolean {
    return (this.states.get(storyId)?.signal ?? null) !== null;
  }

  /** The story the app switched to by itself after it had switched to the selected one. */
  replacement(): string | null {
    return this.acknowledged && this.selected !== this.wanted ? this.selected : null;
  }

  /** What is on screen in place of, or is wrong with, the story a screenshot was taken of. */
  shown(storyId: string): ShownStory {
    const error = this.states.get(storyId)?.error ?? null;
    if (error !== null) return { kind: 'error', message: error };
    for (const other of [this.selected, this.rendered]) {
      if (other !== null && other !== storyId) return { kind: 'replaced', by: other };
    }
    return { kind: 'shown' };
  }

  observe(event: StoryEvent): void {
    switch (event.kind) {
      case 'opened':
        this.opened ??= event.storyId;
        break;
      case 'selected':
        this.selected = event.storyId;
        this.acknowledged ||= event.storyId === this.wanted;
        break;
      case 'prepared':
        this.state(event.storyId).parameters = event.parameters;
        this.descriptions.set(event.storyId, event.description);
        break;
      case 'signal':
        this.observeSignal(event.storyId, event.signal);
        break;
      case 'remounting':
        this.remounts += 1;
        this.rerender(event.storyId);
        this.state(event.storyId).remounting = true;
        break;
      case 'mounted':
      case 'crashed':
        this.observeDecorator(event);
        break;
      default:
        this.observeFailure(event);
    }
  }

  /**
   * `storyUnchanged` means no new render, so what the story said before still holds. So it does for a
   * story that Storybook had torn down and renders again: to React it is the one that is there.
   */
  private observeSignal(storyId: string, signal: RenderSignal): void {
    this.rendered = storyId;
    const state = this.state(storyId);
    const isThere = signal === 'unchanged' || state.kept;
    const earlier = isThere ? this.earlier.get(storyId) : undefined;
    if (earlier === undefined) {
      state.signal = signal;
      return;
    }
    carryOver(earlier, state);
    // A play function that is still running has not reached its `storyRendered` yet.
    const isRunning = signal === 'unchanged' && state.playing;
    state.signal ??= isRunning ? earlier.signal : signal;
  }

  private observeDecorator(event: Extract<StoryEvent, { kind: 'mounted' | 'crashed' }>): void {
    this.decorated = true;
    this.rendered = event.storyId;
    const state = this.state(event.storyId);
    state.parameters ??= event.parameters;
    state.remounting = false;
    if (event.kind === 'crashed') {
      this.fail(event.storyId, event.message);
      return;
    }
    state.mounted = true;
    state.missingImages = event.missingImages;
  }

  /**
   * Storybook sends an exception without its story. For a loader or a `beforeEach` the `errored`
   * phase that names the story comes right after it; for a play function, right before. A play
   * function that outlives its selection therefore fails its own story, not the next one.
   */
  private observeFailure(
    event: Extract<StoryEvent, { kind: 'phase' | 'threw' | 'playThrew' | 'missing' }>,
  ): void {
    if (event.kind === 'missing') {
      this.opened ??= event.storyId;
      this.fail(event.storyId, 'Storybook could not load the story: look for an error in its file');
    } else if (event.kind === 'threw') {
      this.pendingException = event.message;
    } else if (event.kind === 'playThrew') {
      this.fail(this.erroredStory ?? this.wanted, `play function: ${event.message}`);
    } else if (event.phase === 'playing') {
      this.players.add(event.storyId);
      this.state(event.storyId).playing = true;
    } else if (event.phase === 'errored') {
      this.erroredStory = event.storyId;
      if (this.pendingException !== null) this.fail(event.storyId, this.pendingException);
      this.pendingException = null;
    }
  }

  private fail(storyId: string | null, message: string): void {
    if (storyId !== null) this.state(storyId).error ??= message;
  }

  private state(storyId: string): StoryState {
    const known = this.states.get(storyId);
    if (known !== undefined) return known;
    const fresh = freshState();
    this.states.set(storyId, fresh);
    return fresh;
  }
}
