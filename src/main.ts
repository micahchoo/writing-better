// Writing Better: an editor's notes on a paragraph (ADR 0003 in the bank).
//
// A command reads the editor and hands the paragraph to `coachParagraph`; the
// Coaching goes to plugin data keyed by path, the panel lists it and the
// editor marks its Quotes. The note's text is never written.

import { FileSystemAdapter, Keymap, MarkdownView, Plugin, TFile, TFolder, requestUrl } from 'obsidian';
import type { Editor, TAbstractFile, WorkspaceLeaf } from 'obsidian';
import type { Card, Family } from './cards';
import { coachParagraph } from './coach';
import type { CoachData, CoachPorts, Stage } from './coach';
import { withBefore } from './before';
import { Elsewhere, placeIn } from './elsewhere';
import { cardFinder } from './finder';
import { HeldKey } from './held-key';
import { highlightExtension } from './highlight';
import { anchor, anchorsOf, paragraphHolding, wholeParagraph } from './locate';
import { hash, removalKey } from './merge';
import { describeSkipped, openingOf, partsNow, pieceOf } from './piece';
import type { Piece } from './piece';
import { NoReading, NotWhole, heardKey, outlineOf, requestsFor, requestsOf } from './outline';
import type { Heard } from './outline';
import { Saved, newComputer } from './saved';
import type { Trouble } from './saved';
import { Changed, Stopped, TextChanged, chatJson, checkServer, explainError } from './llm';
import type { Fetcher, LlmConfig } from './llm';
import type { ArgumentState } from './argument';
import { ANSWER_TOKENS, MOST_WORDS, OBJECTION_SCHEMA, aboutOf, answerOf, requestFor, rootOf } from './objection';
import type { Asked, Verdict } from './objection';
import { coachingAt, marksFor, placesShown, stepTo } from './marks';
import type { Whole } from './marks';
import { oldDownload, oldDownloadText } from './old-download';
import type { OldDownload } from './old-download';
import { paragraphAt, paragraphs } from './paragraphs';
import { isFromOther, paragraphNow, twinAt } from './same-text';
import { newTally, sweep } from './sweep';
import type { Skip, Tally } from './sweep';
import { Turns } from './turns';
import type { Paragraph } from './paragraphs';
import { sentIn } from './without-comments';
import type { Sent } from './without-comments';
import { DEFAULT_SETTINGS, WritingBetterSettingTab } from './settings';
import type { WritingBetterSettings } from './settings';
import { codeOfCards, describeChecks, ownCardsIn } from './own-cards';
import type { Check, OwnCard, OwnCards } from './own-cards';
import { notify } from './notices';
import { SentText } from './sent-text';
import type { ToSend } from './sent-text';
import { adoptMoved, beforeMoves, clearDone, coachingsFor, coachingsShown, describeReturn, dismiss, dismissReading, followMoves, forgetBefore, forgetTraces, howItWent, isFresh, isWithdrawn, joinCopies, lastRemoval, lastUndone, leftBehind, notesFor, objectionTo, putCoaching, putObjection, putReading, redoReplacement, removeObjection, removePath, renameFolder, renamePath, restorePath, shorten, tracesFound, undoRemoval } from './store';
import type { Rewritten } from './traces';
import type { NoteStore, Removal, StoredNote } from './store';
import { NotesView, VIEW_TYPE } from './view';
import { notCoached, notSent, unclearText } from './unclear-text';
import type { CardsLine, PieceOffer, Problem, RunState } from './view';
import cardsJson from '../data/cards.json';
import cuesJson from '../data/cues.json';
import familiesJson from '../data/families.json';

const NEW_WORDS = 'the text was changed after you asked. What is new was not sent. Ask again to have it read.';
const WORDS_WAITED = 'the text was changed while your words waited. Nothing was sent.';
const CHANGED = 'the server address, the model or the API key was changed. Nothing more goes to the old one.';
const NOT_SENT = 'Not sent: the server or the model is not ready. See the top of the panel.';
const ANSWERED: Record<Verdict, string> = { stands: 'The model keeps the note.', withdrawn: 'The model took the note back.', open: 'The model did not decide on the note.' };
const WORDS_GONE = 'The words of this note are not in the text any more, so nothing can be sent.';
const NOTE_GONE = 'This note is not here any more, so nothing can be sent.';
const NOT_READY = 'This note is still opening. Try again in a moment.';
const NOT_WHOLE = 'The model could not show that it got all of the text, so nothing is shown. Some servers cut a long text without a word. Give the model a context of 4096 tokens or more (in Ollama: Settings, Context length), or choose a larger model.';
const NO_READING = 'The model got all of the text, but for most parts it gave no usable line, or one line for many parts. So nothing is shown. Choose a larger model.';
const BUSY = 'The coach is still at work. Meanwhile you can ask for one paragraph, or answer a note. For more than that, wait for it to finish, or stop it.';
const HERE_NOW = 'The coach is at this paragraph now.';
const HERE_NEXT = 'This paragraph is in line already.';
/** A paragraph with a key pressed in it so lately is still being written. */
const TYPING_MS = 5000;
const PAUSE_LOOK_MS = 250;
/** A run waits so long for a writer who does not pause, in all. */
const MOST_WAIT_MS = 120_000;
/** So many paragraphs are named in one line of the head, which stays in view. More would cover the notes. */
const NAMED = 3;
const named = (names: string[], glue: string) => `${names.slice(0, NAMED).join(glue)}${names.length > NAMED ? ` and ${names.length - NAMED} more` : ''}`;
const SECRET = 'writing-better-api-key';
/** Kept on this computer only: its name, and the files it wrote its notes to. */
const COMPUTER = 'writing-better-computer';
const FILES = 'writing-better-files';
/** On this computer: the writer chose to keep the old download. */
const KEEP_OLD = 'writing-better-keep-download';
/** Damaged files the writer has not said "Got it" to. */
const DAMAGED = 'writing-better-damaged';
/** Obsidian does not say when a sync tool brings a file with an older date than the last save. So the plugin looks by itself. */
const LOOK_MS = 30_000;
const NOTICE_MS = 20_000;
/** So many states of notes are kept in memory, to know which paragraphs stood in one note together. */
const MOST_SEEN = 50;
/** A paragraph shorter than this is not worth a model call when coaching a whole note. */
const MIN_WORDS = 12;
const isLong = (s: string) => s.split(/\s+/).length >= MIN_WORDS;
/** A piece shorter than this has no whole that its paragraphs do not show. */
const LEAST_PIECE = 150;
/** The most that is read as one piece, as `costOf` counts: about 10,000 words of English. Longer, one line for each part says too little of it. */
const MOST_COST = 17_000;
/** After the last key, the words of a long note are counted again. */
const RECOUNT_MS = 500;
/** One request about a whole piece holds more than one about a paragraph. A slow computer needs minutes for it. */
const PIECE_TIMEOUT_MS = 300_000;
/** A file deleted and one created within this time can be one file, moved outside Obsidian. */
const MOVE_MS = 10_000;
/** How long to wait for an editor to hold the text of its own file. */
const OPENING_MS = 3000;
/** Text as it is compared between the disk and a view: Obsidian drops the byte order mark and may change line ends. */
const plain = (s: string) => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

const fetcher: Fetcher = async (url, init) => {
  const body = init.method === 'GET' ? undefined : init.body;
  const res = await requestUrl({ url, method: init.method, headers: init.headers, body, throw: false });
  return { status: res.status, text: res.text };
};

/** Null as soon as the signal says so. */
const aborted = (signal: AbortSignal) => new Promise<null>((done) => signal.addEventListener('abort', () => done(null), { once: true }));

const STAGE_TEXT: Record<Stage, string> = { reading: 'reading', 'writing note': 'writing a note', 'checking cards': 'checking your cards' };
/** What 0.5.0 on another computer shows for a reading. Without `emptied` it would add "Reads well". */
const FOR_OLDER = { sayback: 'A reading of the whole piece. Version 0.6.0 of Writing Better shows it.', emptied: true };
/** Why a paragraph is not coached. */
const reasonOf = ({ paragraph, unclear }: Sent) => unclear ?? (paragraph ? 'short' : 'comment');
/** A sync can delete a file and bring it back, and then it is another object. */
const isSameFile = (a: TFile | null | undefined, b: TFile) => a?.path === b.path;
/** The words of a server do not always end like a sentence. */
const closed = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const counted = (n: number, one: string) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`;

/** Why this text cannot be read as one piece, or null. */
function refusal(piece: Piece): string | null {
  if (piece.words < LEAST_PIECE || piece.units.length < 3) return `This note has ${counted(piece.words, 'word')} of prose. To read it as a whole piece, it needs at least ${LEAST_PIECE}, in three parts or more.${piece.unclear.length ? ` ${unclearText(piece.unclear)}` : ''}`;
  if (piece.cost <= MOST_COST) return null;
  const most = Math.max(500, Math.floor((piece.words * MOST_COST) / piece.cost / 500) * 500);
  return `This note is too long to read as one piece. It has ${counted(piece.words, 'word')}, and the most is about ${counted(most, 'word')}. Put a part of it in a note of its own, and read that.`;
}

function timeLeft(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return ms < 50_000 ? 'Less than a minute left.' : `About ${counted(Math.max(1, minutes), 'minute')} left.`;
}

/** What the writer typed against a note, and where that note was seen last. */
interface Typed {
  words: string;
  isOpen: boolean;
  says: string;
  note?: StoredNote;
  file?: TFile;
  /** How the note went. Kept, for the store forgets old removals. */
  went?: Removal['how'];
}

/** What `run` does while the server is there, and what it came to. */
interface Job {
  file: TFile;
  total: number;
  /** The writer asked for this one thing, so it goes before the next request of a long run. */
  isAsked?: true;
  /** What it is about, for the line that says what is next. */
  name?: string;
  /** What goes to the server during a long run, said while it goes. */
  sends?: () => string;
  /** Paragraphs can be left when it ends. */
  isWholeNote?: true;
  /** It came to its end, and what was asked for was not done. */
  isInVain?: () => boolean;
  /** Does the same again on the text as it is then. For when a model had to be chosen first. Null: the writer saw where the words go, and that is another place then. */
  again: (() => Promise<void>) | null;
  /** The note that the writer argues with. */
  about?: string;
  work: (cfg: LlmConfig, signal: AbortSignal) => Promise<void>;
  /** `ending` is empty when nothing stopped it. */
  sum: (ending: string) => string;
}

/** A job that is not over. */
interface Work {
  job: Job;
  stopper: AbortController;
  /** The settings at the press. */
  to: LlmConfig;
  /** With what it sends its text. */
  cfg: LlmConfig | null;
  /** It has its turn. */
  isOn: boolean;
  text: string;
  done: number;
  /** The paragraph that the coach is at, or that was asked for, as it stood then. */
  at: string | null;
  /** A long run was under way when it was asked for, or came after it. */
  isBeside: boolean;
  /** For how long it had the turn, without what the writer asked for meanwhile. */
  spent: number;
}

/**
 * What the view last loaded from or saved to its file; null while it loads.
 * Obsidian does not document `lastSavedData`. If it goes, `data` serves: that
 * one follows the typing, so notes then wait for the save after each edit.
 */
function onDisk(view: MarkdownView): string | null {
  const { lastSavedData } = view as MarkdownView & { lastSavedData?: string | null };
  return lastSavedData === undefined ? view.data : lastSavedData;
}

export default class WritingBetterPlugin extends Plugin {
  override settings: WritingBetterSettings = { ...DEFAULT_SETTINGS };
  private saved!: Saved;
  private isReady = false;
  private settling: 'no' | 'yes' | 'again' = 'no';
  private tab: WritingBetterSettingTab | null = null;
  private data!: CoachData;
  private refreshMarks: () => void = () => {};
  private runState: RunState = { running: false, text: '', done: 0, total: 0, more: '', left: '', next: '', beside: '', hasLeft: false };
  /** What is not over yet, in the order of the presses. */
  private works: Work[] = [];
  private turns = new Turns();
  /** The paragraphs of notes that were coached in this session, each set as they stood at one moment, the newest at the end. */
  private together: Set<string>[] = [];
  /** What the last work on each note came to, the newest at the end: the writer can come back to a note later. */
  private results: { file: TFile; text: string; hasLeft: boolean }[] = [];
  /** What was asked for beside other work and went wrong, until it is asked for again. */
  private troubles: { file: TFile; key: string; paragraph: string | null; name: string; text: string; isSeen: boolean }[] = [];
  /** The editor in which the writer typed last. A note can be open in two panes. */
  private typed: { editor: Editor | null; file: TFile | null; at: number } = { editor: null, file: null, at: 0 };
  /** The last time that a Coaching was named after. */
  private lastMade = 0;
  private sentText: SentText | null = null;
  /** What is missing before coaching can work: the server, or a model on it. */
  private missing: Problem | null = null;
  /** The newest check of the server, and how to leave it for a newer one. */
  private newest: Promise<LlmConfig | null> = Promise.resolve(null);
  private checking: AbortController | null = null;
  /** The coaching that could not start for want of a model. It goes on when the writer takes one. */
  private waiting: { file: TFile; again: () => Promise<void> } | null = null;
  /** What the model understood of parts, in this session. After a stop or an edit, only the other parts are read. */
  private heard = { by: '', parts: new Map<string, Heard>() };
  /** The text that was last looked at as a piece. */
  private piece: { path: string; text: string; piece: Piece } | null = null;
  private recount = 0;
  /** What the writer typed against notes and is not answered yet, by `rootOf`. In memory only: it is nobody's until it is sent. */
  private arguments = new Map<string, Typed>();
  /** The writer's own cards as the panel tells of them. Null: their note is not here, or is not read yet. */
  private ownCards: OwnCards | null = null;
  /** What the open field says about what goes, and for which text. */
  private offers = new Map<string, { text: string; line: string }>();
  /** The size of the download that 0.4.0 needed; 0 when there is none. */
  old: OldDownload | null = null;
  /** The note selected in the panel. */
  private activeNote: string | null = null;
  /** The file the panel follows: the last Markdown file that was active. */
  private followed: TFile | null = null;
  /** The followed file's text while no editor has it open. */
  private closed: { file: TFile; text: string } | null = null;
  /** With what each view was last seen to hold its own file: that file, its text on the disk, the text in the editor. */
  private proven = new WeakMap<MarkdownView, { file: TFile; data: string; text: string }>();
  /** Files created in the last seconds. */
  private created: { file: TFile; at: number }[] = [];
  /** The file whose text is awaited for the panel. */
  private reading: TFile | null = null;
  /** Where the writer rewrote words for a note of a Family that the followed note has too. */
  private elsewhere = new Elsewhere({
    store: () => this.store,
    read: async (path) => {
      const file = this.app.vault.getFileByPath(path);
      return file && this.app.vault.cachedRead(file).catch(() => null);
    },
    onFound: () => this.renderPanels(),
  });
  /** The panel offers to undo a removal made after this. An older one is in the More menu. */
  private offerUndoAfter = Date.now();

  override async onload(): Promise<void> {
    await this.loadSaved();
    const cards = cardsJson as Card[];
    this.data = { find: cardFinder(cards, cuesJson), cards: new Map(cards.map((c) => [c.id, c])), families: familiesJson as Family[] };

    this.registerView(VIEW_TYPE, (leaf) => new NotesView(leaf, {
      current: () => this.current(),
      run: () => this.runState,
      problems: () => [...this.saved.troubles.map((t) => problemOf(t, this.saved.troubles)), this.missing, this.oldProblem()].filter((p): p is Problem => p !== null),
      active: () => this.activeNote,
      familyName: (id) => familyName(id),
      coachParagraph: () => void this.coachAtCursor(),
      coachNote: () => void this.coachWholeNote(),
      pieceOffer: () => this.pieceOffer(),
      readPiece: () => void this.readWholePiece(),
      cards: () => this.cardsLine(),
      openCards: () => void this.openCards(),
      stopCards: () => void this.stopCards(),
      showSent: () => void this.showSent(),
      dismissReading: (key) => void this.change((path, text) => dismissReading(this.store, path, key, text, Date.now())),
      revealPart: (reading, part) => void this.revealPart(reading, part),
      forgetBefore: (key) => void this.change((path) => forgetBefore(this.store, path, key)),
      askAgain: (paragraph) => void this.askAgain(paragraph),
      stop: () => this.stop(),
      stopArgument: (root) => this.works.find((w) => w.job.about === root)?.stopper.abort(),
      coachLeft: () => void this.coachLeft(),
      turnOf: (paragraph, now) => this.turnOf(paragraph, now),
      clearDone: () => void this.clearDone(),
      recheck: () => void this.recheck(),
      useModel: (name) => void this.useModel(name),
      openOld: () => this.openOld(),
      keepOld: () => this.keepOld(),
      look: () => void this.saved.look(),
      hideTrouble: (path) => this.saved.dismissTrouble(path),
      reveal: (n, place) => void this.reveal(n, place),
      elsewhere: (family) => this.elsewhere.of(family),
      openRewritten: (r, e) => void this.openRewritten(r, e),
      select: (id) => this.select(id),
      dismiss: (id) => void this.dismiss(id),
      isOff: (id) => isWithdrawn(this.store, id),
      argument: (n) => this.argumentOn(n),
      typeWords: (root, words) => this.setArgument(root, { words, says: '' }),
      leftWords: () => this.leftWords(),
      dropWords: (root) => {
        this.arguments.delete(root);
        this.renderPanels();
      },
      openArgument: (root, isOpen) => {
        this.offers.delete(root);
        const last = objectionTo(this.store, root)?.words ?? '';
        this.setArgument(root, { isOpen, says: '', ...(isOpen && !this.arguments.get(root)?.words ? { words: last } : {}) });
      },
      argue: (id) => void this.argue(id),
      removeArgument: (id) => void this.removeArgument(id),
      removal: () => this.removal(),
      offersUndo: () => this.offersUndo(),
      undo: () => void this.undo(),
      hideUndo: () => this.hideUndo(),
      newer: () => this.followed && lastUndone(this.store, this.followed.path),
      takeNewer: () => void this.takeNewer(),
    }));
    const marks = highlightExtension({
      coachingsOf: (path) => coachingsFor(this.store, path),
      isOff: (id) => isWithdrawn(this.store, id),
      active: () => this.activeNote,
      pick: (path, id) => this.pick(path, id),
      cursor: (path, offset) => this.cursorMoved(path, offset),
    });
    this.refreshMarks = marks.refresh;
    this.registerEditorExtension(marks.extension);

    const once = this.guardHeldKeys();
    this.addRibbonIcon('message-square-text', 'Open writing notes', once(() => void this.openPanel()));
    this.addCommand({ id: 'coach-paragraph', name: 'Coach this paragraph', editorCallback: once(() => void this.coachAtCursor()) });
    this.addCommand({ id: 'coach-note', name: 'Coach this note', editorCallback: once(() => void this.coachWholeNote()) });
    this.addCommand({ id: 'read-piece', name: 'Read the whole piece (sends all its text to the model)', editorCallback: once(() => void this.readWholePiece()) });
    this.addCommand({ id: 'use-cards', name: 'Use this note for my craft cards', editorCheckCallback: (checking, _editor, { file }) => {
      if (!file || file.path === this.settings.cardsPath) return false;
      if (!checking) once(() => void this.useCards(file))();
      return true;
    } });
    this.addCommand({ id: 'stop-cards', name: 'Stop using my craft cards', checkCallback: (checking) => {
      if (!this.settings.cardsPath) return false;
      if (!checking) once(() => void this.stopCards())();
      return true;
    } });
    this.addCommand({ id: 'next-note', name: 'Go to the next writing note', editorCallback: once((editor: Editor) => this.step(editor, 1)) });
    this.addCommand({ id: 'previous-note', name: 'Go to the previous writing note', editorCallback: once((editor: Editor) => this.step(editor, -1)) });
    this.addCommand({ id: 'stop', name: 'Stop coaching', checkCallback: (checking) => {
      if (!this.runState.running) return false;
      if (!checking) once(() => this.stop())();
      return true;
    } });
    this.addCommand({ id: 'undo-removal', name: 'Bring back the last removed notes', checkCallback: (checking) => {
      if (!this.removal()) return false;
      if (!checking) once(() => void this.undo())();
      return true;
    } });
    this.addCommand({ id: 'open-panel', name: 'Open writing notes', callback: once(() => void this.openPanel()) });
    this.registerEvent(this.app.workspace.on('editor-menu', (menu) => {
      menu.addItem((i) => i.setTitle('Coach this paragraph').setIcon('message-square-text').setSection('writing-better').onClick(once(() => void this.coachAtCursor())));
      menu.addItem((i) => i.setTitle('Coach this note').setIcon('messages-square').setSection('writing-better').onClick(once(() => void this.coachWholeNote())));
      menu.addItem((i) => i.setTitle('Read the whole piece (sends all its text to the model)').setIcon('book-open').setSection('writing-better').onClick(once(() => void this.readWholePiece())));
    }));

    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.follow()));
    this.registerEvent(this.app.workspace.on('editor-change', (editor, { file }) => {
      // In a second pane of the same note Obsidian changes the text too, and tells of it here. The writer is in the one with the focus.
      const isOther = !editor.hasFocus() && file !== null && isSameFile(this.typed.file, file) && Date.now() - this.typed.at < TYPING_MS;
      this.typed = { editor: isOther ? this.typed.editor : editor, file, at: Date.now() };
      this.renderPanels();
    }));
    this.registerEvent(this.app.vault.on('rename', (file, old) => {
      this.renamed(file, old);
      if (this.settings.cardsPath === old && file instanceof TFile) void this.setCards(file.path);
      this.elsewhere.changed();
      void this.restore(file);
    }));
    this.registerEvent(this.app.vault.on('delete', (file) => {
      if (file === this.followed) this.followed = null;
      // Another file can get this name.
      this.results = this.results.filter((r) => r.file.path !== file.path);
      this.troubles = this.troubles.filter((t) => t.file.path !== file.path);
      if (file.path === this.settings.cardsPath) void this.lookAtCards();
      void this.update(removePath(this.store, file.path, Date.now()));
      this.elsewhere.changed();
      this.follow();
      void this.followMoves().then(() => this.settle());
    }));
    this.registerEvent(this.app.vault.on('modify', (file) => {
      if (file === this.closed?.file) this.closed = null;
      if (file.path === this.settings.cardsPath) void this.lookAtCards();
      if (file === this.reading) this.reading = null;
      if (file === this.followed) this.renderPanels();
      else this.elsewhere.changed();
      void this.restore(file);
      // Two files that changed names on another computer come as two changed texts.
      if ([...leftBehind(this.store).values()].some((paths) => paths.includes(file.path))) void this.settle();
    }));
    this.tab = new WritingBetterSettingTab(this.app, this);
    this.addSettingTab(this.tab);
    this.registerInterval(window.setInterval(() => void this.saved.look(), LOOK_MS));
    this.registerDomEvent(window, 'focus', () => {
      void this.saved.look();
      // The person can have deleted it in the meantime.
      if (this.old) void this.lookForOld();
    });
    this.app.workspace.onLayoutReady(() => {
      this.isReady = true;
      void this.lookForOld();
      void this.lookAtCards();
      this.follow();
      // Before the layout is ready, Obsidian says "create" for every file in the vault.
      this.registerEvent(this.app.vault.on('create', (file) => {
        void this.restore(file);
        this.elsewhere.changed();
        if (file.path === this.settings.cardsPath) void this.lookAtCards();
        if (!(file instanceof TFile) || file.extension !== 'md') return;
        this.created = [...this.created.filter((c) => Date.now() - c.at < MOVE_MS), { file, at: Date.now() }];
        void this.followMoves().then(() => this.settle());
      }));
      void this.settle();
    });
  }

  /**
   * One press of a key does one act, in each window. What is given back wraps
   * an act that begins outside the panel, where the guard cannot see it.
   */
  private guardHeldKeys(): <A extends unknown[]>(act: (...args: A) => void) => (...args: A) => void {
    const keys = new HeldKey((el) => el.closest('.wb-panel') !== null || (this.sentText?.modalEl.contains(el) ?? false));
    const watch = (win: Window) => {
      this.registerDomEvent(win, 'keydown', (e) => keys.down(e), { capture: true });
      this.registerDomEvent(win, 'keyup', (e) => keys.up(e), { capture: true });
    };
    const windows = new Set<Window>([window]);
    this.app.workspace.iterateAllLeaves((leaf) => { windows.add(leaf.getContainer().win); });
    windows.forEach(watch);
    this.registerEvent(this.app.workspace.on('window-open', (_, win) => watch(win)));
    return (act) => (...args) => {
      keys.acts();
      act(...args);
    };
  }

  // ---------------------------------------------------------------------------
  // Persistence

  /** Damaged files that a notice was shown for since the start. */
  private told = new Set<string>();

  private get store(): NoteStore {
    return this.saved.store;
  }

  private async loadSaved(): Promise<void> {
    const known: unknown = this.app.loadLocalStorage(COMPUTER);
    const computer = typeof known === 'string' && /^[0-9a-z]{6,}$/.test(known) ? known : newComputer();
    const remember = (name: string, files: string[]) => {
      this.app.saveLocalStorage(COMPUTER, name);
      this.app.saveLocalStorage(FILES, files);
    };
    if (computer !== known) remember(computer, []);
    const files: unknown = this.app.loadLocalStorage(FILES);
    const disk = this.app.vault.adapter;
    this.saved = new Saved({
      disk,
      dir: this.dir(),
      computer,
      files: Array.isArray(files) ? files.filter((f) => typeof f === 'string') : [],
      onFiles: remember,
      saveData: (data) => this.saveData(data),
      onOutside: () => this.changedOutside(),
      onTrouble: () => this.showTrouble(),
    });
    const damaged = (this.app.loadLocalStorage(DAMAGED) ?? []) as Trouble[];
    for (const t of damaged) if (await disk.exists(t.path)) this.saved.troubles.push(t);
    this.register(() => this.saved.close());
    this.register(() => this.elsewhere.close());
    this.register(() => this.stop());
    await this.saved.open();
    this.readSettings();
    this.showTrouble();
  }

  /** The settings as the person last had them before a change. */
  private shown: WritingBetterSettings = DEFAULT_SETTINGS;

  private readSettings(): void {
    // A file that was edited by hand can hold anything. What is no text is not used, and stays in the file.
    const texts = Object.fromEntries(Object.entries(this.saved.settings).filter(([, value]) => typeof value === 'string'));
    this.settings = { ...DEFAULT_SETTINGS, ...texts, apiKey: this.app.secretStorage.getSecret(SECRET) ?? '' };
    this.shown = { ...this.settings };
  }

  /** Obsidian calls this when data.json was written outside Obsidian. */
  override onExternalSettingsChange(): Promise<void> {
    return this.saved.look();
  }

  /** Another computer's notes or settings are in. */
  private changedOutside(): void {
    const { baseUrl, model, cardsPath } = this.settings;
    this.readSettings();
    if (cardsPath !== this.settings.cardsPath) {
      this.tab?.update();
      void this.lookAtCards();
    }
    this.endIfChanged();
    if (baseUrl !== this.settings.baseUrl || model !== this.settings.model) {
      this.tab?.update();
      void this.recheck();
    }
    this.refreshMarks();
    this.renderPanels();
    void this.settle();
  }

  private showTrouble(): void {
    const damaged = this.saved.troubles.filter((t) => t.kind === 'damaged');
    for (const t of damaged) {
      if (this.told.has(t.path)) continue;
      this.told.add(t.path);
      // It lies over the panel, so it goes by itself. The row in the panel stays, and the notice comes again at the next start.
      notify(`Writing Better: ${problemOf(t, damaged).detail}`, NOTICE_MS);
    }
    this.app.saveLocalStorage(DAMAGED, damaged.length ? damaged : null);
    this.renderPanels();
  }

  async saveSettings(): Promise<void> {
    this.endIfChanged();
    const { apiKey, ...settings } = this.settings;
    this.app.secretStorage.setSecret(SECRET, apiKey);
    // Only what the person changed. A default that nobody chose, or a value from before another computer's came in, must not win.
    const before: Record<string, unknown> = { ...this.shown };
    this.shown = { ...this.settings };
    this.saved.updateSettings(Object.fromEntries(Object.entries(settings).filter(([key, value]) => before[key] !== value)));
    await this.saved.flush();
    void this.recheck();
  }

  private readonly exists = (path: string) => this.app.vault.getFileByPath(path) !== null;

  private async update(next: NoteStore): Promise<void> {
    if (next === this.store) return;
    this.saved.update(beforeMoves(next, this.exists));
    this.refreshMarks();
    this.renderPanels();
    await this.saved.flush();
  }

  /**
   * Bring the notes to where their files are now. Another computer can have
   * notes for the old name of a file, or can have deleted what is still here.
   */
  private async settle(): Promise<void> {
    // Until the layout is ready the vault can seem to have no files. One round at a time: each `await` below can end in another.
    if (this.settling !== 'no') this.settling = 'again';
    if (!this.isReady || this.settling !== 'no') return;
    this.settling = 'yes';
    try {
      for (const path of Object.keys(this.store.deleted)) await this.restore(this.app.vault.getAbstractFileByPath(path));
      for (const [from, paths] of leftBehind(this.store)) {
        const texts = new Map<string, string>();
        for (const path of new Set([from, ...paths])) {
          const file = this.app.vault.getFileByPath(path);
          const text = file && await this.app.vault.read(file).catch(() => null);
          if (typeof text === 'string') texts.set(path, text);
        }
        await this.update(followMoves(this.store, from, texts));
      }
      await this.update(joinCopies(this.store));
      await this.update(tracesFound(this.store, this.exists));
    } finally {
      const again = (this.settling as string) === 'again';
      this.settling = 'no';
      if (again) void this.settle();
    }
  }

  /** The folder that was renamed last. Obsidian tells of the folder first, then of each file in it. */
  private folder: { from: string; to: string; told: Set<string> } | null = null;

  private renamed(file: TAbstractFile, old: string): void {
    const { folder } = this;
    if (folder && old.startsWith(`${folder.from}/`) && file.path === folder.to + old.slice(folder.from.length) && !folder.told.has(old)) {
      // Later, a new file can have this name and go the same way.
      folder.told.add(old);
      if (!coachingsFor(this.store, file.path).length) return;
      this.refreshMarks();
      this.renderPanels();
    } else if (file instanceof TFolder) {
      this.folder = { from: old, to: file.path, told: new Set() };
      void this.update(renameFolder(this.store, old, file.path, (was, is) => this.exists(is) || this.exists(was)));
    } else if (old.endsWith('.md') || file.path.endsWith('.md')) void this.update(renamePath(this.store, old, file.path));
  }

  /** Give a file that came back after a deletion the notes it had. */
  private async restore(file: TAbstractFile | null): Promise<void> {
    if (!(file instanceof TFile) || !this.store.deleted[file.path]) return;
    // From the disk: an editor that is opening this file can still hold the text of the note before it.
    const text = await this.app.vault.read(file).catch(() => null);
    if (text !== null) await this.update(restorePath(this.store, file.path, text));
  }

  /** A file moved outside Obsidian is seen as one deleted and one created, in either order. */
  private async followMoves(): Promise<void> {
    const now = Date.now();
    const gone = Object.entries(this.store.deleted).filter(([, d]) => now - d.at < MOVE_MS).map(([path]) => path);
    if (!gone.length) return;
    for (const { file, at } of this.created) {
      if (now - at >= MOVE_MS || coachingsFor(this.store, file.path).length) continue;
      const text = await this.app.vault.read(file).catch(() => null);
      if (text === null) continue;
      for (const path of gone) if (path !== file.path && !this.app.vault.getFileByPath(path)) await this.update(adoptMoved(this.store, path, file.path, text, this.exists));
    }
  }

  // ---------------------------------------------------------------------------
  // What is missing before coaching can work

  /** The plugin's own folder. */
  private dir(): string {
    return this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
  }

  /** Where versions before 0.5.0 put the embedding model. */
  oldFolder(): string {
    return `${this.dir()}/model`;
  }

  private llmConfig(): LlmConfig {
    return { baseUrl: this.settings.baseUrl, model: this.settings.model, fetcher, apiKey: this.settings.apiKey };
  }

  /** Check the server and its model. Gives what to coach with, or null when it cannot. */
  private recheck(): Promise<LlmConfig | null> {
    // The settings can change while a slow server is asked. Who waits for the old check gets this one.
    this.checking?.abort();
    this.checking = new AbortController();
    return this.newest = this.check(this.llmConfig(), this.checking.signal);
  }

  private async check(cfg: LlmConfig, isOld: AbortSignal): Promise<LlmConfig | null> {
    const check = await Promise.race([checkServer(cfg), aborted(isOld)]);
    if (!check || isOld.aborted) return this.newest;
    this.missing = check.ok ? null : { label: 'Language model', detail: check.problem, action: check.choices ? 'choose' : 'recheck', choices: check.choices };
    if (check.ok) this.waiting = null;
    this.renderPanels();
    return check.ok ? cfg : null;
  }

  private async useModel(name: string): Promise<void> {
    const { waiting } = this;
    this.waiting = null;
    this.settings.model = name;
    await this.saveSettings();
    this.tab?.update();
    if (waiting && waiting.file === this.followed) await waiting.again();
  }

  private async lookForOld(): Promise<void> {
    const before = JSON.stringify(this.old);
    this.old = await oldDownload(this.app.vault.adapter, this.oldFolder()).catch(() => null);
    if (before === JSON.stringify(this.old)) return;
    this.renderPanels();
    this.tab?.update();
  }

  private oldProblem(): Problem | null {
    if (!this.old || this.app.loadLocalStorage(KEEP_OLD)) return null;
    return {
      label: 'Old download',
      detail: oldDownloadText(this.old, this.oldFolder()),
      action: 'old',
    };
  }

  private keepOld(): void {
    this.app.saveLocalStorage(KEEP_OLD, true);
    this.renderPanels();
  }

  /** In the file manager of the person's system. */
  openOld(): void {
    const { adapter } = this.app.vault;
    if (adapter instanceof FileSystemAdapter) window.open(adapter.getFilePath(this.oldFolder()));
  }

  // ---------------------------------------------------------------------------
  // Coaching

  private ports(cfg: LlmConfig, signal: AbortSignal, isAsked = false): CoachPorts {
    return {
      chat: async (make) => {
        const send = async () => {
          const { messages, schema, maxTokens } = await make();
          if (!this.isStill(cfg)) throw new Changed(CHANGED);
          return chatJson(cfg, messages, schema, maxTokens, signal);
        };
        // What was asked for has the turn to its end.
        return isAsked ? send() : this.turns.run(send, signal);
      },
    };
  }

  /** Are these the server, the model and the key in the settings now? */
  private isStill(cfg: LlmConfig): boolean {
    const { baseUrl, model, apiKey } = this.settings;
    return cfg.baseUrl === baseUrl && cfg.model === model && cfg.apiKey === apiKey;
  }

  /** Text goes only where the settings say, so work for another place ends at once. So does what waits in line: the panel named the old place when it was asked for. */
  private endIfChanged(): void {
    for (const w of this.works) if (!this.isStill(w.cfg ?? w.to) && (w.cfg || w.isBeside || !w.isOn)) w.stopper.abort(new Changed(CHANGED));
  }

  /** The editor the owner is looking at, read before anything opens. */
  private editor(): { view: MarkdownView; editor: Editor; file: TFile } | null {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView) ?? this.followedView();
    return view?.file ? { view, editor: view.editor, file: view.file } : null;
  }

  private viewOf(file: TFile | null): MarkdownView | null {
    if (!file) return null;
    return this.app.workspace.getLeavesOfType('markdown').map((l) => l.view).find((v): v is MarkdownView => v instanceof MarkdownView && v.file?.path === file.path) ?? null;
  }

  private followedView(): MarkdownView | null {
    return this.viewOf(this.followed);
  }

  /**
   * The editor's text, or null while it can be another note's: Obsidian names
   * the new file first and loads its text later, on a slow disk seconds later,
   * and says nothing in between. So a view is trusted once what it last loaded
   * or saved is what its file holds. A save keeps that trust: it writes the
   * text last seen in the editor. A click on the panel can cause one.
   */
  private editorText(view: MarkdownView): string | null {
    const seen = this.proven.get(view);
    const data = onDisk(view);
    if (!seen || data === null || seen.file !== view.file || (seen.data !== data && seen.text !== data)) return null;
    seen.data = data;
    seen.text = view.editor.getValue();
    return seen.text;
  }

  private async prove(view: MarkdownView): Promise<void> {
    const file = view.file;
    const disk = file && await this.app.vault.read(file).catch(() => null);
    const data = onDisk(view);
    if (!file || disk === null || data === null || view.file !== file) return;
    if (plain(disk) === plain(data)) this.proven.set(view, { file, data, text: data });
  }

  /**
   * The file's text as the writer has it: the open editor's, else the disk's;
   * null when it cannot be had. A note may be judged against this only. An
   * empty string stood for "not open" until 0.3.0, so with the note closed
   * each note looked done, and Clear done took them all.
   */
  private async textOf(file: TFile): Promise<string | null> {
    const until = Date.now() + OPENING_MS;
    for (;;) {
      const view = this.viewOf(file);
      if (view) {
        const text = this.editorText(view);
        if (text !== null) return text;
        await this.prove(view);
        if (this.viewOf(file) === view && this.editorText(view) !== null) continue;
      } else {
        const text = await this.app.vault.read(file).catch(() => null);
        if (!this.viewOf(file)) return text;
      }
      if (Date.now() > until) return null;
      await new Promise((done) => window.setTimeout(done, 30));
    }
  }

  private openFirst(): string {
    return this.followed ? `The note “${this.followed.basename}” is closed. Open it first.` : 'Open a note first.';
  }

  /** The view that shows this file, opened if it is not open. */
  private async openView(file: TFile): Promise<MarkdownView | null> {
    const open = this.viewOf(file);
    if (open) return open;
    // After a restart a tab in the background holds no view until it is shown.
    const waiting = this.app.workspace.getLeavesOfType('markdown').find((l) => l.getViewState().state?.file === file.path);
    if (waiting) await this.app.workspace.revealLeaf(waiting);
    else await this.app.workspace.getLeaf(false).openFile(file);
    return this.viewOf(file);
  }

  private async coachAtCursor(): Promise<void> {
    const at = this.editor();
    if (!at) return void notify(this.openFirst());
    const text = await this.textOf(at.file);
    if (text === null) return void notify(NOT_READY);
    const p = paragraphAt(text, at.editor.posToOffset(at.editor.getCursor()));
    if (!p) return void notify('Click inside a paragraph of prose first.');
    const { paragraph, unclear } = sentIn(text)(p);
    if (!paragraph) return void notify(notSent(unclear), NOTICE_MS);
    await this.coach(at.file, [p], text, 0, '', true);
  }

  private async coachWholeNote(): Promise<void> {
    const at = this.editor();
    if (!at) return void notify(this.openFirst());
    await this.coachFile(at.file);
  }

  /** What the last run did not come to, and what was written since. */
  private async coachLeft(): Promise<void> {
    if (this.followed && this.resultOf(this.followed)) await this.coachFile(this.followed);
  }

  /** The paragraphs of a note that can be coached, and why others cannot. */
  private coachable(text: string): { long: Paragraph[]; hidden: string } {
    const seen = new Set<string>();
    const sent = sentIn(text);
    const once = (ps: Paragraph[]) => ps.filter((p) => !seen.has(p.text) && seen.add(p.text));
    const all = paragraphs(text).filter((p) => isLong(p.text));
    // First those that can go: the same words can stand in a comment too.
    const long = once(all.filter((p) => isLong(sent(p).paragraph)));
    return { long, hidden: notCoached(once(all).map((p) => reasonOf(sent(p)))) };
  }

  private async coachFile(file: TFile): Promise<void> {
    if (this.longRun()) return void notify(BUSY);
    const text = await this.textOf(file);
    if (text === null) return void notify(NOT_READY);
    const { long, hidden } = this.coachable(text);
    const also = hidden && ` ${hidden}`;
    if (!long.length) return void notify(`This note has no paragraph long enough to coach.${also}`, also ? NOTICE_MS : undefined);
    const code = codeOfCards((await this.cardsNow()).cards);
    const ps = long.filter((p) => !isFresh(this.store, file.path, p.text, code));
    if (!ps.length) {
      this.tell(file, `${hidden ? 'Every other paragraph' : 'Every paragraph'} is already coached. Edit one, or use Coach again on its group.${also}`, false);
      return void this.openPanel();
    }
    await this.coach(file, ps, text, long.length - ps.length, also);
  }

  private async askAgain(coached: string): Promise<void> {
    if (this.followed) await this.coachAgain(this.followed, [coached], '', true);
  }

  /** Coach these paragraphs as they are in the note now. */
  private async coachAgain(file: TFile, before: string[], also = '', isAsked = false): Promise<void> {
    const text = await this.textOf(file);
    if (text === null) return void notify(NOT_READY);
    const sent = sentIn(text);
    const all = paragraphs(text);
    const now = new Set(before.map((was) => (all.find((p) => p.text === was && sent(p).paragraph) ?? wholeParagraph(text, was))?.from));
    const ps = all.filter((p) => now.has(p.from));
    if (!ps.length) return void notify('That paragraph is no longer in the note.');
    const open = ps.filter((p) => sent(p).paragraph);
    const [first] = ps;
    if (!open.length) return void notify(notSent(first ? sent(first).unclear : null), NOTICE_MS);
    const hidden = notCoached(ps.filter((p) => !open.includes(p)).map((p) => reasonOf(sent(p))));
    await this.coach(file, open, text, 0, hidden ? ` ${hidden}` : also, isAsked);
  }

  /** The run over a whole note or a whole piece. There is one at a time. */
  private longRun(): Work | undefined {
    return this.works.find((w) => !w.job.isAsked);
  }

  /** It ends by itself, by a fault or by a stop, and then says what it came to. */
  private async run(job: Job, at: string | null = null): Promise<void> {
    if (!job.isAsked && this.longRun()) return void notify(BUSY);
    // Before anything is awaited: a second press must find this one.
    const stopper = new AbortController();
    const { signal } = stopper;
    const work: Work = { job, stopper, to: this.llmConfig(), cfg: null, isOn: false, text: 'Checking the server…', done: 0, at, isBeside: false, spent: 0 };
    this.works.push(work);
    if (this.longRun()) for (const w of this.works) if (w.job.isAsked) w.isBeside = true;
    this.waiting = null;
    const last = this.runState.text;
    const key = job.about ?? at ?? '';
    this.troubles = this.troubles.filter((t) => t.key !== '' && !(isSameFile(t.file, job.file) && (!job.isAsked || t.key === key)));
    this.drawRun();
    let text = '';
    let trouble = '';
    /** The card on the screen tells how the argument goes. */
    const isInCard = () => job.about !== undefined && this.panels().some((view) => view.isArguing(job.about ?? ''));
    const go = async () => {
      work.isOn = true;
      this.drawRun();
      const cfg = await Promise.race([this.recheck(), aborted(signal)]);
      if (signal.reason instanceof Changed) throw signal.reason;
      if (signal.aborted) text = 'Stopped. No text was sent.';
      else if (cfg) {
        work.cfg = cfg;
        await job.work(cfg, signal);
        text = job.sum('');
        if (job.isInVain?.()) trouble = text;
      } else {
        if (job.again) this.waiting = { file: job.file, again: job.again };
        text = job.again ? 'This cannot start yet. See below.' : job.sum(NOT_SENT);
        trouble = text;
      }
    };
    try {
      await this.openPanel();
      await (job.isAsked ? this.turns.ask(go, signal) : go());
    } catch (e) {
      const changed = e instanceof Changed ? e : signal.reason instanceof Changed ? signal.reason : null;
      if (changed) text = trouble = job.sum(`Stopped: ${changed.message}`);
      else if (e instanceof Stopped) text = work.isOn ? job.sum('Stopped') : 'Stopped. No text was sent.';
      else {
        const message = e instanceof NotWhole ? NOT_WHOLE : e instanceof NoReading ? NO_READING : explainError(e instanceof Error ? e.message : String(e), work.cfg ?? this.settings);
        text = trouble = job.sum(`Stopped: ${closed(message)}`);
        // The card says it where the writer looks.
        if (!isInCard()) notify(`Writing Better: ${message}`, NOTICE_MS);
      }
    } finally {
      const wasInCard = isInCard();
      const hasLeft = job.isWholeNote || this.resultOf(job.file)?.hasLeft ? await this.hasLeft(job.file) : false;
      this.works = this.works.filter((w) => w !== work);
      if (wasInCard) this.runState = { ...this.runState, text: last };
      else if (work.isBeside || (job.isAsked && this.works.length)) {
        // It does not take the place of what the long run came to. Its notes are in the list; only a trouble must be told.
        const said = job.about === undefined ? trouble : text;
        if (said) this.troubles.push({ file: job.file, key, paragraph: at, name: sentence(job.name ?? ''), text: said, isSeen: false });
      } else this.keep(job.file, text, hasLeft);
      if (!this.works.length && !(wasInCard && !work.isBeside)) this.runState = { ...this.runState, ...this.resultFor(this.followed, true) };
      this.drawRun(job.isAsked);
    }
  }

  private resultOf(file: TFile) {
    return this.results.find((r) => isSameFile(r.file, file));
  }

  private keep(file: TFile, text: string, hasLeft: boolean): void {
    this.results = [...this.results.filter((r) => !isSameFile(r.file, file)), { file, text, hasLeft }];
  }

  /**
   * What the last work on this note came to. If there was none, or if work on
   * another note is over just now (`isNews`), what the newest one came to.
   */
  private resultFor(file: TFile | null, isNews = false): Pick<RunState, 'text' | 'hasLeft'> {
    const result = (!isNews && file && this.resultOf(file)) || this.results.at(-1);
    if (!result) return { text: '', hasLeft: false };
    if (!file || isSameFile(result.file, file)) return { text: result.text, hasLeft: result.hasLeft && file !== null };
    return { text: result.text && `“${result.file.basename}”: ${result.text}`, hasLeft: false };
  }

  /** A trouble with a paragraph goes with it: after an edit or a cut, those words are not in the note any more. */
  private forgetTroubles(): void {
    if (!this.troubles.some((t) => t.paragraph !== null)) return;
    const cur = this.current();
    if (!cur || cur.text === null) return;
    const all = new Set(paragraphs(cur.text).map((p) => p.text));
    this.troubles = this.troubles.filter((t) => t.paragraph === null || t.file.path !== cur.path || all.has(t.paragraph));
  }

  /** What went wrong beside the work, each trouble once with all that it is about. */
  private beside(): string {
    this.forgetTroubles();
    const byText = new Map<string, string[]>();
    // The newest first: many of them are more than the panel shows at once.
    for (const { file, name, text, isSeen } of [...this.troubles].reverse()) {
      const isHere = isSameFile(this.followed, file);
      if (!isHere && isSeen) continue;
      const names = byText.get(text) ?? [];
      byText.set(text, [...names, `${isHere ? '' : `“${file.basename}”: `}${name}`]);
    }
    return [...byText].map(([text, names]) => {
      const all = names.filter(Boolean);
      return `${all.length ? `${named(all, ', ')}: ` : ''}${text}`;
    }).join(' ');
  }

  private tell(file: TFile, text: string, hasLeft = this.resultOf(file)?.hasLeft ?? false): void {
    if (this.works.length) this.troubles = [...this.troubles.filter((t) => t.key !== ''), { file, key: '', paragraph: null, name: '', text, isSeen: false }];
    else {
      this.keep(file, text, hasLeft);
      this.runState = { ...this.runState, ...this.resultFor(this.followed, true) };
    }
    this.runState = { ...this.runState, beside: this.beside() };
    this.renderPanels();
  }

  /** The panel's line on the work: what is under way, what is next, and what a long run sends. */
  /** @param isBetween One thing that was asked for is over, and the next one begins at once. The line on what is next waits for that: a screen reader reads each change of it. */
  private drawRun(isBetween = false): void {
    this.runState = { ...this.runState, beside: this.beside() };
    const [first] = this.works;
    if (!first) {
      this.runState = { ...this.runState, running: false, about: undefined, more: '', left: '', next: '' };
      return this.renderPanels();
    }
    const long = this.longRun();
    const main = long ?? first;
    const others = this.works.filter((w) => w !== main);
    const on = others.find((w) => w.isOn);
    const waiting = others.filter((w) => w !== on);
    this.runState = {
      ...this.runState,
      running: true,
      text: main.text,
      done: main.done,
      total: main.job.total,
      about: this.works.length === 1 ? first.job.about : undefined,
      more: long?.job.sends?.() ?? '',
      left: long?.job.isWholeNote ? `Each paragraph goes as it stands then. ${long.done && long.spent ? timeLeft((long.spent / long.done) * (long.job.total - long.done)) : ''}`.trim() : '',
      next: isBetween && !on && waiting.length ? this.runState.next : [on ? `Now ${on.job.name ?? ''}, then the rest.` : '', waiting.length ? `Next: ${named(waiting.map((w) => w.job.name ?? ''), ', then ')}.` : ''].filter(Boolean).join(' '),
      hasLeft: false,
    };
    this.renderPanels();
  }

  private showWork(signal: AbortSignal, next: { text?: string; done?: number; total?: number; at?: string | null }): void {
    const work = this.works.find((w) => w.stopper.signal === signal);
    if (!work) return;
    const { total, ...rest } = next;
    if (total !== undefined) work.job.total = total;
    Object.assign(work, rest);
    this.drawRun();
  }

  /** Is this paragraph in line, or under way? By its words when it was coached, or as they stand now. */
  private turnOf(coached: string, now: string | null): 'now' | 'next' | null {
    const { followed } = this;
    if (!followed) return null;
    const its = this.works.filter((w) => isSameFile(w.job.file, followed) && w.at !== null && (w.at === coached || w.at === now));
    if (its.some((w) => w.isOn)) return 'now';
    return its.length ? 'next' : null;
  }

  private async hasLeft(file: TFile): Promise<boolean> {
    const text = this.app.vault.getFileByPath(file.path) && await this.textOf(file);
    return typeof text === 'string' && this.coachable(text).long.some((p) => !isFresh(this.store, file.path, p.text));
  }

  /** Is the writer in the middle of this paragraph? */
  /** @param since What was typed before the press for a run is over: the press says so. */
  private isTypingIn(file: TFile, p: Paragraph, since: number): boolean {
    if (!isSameFile(this.typed.file, file) || this.typed.at < since || Date.now() - this.typed.at > TYPING_MS) return false;
    const { editor } = this.typed;
    const at = editor?.posToOffset(editor.getCursor());
    return at !== undefined && at >= p.from && at <= p.to;
  }

  private async coach(file: TFile, ps: Paragraph[], text: string, skipped: number, hidden = '', isAsked = false): Promise<void> {
    const [first] = ps;
    if (isAsked) {
      const its = this.works.filter((w) => isSameFile(w.job.file, file) && w.at === first?.text);
      // Asked for twice, it would be read twice.
      if (its.length) return void notify(its.some((w) => w.isOn) ? HERE_NOW : HERE_NEXT);
    }
    const run = Date.now();
    // What stood in the note at the press. What is not in here later is new, or an edit of one of these.
    const known = paragraphs(text).map((p) => p.text);
    /** Where in `known` it stood: the same words can stand there twice. */
    const places = new Map(ps.map((p) => [p.text, paragraphs(text).findIndex((x) => x.from === p.from)]));
    /** A paragraph that changed more than once, as it was seen last. */
    const seen = new Map<string, string>();
    const code = codeOfCards(this.ownCards?.cards ?? []);
    const tally: Tally = newTally();
    const unread: ReturnType<typeof reasonOf>[] = [];
    let made = 0;
    let lost = 0;
    let twice = 0;
    const checks: Check[] = [];
    const isMany = !isAsked;
    let waited = 0;
    const job: Job = {
      file,
      total: ps.length,
      ...(isAsked ? { isAsked, name: `“${shorten(first?.text ?? '')}”` } : { isWholeNote: true, sends: () => `Each paragraph goes to ${this.where()} as it stands when its turn comes, with the paragraph before it and the title of the note. So what you write there meanwhile can go too.` }),
      isInVain: () => tally.read === 0,
      again: () => this.coachAgain(file, ps.map((p) => p.text), hidden, isAsked),
      work: async (cfg, signal) => {
        const work = this.works.find((w) => w.job === job);
        this.sawTogether(text);
        // During a long run the panel says that new words can go too. Without one it does not, so they do not.
        const isQuiet = () => isAsked && !this.longRun();
        type Found = { p: Paragraph; text: string };
        const find = async (was: string): Promise<Found | Skip | null> => {
          if (!this.app.vault.getFileByPath(file.path)) return null;
          const now = await this.textOf(file);
          if (signal.aborted) throw new Stopped();
          if (now === null) return this.app.vault.getFileByPath(file.path) ? 'opening' : null;
          const all = paragraphs(now);
          const at = places.get(was);
          const p = paragraphNow(all, seen.get(was) ?? was, known, at) ?? paragraphNow(all, was, known, at);
          if (!p) return 'gone';
          if (isQuiet() && p.text !== was) throw new Changed(NEW_WORDS);
          seen.set(was, p.text);
          // The writer asked for it meanwhile, or took an edit back.
          const isBack = p.text !== was && isFresh(this.store, file.path, p.text, code);
          if (isMany && (isBack || coachingsFor(this.store, file.path).some((c) => c.paragraph === p.text && !c.carried && c.at > run))) return 'fresh';
          const it = sentIn(now)(p);
          if (!it.paragraph || (isMany && !isLong(it.paragraph))) {
            if (it.paragraph && !isLong(p.text)) return 'gone';
            unread.push(reasonOf(it));
            return 'hidden';
          }
          return isMany && this.isTypingIn(file, p, run) ? 'typing' : { p, text: now };
        };
        const read = async ({ p, text }: Found): Promise<void> => {
          const where = isMany ? `Paragraph ${(work?.done ?? 0) + 1} of ${ps.length}: ` : '';
          let no: Check = '';
          const cards = async () => {
            const its = await this.cardsNow();
            no = its.no;
            return its.cards;
          };
          let now = text;
          let { from } = p;
          const first = sentIn(text)(p);
          const around = async (isSent: boolean) => {
            const next = this.app.vault.getFileByPath(file.path) && await this.textOf(file);
            const stood = paragraphs(now);
            const it = next === null ? null : twinAt(paragraphs(next), p.text, stood.map((x) => x.text), stood.findIndex((x) => x.from === from));
            const sent = next === null || !it ? null : sentIn(next)(it);
            if (next === null || sent?.paragraph !== first.paragraph) throw new TextChanged();
            if (isSent && isQuiet() && sent.before !== first.before) throw new Changed(NEW_WORDS);
            now = next;
            from = it?.from ?? from;
            return { title: file.basename, before: sent.before };
          };
          const began = Date.now();
          this.showWork(signal, { at: p.text });
          try {
            const r = await coachParagraph(this.ports(cfg, signal, isAsked), this.data, { title: file.basename, ...first, now: around, cards }, {
              signal,
              onStage: (stage) => this.showWork(signal, { text: `${where}${STAGE_TEXT[stage]}…` }),
            });
            if (!this.app.vault.getFileByPath(file.path)) return;
            // Two runs can end a paragraph in one millisecond, and its name is made of that.
            const at = this.lastMade = Math.max(Date.now(), this.lastMade + 1);
            const notes: StoredNote[] = [...r.notes, ...r.fromCards].map((n, k) => ({ ...n, id: `${at}-${work?.done ?? 0}-${k}-${this.saved.computer}`, paragraph: p.text, at }));
            made += notes.length;
            lost += r.lostCards;
            twice += r.twiceCards;
            const its = codeOfCards(r.checked);
            checks.push(r.cardsTrouble ?? (its === undefined ? no : { code: its }));
            // Against the text in which the paragraph stood when the last of it went. The writer can have changed it since.
            this.sawTogether(now);
            const doc = this.withCut(file, now, p.text);
            const coaching = withBefore(this.store, file.path, doc, { id: `${at}.${work?.done ?? 0}.${this.saved.computer}`, paragraph: p.text, sayback: r.sayback, job: r.job, at, notes, by: cfg.model, asides: r.asides, ...(r.unshown ? { unshown: r.unshown } : {}), ...(its === undefined ? {} : { cards: its }) });
            await this.update(putCoaching(this.store, file.path, doc, coaching, at, run));
            // It was read after all.
            this.troubles = this.troubles.filter((t) => t.key !== p.text || !isSameFile(t.file, file));
          } finally {
            if (work) work.spent += Date.now() - began;
            this.showWork(signal, { at: isMany ? null : p.text });
          }
        };
        const pass = async (ms: number) => {
          await Promise.race([new Promise((done) => window.setTimeout(done, ms)), aborted(signal)]);
          if (signal.aborted) throw signal.reason instanceof Changed ? signal.reason : new Stopped();
        };
        await sweep(ps.map((p) => p.text), {
          find,
          read,
          pause: async (ms, reason) => {
            this.showWork(signal, { text: `${closed(explainError(reason.message, cfg))} The next try is in ${ms / 1000} seconds.` });
            await pass(ms);
          },
          waitForWriter: async () => {
            if (waited >= MOST_WAIT_MS) return false;
            waited += PAUSE_LOOK_MS;
            this.showWork(signal, { text: 'Waiting for a pause in your writing…' });
            await pass(PAUSE_LOOK_MS);
            return true;
          },
          onOver: (done) => this.showWork(signal, { done }),
        }, tally, isMany);
      },
      sum: (ending) => {
        const already = skipped + tally.skipped.fresh;
        const skip = already ? ` ${already} already coached, skipped.` : '';
        const unseen = (n: number, why: string) => (n ? ` ${counted(n, 'place')} for your cards ${n === 1 ? 'is' : 'are'} not shown: the words ${why}.` : '');
        const own = `${describeChecks(checks, (message) => explainError(message, this.settings))}${unseen(lost, 'are not in the paragraph')}${unseen(twice, 'are there more than once')}`;
        const { typing, opening, gone } = tally.skipped;
        const out = [
          tally.failed ? `${tally.failed} not read, for ${tally.failed === 1 ? 'it' : 'they'} failed twice: ${closed(explainError(tally.reason?.message ?? '', this.settings))}` : '',
          typing ? `${typing} not read, for you were writing in it.` : '',
          opening ? `${opening} not read, for the note was still opening.` : '',
          gone ? `${gone} not read: cut, split or written anew before ${gone === 1 ? 'its' : 'their'} turn.` : '',
          unread.length ? notCoached(unread) : '',
        ].filter(Boolean).map((s) => ` ${s}`).join('');
        const stop = tally.isDeleted ? 'Stopped: the note was deleted.' : ending === 'Stopped' ? `Stopped after ${tally.read} of ${counted(ps.length, 'paragraph')}.` : ending;
        return `${stop ? `${stop}${made ? ` ${counted(made, 'note')} so far.` : ''}` : `${counted(made, 'note')} on ${counted(tally.read, 'paragraph')}.`}${skip}${out}${own}${hidden}`;
      },
    };
    await this.run(job, isAsked ? first?.text ?? null : null);
  }

  private sawTogether(text: string): void {
    const all = new Set(paragraphs(text).map((p) => p.text));
    const last = this.together.at(-1);
    if (last?.size === all.size && [...all].every((p) => last.has(p))) return;
    this.together = [...this.together.slice(1 - MOST_SEEN), all];
  }

  /**
   * The text for judging which older notes the coaching of `now` replaces. A
   * paragraph that the writer has cut for a moment, to paste it at another
   * place, is put back in. Without it, its notes would be taken for notes on
   * the paragraph that is most like it, and go. If that one, or what it was
   * before an edit, stood in the note beside the cut one, they are two.
   */
  private withCut(file: TFile, text: string, now: string): string {
    const at = paragraphs(text).find((p) => p.text === now)?.from ?? -1;
    if (at < 0) return text;
    const cut = coachingsFor(this.store, file.path).map((c) => c.paragraph).filter((p) => p && !text.includes(p) && this.together.some((all) => all.has(p) && isFromOther(all, p, now)));
    const whole = `${text.slice(0, at)}${[...new Set(cut)].map((p) => `${p}\n\n`).join('')}${text.slice(at)}`;
    return cut.length && paragraphs(whole).some((p) => p.text === now) ? whole : text;
  }

  // ---------------------------------------------------------------------------
  // The writer's own cards. They stand in a note, and it is only read.

  private cardsFile(): TFile | null {
    return this.settings.cardsPath ? this.app.vault.getFileByPath(this.settings.cardsPath) : null;
  }

  /** For the panel. A run reads them again. */
  private async lookAtCards(): Promise<void> {
    const file = this.cardsFile();
    const text = file && await this.app.vault.read(file).catch(() => null);
    // Another note can have been chosen meanwhile.
    if (file !== this.cardsFile()) return;
    this.ownCards = text === null ? null : ownCardsIn(text);
    this.renderPanels();
  }

  private cardsLine(): CardsLine | null {
    const path = this.settings.cardsPath;
    if (!path) return null;
    const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '');
    if (!this.ownCards) return { name, left: [], isHere: this.cardsFile() !== null, line: this.cardsFile() ? '' : `The note “${name}” with your craft cards is not here, so nothing is checked against them.` };
    const { cards, left } = this.ownCards;
    return {
      name: `${counted(cards.length, 'card')} of yours in “${name}”`,
      isHere: true,
      left,
      line: `${cards.length ? `Each paragraph that you coach is checked against ${cards.length === 1 ? 'it' : 'them'}, in one more request to ${this.where()}. The cards go with it.` : 'Give each card a heading, such as “## No weather”, and write under it when it applies and what to do.'}`,
    };
  }

  /** The cards as they are now. What is given here goes to the server next, so the panel says the same first. */
  private async cardsNow(): Promise<{ cards: OwnCard[]; no: 'unread' | '' }> {
    for (;;) {
      if (!this.settings.cardsPath) return { cards: [], no: '' };
      const file = this.cardsFile();
      const text = file && await this.textOf(file);
      // While it was read, the writer can have stopped them or chosen another note, here or on another computer.
      if (file !== this.cardsFile()) continue;
      this.ownCards = text === null ? null : ownCardsIn(text);
      this.renderPanels();
      return { cards: this.ownCards?.cards ?? [], no: text === null ? 'unread' : '' };
    }
  }

  private async setCards(path: string): Promise<void> {
    this.settings.cardsPath = path;
    await this.saveSettings();
    this.tab?.update();
    await this.lookAtCards();
  }

  private async useCards(file: TFile): Promise<void> {
    await this.setCards(file.path);
    await this.openPanel();
  }

  stopCards(): Promise<void> {
    return this.setCards('');
  }

  private async openCards(): Promise<void> {
    const file = this.cardsFile();
    const view = file && await this.openView(file);
    if (view) this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
  }

  // ---------------------------------------------------------------------------
  // The whole piece

  private pieceIn(path: string, text: string): Piece {
    window.clearTimeout(this.recount);
    if (this.piece?.path !== path || this.piece.text !== text) this.piece = { path, text, piece: pieceOf(text) };
    return this.piece.piece;
  }

  /** For the panel, which draws at each key. To count a long note takes many milliseconds, so while the person types it shows the last count, and counts again at a pause. */
  private pieceShown(path: string, text: string): Piece {
    if (this.piece?.path !== path || this.piece.text === text) return this.pieceIn(path, text);
    window.clearTimeout(this.recount);
    this.recount = window.setTimeout(() => {
      this.piece = null;
      this.renderPanels();
    }, RECOUNT_MS);
    return this.piece.piece;
  }

  private reader(): string {
    return `${this.settings.baseUrl} ${this.settings.model}`;
  }

  /** What this model said of parts of the piece. After a reading that came to its end, the next one begins anew. */
  private heardOf(piece: Piece): Map<string, Heard> {
    const by = this.reader();
    if (this.heard.by !== by || this.heard.parts.size > 2000) this.heard = { by, parts: new Map() };
    const { parts } = this.heard;
    return piece.units.every((u) => parts.has(heardKey(u))) ? new Map<string, Heard>() : parts;
  }

  /** What the button for the whole piece says about the followed note. */
  private pieceOffer(): PieceOffer | null {
    const cur = this.current();
    if (!cur || cur.text === null) return null;
    const piece = this.pieceShown(cur.path, cur.text);
    const no = refusal(piece);
    if (no !== null) return { canRead: false, mark: piece.mark, line: no };
    const known = this.heardOf(piece);
    const left = piece.units.reduce((n, u) => n + (known.has(heardKey(u)) ? 0 : u.words), 0);
    const skipped = describeSkipped(piece.skipped);
    const requests = requestsFor(piece, known);
    // "All" only when it is all.
    const words = left === piece.words && !skipped ? `all ${counted(left, 'word')}` : counted(left, 'word');
    const lines = [
      `Sends ${words} of this note to ${this.where()}, in ${requests > 1 ? 'about ' : ''}${counted(requests, 'request')}.`,
      left === piece.words ? '' : `The other ${counted(piece.words - left, 'word')} were read before.`,
      skipped ? `Not read and not sent: ${skipped} (${counted(piece.skippedWords, 'word')}).` : '',
      unclearText(piece.unclear),
    ];
    return { canRead: true, mark: piece.mark, line: lines.filter(Boolean).join(' ') };
  }

  /** The model and the address, as the panel names them. */
  private where(): string {
    const { model, baseUrl } = this.settings;
    return `${model} at ${baseUrl.replace(/^https?:\/\//, '').replace(/\/v1\/?$/, '')}`;
  }

  /** Before anything goes, the person can read all of it. */
  private showSent(): void {
    const file = this.followed;
    let last: { text: string; to: ToSend } | null = null;
    this.sentText?.close();
    this.sentText = new SentText(this.app, () => {
      const cur = this.followed === file ? this.current() : null;
      // A closed note that has just changed is still being read from the disk.
      if (cur?.text === null) return last?.to ?? null;
      if (!cur) return null;
      const where = this.where();
      if (last?.text === cur.text && last.to.where === where) return last.to;
      const piece = this.pieceIn(cur.path, cur.text);
      const no = refusal(piece) ?? '';
      const requests = no ? [] : requestsOf(Math.random, cur.basename, piece, this.heardOf(piece));
      last = { text: cur.text, to: { where, requests, no, mark: hash([where, no, piece.mark, ...piece.units.flatMap((u) => [...u.before, u.text])].join('\n')) } };
      return last.to;
    });
    this.sentText.open();
  }

  private async readWholePiece(): Promise<void> {
    const at = this.editor();
    if (!at) return void notify(this.openFirst());
    await this.readFile(at.file);
  }

  private async readFile(file: TFile): Promise<void> {
    if (this.longRun()) return void notify(BUSY);
    let text = await this.textOf(file);
    if (text === null) return void notify(NOT_READY);
    let piece = this.pieceIn(file.path, text);
    const no = refusal(piece);
    if (no !== null) return void notify(no, NOTICE_MS);
    if (!this.heardOf(piece).size) for (const u of piece.units) this.heard.parts.delete(heardKey(u));
    const known = this.heard.parts;
    let result = '';
    await this.run({
      file,
      total: requestsFor(piece, known),
      sends: () => `Each part goes to ${this.where()} as it stands when its turn comes, with the title of the note. So what you write meanwhile can go too.`,
      again: () => this.readFile(file),
      work: async (cfg, signal) => {
        const start = Date.now();
        let went = 0;
        let title = file.basename;
        const partKey = (u: Piece['units'][number]) => JSON.stringify([u.before, u.text]);
        const stands = async (units: Piece['units']) => {
          const next = this.app.vault.getFileByPath(file.path) && await this.textOf(file);
          if (next === null || file.basename !== title) return false;
          const there = next === text ? null : new Set(pieceOf(next).units.map(partKey));
          return units.every((u) => there?.has(partKey(u)) ?? true);
        };
        const readParts = async (): Promise<Awaited<ReturnType<typeof outlineOf>> | null> => {
          for (;;) {
            const before = went;
            try {
              return await outlineOf({ ...this.ports({ ...cfg, timeoutMs: PIECE_TIMEOUT_MS }, signal), random: Math.random, stands }, title, piece, {
                signal,
                known,
                onStep: (n, all) => {
                  went = before + n;
                  const total = before + all;
                  this.showWork(signal, { done: went, total, text: `Reading the parts: request ${went + 1} of about ${total}. ${went ? timeLeft(((Date.now() - start) / went) * (total - went)) : 'The time that is left shows after the first answer.'}` });
                },
              });
            } catch (e) {
              if (!(e instanceof TextChanged)) throw e;
            }
            // Go on with the text as it is now. The parts that were read and did not change are known.
            const next = this.app.vault.getFileByPath(file.path) && await this.textOf(file);
            if (signal.aborted) throw new Stopped();
            if (next === null) {
              result = this.app.vault.getFileByPath(file.path) ? `Stopped. ${NOT_READY}` : 'Stopped: the note was deleted.';
              return null;
            }
            [text, title, piece] = [next, file.basename, pieceOf(next)];
            const why = refusal(piece);
            if (why !== null) {
              result = `Stopped: the text was changed. ${why}`;
              return null;
            }
          }
        };
        const heard = await readParts();
        if (!heard || text === null) return;
        const read = text;
        const now = await this.textOf(file);
        if (signal.aborted) throw new Stopped();
        if (!this.app.vault.getFileByPath(file.path)) {
          result = 'Stopped: the note was deleted.';
          return;
        }
        const at = Date.now();
        const parts = piece.units.map((u, i) => {
          const h = heard[i];
          return { opening: openingOf(read, u), says: h?.says ?? null, ...(h ? { person: h.person, tense: h.tense } : {}) };
        });
        await this.update(putReading(this.store, file.path, now ?? read, { id: `${at}.w.${this.saved.computer}`, paragraph: '', ...FOR_OLDER, job: '', at, notes: [], piece: { words: piece.words, skipped: piece.skipped, mark: piece.mark, parts } }, at));
        const unread = heard.filter((h) => h === null).length;
        result = `Read ${unread ? `${parts.length - unread} of ` : ''}${counted(parts.length, 'part')}.${unread ? ' For the others, the model gave no usable answer.' : ''}`;
      },
      sum: (ending) => {
        if (!ending) return result;
        const parts = piece.units.length;
        const read = piece.units.filter((u) => known.has(heardKey(u))).length;
        // Another model does not go on from what this one said.
        const isSame = this.heard.parts === known && this.heard.by === this.reader();
        return `${ending === 'Stopped' ? 'Stopped.' : ending} Nothing new is shown.${read && isSame ? ` ${read} of ${counted(parts, 'part')} read. Until Obsidian closes, a new start goes on from there.` : ''}`;
      },
    });
  }

  // ---------------------------------------------------------------------------
  // The writer argues with a note

  private setArgument(root: string, next: Partial<Typed>): void {
    const file = this.followed;
    const note = file && notesFor(this.store, file.path).find((n) => rootOf(n.id) === root);
    const now: Typed = { ...(this.arguments.get(root) ?? { words: '', isOpen: false, says: '' }), ...next, ...(note ? { note, file } : {}) };
    if (now.words || now.isOpen || now.says) this.arguments.set(root, now);
    else this.arguments.delete(root);
    this.renderPanels();
  }

  /** Words that the writer typed against notes of this file that are no longer there. If the writer sent the note away, they went with it, and an undo brings back both. */
  private leftWords(): StoredNote[] {
    if (!this.arguments.size) return [];
    const there = new Set(Object.keys(this.store.byPath).flatMap((path) => notesFor(this.store, path).map((n) => rootOf(n.id))));
    const left: StoredNote[] = [];
    for (const [root, typed] of this.arguments) {
      if (there.has(root)) {
        delete typed.went;
        continue;
      }
      if (!typed.note || typed.file !== this.followed) continue;
      const wasShown = typed.went !== undefined;
      typed.went ??= howItWent(this.store, root) ?? 'replaced';
      if (typed.went === 'dismissed' || typed.went === 'cleared') continue;
      // Emptied, the field stays while it is open: the writer can be about to type.
      if (typed.words.trim() || (typed.isOpen && wasShown)) left.push(typed.note);
    }
    return left;
  }

  /** What goes to the model for this note, all but the writer's words, or why nothing does. */
  private askedOf(n: StoredNote, text: string): { asked: Omit<Asked, 'objection'>; about: string } | string {
    const [{ at, why: says }, ...rest] = placesShown(n, text);
    const holds = (p: { from: number; to: number }, s: { from: number; to: number } | null) => s !== null && p.from <= s.from && s.to <= p.to;
    const now = at && paragraphs(text).find((p) => holds(p, at));
    if (!at || !now) return WORDS_GONE;
    const sent = sentIn(text);
    const { paragraph, before, unclear } = sent(now);
    // The note's words can have a comment in them.
    const wordsAt = (s: { from: number; to: number }) => sent({ ...now, text: text.slice(s.from, s.to), ...s }).paragraph;
    const quote = wordsAt(at);
    if (!paragraph || !quote) return notSent(unclear);
    const others = rest.flatMap(({ at: s }) => (s && holds(now, s) ? [wordsAt(s)] : [])).filter(Boolean);
    const diagnosis = others.length ? `${says} Also at: ${others.map((w) => `“${w}”`).join(', ')}.`.trim() : says;
    return { asked: { before, paragraph, quote, diagnosis, move: n.move }, about: aboutOf(now.text) };
  }

  private argumentOn(n: StoredNote): ArgumentState {
    const root = rootOf(n.id);
    const { words = '', isOpen = false, says = '' } = this.arguments.get(root) ?? {};
    const work = this.works.find((w) => w.job.about === root);
    const isRunning = work !== undefined;
    const cur = this.current();
    const isThere = cur?.coachings.some((c) => c.notes.some((x) => rootOf(x.id) === root)) ?? false;
    const objection = isThere ? objectionTo(this.store, n.id) : null;
    const text = cur?.text ?? null;
    const at = text === null ? null : anchor(n, text);
    const isDead = text !== null && (!at || !isThere);
    const isForm = isOpen || isRunning;
    const now = objection && at && text !== null ? paragraphHolding(text, at.from) : null;
    const changed = !objection ? '' : isDead ? 'The words of this note are not in the text any more. This answer is about the text before that.'
      : now !== null && aboutOf(now) !== objection.about ? 'The paragraph has changed since. This answer is about the words before that.' : '';
    return { draft: words, isOpen, says, isRunning, isWaiting: isRunning && !work.isOn, objection, changed, isDead, line: !isForm ? '' : isDead && !isRunning ? `${isThere ? WORDS_GONE : NOTE_GONE} Your words stay here until Obsidian closes.` : this.offerOn(n, text) };
  }

  /** While the person types in the note, the last line stays, and is made anew at a pause. A press always looks again. */
  private offerOn(n: StoredNote, text: string | null): string {
    const root = rootOf(n.id);
    const known = this.offers.get(root);
    if (known && (text === null || known.text !== text)) {
      window.clearTimeout(this.recount);
      this.recount = window.setTimeout(() => {
        this.piece = null;
        this.offers.clear();
        this.renderPanels();
      }, RECOUNT_MS);
    }
    if (known || text === null) return known ? this.goesTo(known.line) : '';
    const it = this.askedOf(n, text);
    const line = typeof it === 'string' ? it : `Sends your words, this note, its paragraph as it is now${it.asked.before ? ' and the paragraph before it' : ''} to <where>, in 1 request. Comments are left out.`;
    this.offers.set(root, { text, line });
    return this.goesTo(line);
  }

  private readonly goesTo = (line: string) => line.replace('<where>', () => this.where());

  /** One press, one request. The note changes only if a whole answer comes. */
  private async argue(id: string): Promise<void> {
    const file = this.followed;
    const root = rootOf(id);
    const isUnderWay = () => this.works.some((w) => w.job.about === root);
    if (isUnderWay()) return;
    const words = this.arguments.get(root)?.words.trim() ?? '';
    const say = (says: string) => this.setArgument(root, { says, isOpen: true });
    if (!words) return say('Write what the note gets wrong first. Nothing was sent.');
    if (words.length > MOST_WORDS) return say(`This is ${counted(words.length - MOST_WORDS, 'character')} too long. The most is ${MOST_WORDS.toLocaleString('en')}. Nothing was sent.`);
    const seen = this.where();
    const text = file && await this.textOf(file);
    if (!file || text === null) return say(`${NOT_READY} Nothing was sent.`);
    const n = notesFor(this.store, file.path).find((x) => rootOf(x.id) === root);
    if (!n) return say('This note is no longer there. Nothing was sent.');
    const it = this.askedOf(n, text);
    if (typeof it === 'string') return say(it);
    // While the text was fetched, the settings can have changed, or another press can have come first.
    if (seen !== this.where()) return say(`Not sent: ${CHANGED}`);
    // Two presses can both have waited for the text.
    if (isUnderWay()) return;
    let verdict: Verdict | null = null;
    const asked = { ...it.asked, objection: words };
    let isSaid = false;
    await this.run({
      file,
      total: 1,
      isAsked: true,
      name: `your words about “${shorten(it.asked.quote)}”`,
      about: root,
      again: null,
      work: async (cfg, signal) => {
        // It waited for its turn, and the writer saw another place.
        if (seen !== this.where()) throw new Changed(CHANGED);
        this.showWork(signal, { text: 'The model reads the text of a note again…' });
        const answer = answerOf(await this.ports(cfg, signal, true).chat(async () => {
          const now = this.app.vault.getFileByPath(file.path) && await this.textOf(file);
          const its = notesFor(this.store, file.path).find((x) => rootOf(x.id) === root);
          const next = now === null || !its ? '' : this.askedOf(its, now);
          if (typeof next === 'string' || JSON.stringify(next.asked) !== JSON.stringify(it.asked)) throw new Changed(WORDS_WAITED);
          return { messages: requestFor(asked), schema: OBJECTION_SCHEMA, maxTokens: ANSWER_TOKENS };
        }), asked);
        verdict = answer.verdict;
        // The words that were sent are kept with the answer. The note can be gone meanwhile: an undo brings both back.
        await this.update(putObjection(this.store, { ...answer, note: root, words, at: Date.now(), by: cfg.model, about: it.about }));
        this.arguments.delete(root);
      },
      sum: (ending) => {
        const isGone = !this.isInPanel(file, root);
        const late = !this.exists(file.path) ? ' The file was deleted meanwhile.' : isGone ? ' That note was removed meanwhile. The answer comes back with it.' : this.isRewritten(file, root) ? ' The words of that note are not in the text any more.' : '';
        if (verdict) return `${ANSWERED[verdict]}${late}`;
        const says = ending === 'Stopped' ? 'Stopped. The answer will not be used, but the server can work on it for a while. Your words are still here.' : `${ending} Your words are still here.`;
        isSaid = true;
        this.setArgument(root, { says, isOpen: true });
        const where = isGone ? 'That note was removed meanwhile. Your words come back with it.' : 'Your words are still with the note.';
        return ending === 'Stopped' ? `Stopped. ${where}` : `${ending} ${where}`;
      },
    });
    // The server was not ready, or the stop came before anything went.
    if (!verdict && !isSaid) say('Stopped. No text was sent. Your words are still here.');
  }

  private isInPanel(file: TFile, root: string): boolean {
    return notesFor(this.store, file.path).some((n) => rootOf(n.id) === root);
  }

  private isRewritten(file: TFile, root: string): boolean {
    const text = this.followed === file ? this.current()?.text ?? null : null;
    const n = notesFor(this.store, file.path).find((x) => rootOf(x.id) === root);
    return n !== undefined && text !== null && !anchor(n, text);
  }

  /** The words go back to the field, so that a slip of the finger costs nothing. What was typed after them stays too. */
  private async removeArgument(id: string): Promise<void> {
    const root = rootOf(id);
    const was = objectionTo(this.store, id);
    if (!was) return;
    const typed = this.arguments.get(root)?.words ?? '';
    this.setArgument(root, { words: typed.includes(was.words) ? typed : was.words.includes(typed.trim()) ? was.words : `${was.words}\n\n${typed}` });
    await this.update(removeObjection(this.store, id));
  }

  /** At once, also while the model writes, and all of it. A late answer is not used. */
  private stop(): void {
    for (const w of [...this.works]) w.stopper.abort();
  }

  /** Change the followed note's Coachings, judged against its text as it is now. */
  private async change(act: (path: string, text: string) => NoteStore): Promise<void> {
    const file = this.followed;
    if (!file) return;
    const text = await this.textOf(file);
    if (text === null) return void notify(`${NOT_READY} Its writing notes were left as they are.`);
    await this.update(act(file.path, text));
  }

  private async dismiss(id: string): Promise<void> {
    if (this.activeNote === id) this.activeNote = null;
    await this.change((path, text) => dismiss(this.store, path, id, text, Date.now()));
  }

  private async clearDone(): Promise<void> {
    await this.change((path, text) => {
      const next = clearDone(this.store, path, text, Date.now());
      if (next === this.store) notify('No done notes to clear.');
      return next;
    });
  }

  /** What an undo would bring back to the followed note. */
  private removal(): Removal | null {
    return this.followed && lastRemoval(this.store, this.followed.path);
  }

  private async undo(): Promise<void> {
    const back = this.removal();
    if (!back) return;
    let isDone = false;
    await this.change((path, text) => {
      const last = lastRemoval(this.store, path);
      if (!last || removalKey(last) !== removalKey(back)) return this.store;
      isDone = true;
      return undoRemoval(this.store, path, text, Date.now());
    });
    if (!isDone) return;
    if (back.how === 'replaced' && this.followed && !this.works.length) this.tell(this.followed, 'The older notes are back. To use the newer ones, open the more menu.');
    this.show(back);
  }

  private async takeNewer(): Promise<void> {
    const newer = this.followed && lastUndone(this.store, this.followed.path);
    if (!newer) return;
    await this.change((path, text) => redoReplacement(this.store, path, text, Date.now()));
    if (this.followed && !this.works.length) this.tell(this.followed, 'The newer notes are back.');
    this.show(newer);
  }

  private show(back: Removal): void {
    const first = back.coachings.flatMap((c) => c.notes)[0]?.id ?? back.asides?.[0]?.name.split('@')[0];
    const panels = this.panels();
    if (first !== undefined) for (const view of panels) view.showNote(first);
    if (!panels.length) notify(`Brought back ${describeReturn(back)}.`);
  }

  /** Only for what was removed on this computer and just now. What another one removed is in the More menu. */
  private offersUndo(): boolean {
    const last = this.removal();
    return !!last && last.at > this.offerUndoAfter && removalKey(last).endsWith(`-${this.saved.computer}`);
  }

  private hideUndo(): void {
    this.offerUndoAfter = Date.now();
    this.renderPanels();
  }

  // ---------------------------------------------------------------------------
  // The panel and the editor, each pointing at the other

  private async openPanel(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    const leaf: WorkspaceLeaf | null = existing ?? this.app.workspace.getRightLeaf(false);
    if (!leaf) return;
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: false });
    await this.app.workspace.revealLeaf(leaf);
  }

  private panels(): NotesView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE).map((l) => l.view).filter((v): v is NotesView => v instanceof NotesView);
  }

  private follow(): void {
    // With the panel focused at startup no Markdown view is active; follow
    // the note the writer was last in rather than nothing.
    const file = this.app.workspace.getActiveViewOfType(MarkdownView)?.file ?? (this.followed ? null : this.lastNote());
    if (file && file !== this.followed) {
      this.followed = file;
      this.activeNote = null;
      if (!this.works.length) {
        for (const t of this.troubles) t.isSeen = true;
        this.runState = { ...this.runState, ...this.resultFor(file) };
      }
      this.runState = { ...this.runState, beside: this.beside() };
    }
    this.renderPanels();
  }

  private lastNote(): TFile | null {
    const recent = this.app.workspace.getMostRecentLeaf()?.view;
    if (recent instanceof MarkdownView) return recent.file;
    return this.app.workspace.getLeavesOfType('markdown').map((l) => l.view).find((v): v is MarkdownView => v instanceof MarkdownView)?.file ?? null;
  }

  /** The followed note. Its text is null until it is certain to be this note's. */
  private current(): { path: string; basename: string; text: string | null; coachings: ReturnType<typeof coachingsFor> } | null {
    const file = this.followed;
    if (!file) return null;
    const view = this.followedView();
    const text = view ? this.editorText(view) : this.closed?.file === file ? this.closed.text : null;
    if (text === null) void this.catchUp(file);
    return { path: file.path, basename: file.basename, text, coachings: coachingsShown(this.store, file.path) };
  }

  /** Draw the panel again as soon as the followed note's text can be had. */
  private async catchUp(file: TFile): Promise<void> {
    if (this.reading === file) return;
    this.reading = file;
    const text = await this.textOf(file);
    // The file changed, or the writer moved on, while it was awaited.
    if (this.reading !== file) return this.followed === file ? this.catchUp(file) : undefined;
    this.reading = null;
    if (text === null || this.followed !== file) return;
    if (!this.viewOf(file)) this.closed = { file, text };
    this.renderPanels();
  }

  private renderPanels(): void {
    const cur = this.panels().length ? this.current() : null;
    if (this.troubles.length) this.runState = { ...this.runState, beside: this.beside() };
    if (cur && cur.text !== null) this.elsewhere.want(cur.path, cur.text, cur.coachings.flatMap((c) => c.notes.map((n) => n.family)));
    for (const view of this.panels()) view.render();
    this.sentText?.look();
  }

  private select(id: string | null): void {
    if (id === this.activeNote) return;
    this.activeNote = id;
    this.refreshMarks();
    for (const view of this.panels()) view.markActive(id);
  }

  /** A Quote was clicked in the editor: select its note and bring it into view. */
  private pick(path: string, id: string): void {
    if (path !== this.followed?.path) return;
    this.select(id);
    for (const view of this.panels()) view.showNote(id);
  }

  private cursorMoved(path: string, offset: number): void {
    const at = this.current();
    if (!at || at.text === null || path !== at.path) return;
    const here = at.coachings.length ? coachingAt(at.coachings, at.text, offset)?.paragraph ?? null : null;
    for (const view of this.panels()) view.markHere(here);
  }

  private step(editor: Editor, dir: 1 | -1): void {
    const at = this.current();
    if (!at) return;
    const text = at.text;
    if (text === null) return void notify(NOT_READY);
    const next = stepTo(marksFor(at.coachings, text, null, (id) => isWithdrawn(this.store, id)).marks, editor.posToOffset(editor.getCursor('from')), dir);
    if (!next) return void notify('No writing notes in this note.');
    const range = { from: editor.offsetToPos(next.from), to: editor.offsetToPos(next.to) };
    editor.setSelection(range.from, range.to);
    editor.scrollIntoView(range, true);
    this.pick(at.path, next.id);
  }

  private async reveal(n: StoredNote, place?: number): Promise<void> {
    await this.goTo((text) => {
      const at = place === undefined ? anchor(n, text) : anchorsOf(n, text)[place] ?? null;
      if (at) this.select(n.id);
      return at;
    });
  }

  /** Go to the paragraph in the other note, as it is there now. */
  private async openRewritten(r: Rewritten, event: MouseEvent): Promise<void> {
    const file = this.app.vault.getFileByPath(r.path);
    if (!file) return void notify('That note is no longer there.');
    const target = Keymap.isModEvent(event);
    if (target && !this.viewOf(file)) await this.app.workspace.getLeaf(target).openFile(file);
    const view = await this.openView(file);
    const text = await this.textOf(file);
    if (!view || text === null) return void notify(NOT_READY);
    const at = placeIn(r, text);
    if (!at) return void notify('That paragraph has changed since, so the plugin cannot find it for certain.');
    this.selectIn(view, at);
  }

  /** The writer wants it forgotten where words were rewritten. */
  async forgetRewritten(): Promise<void> {
    await this.update(forgetTraces(this.store));
    this.elsewhere.clear();
    this.renderPanels();
  }

  private async revealPart(reading: Whole, part: number): Promise<void> {
    await this.goTo((text) => {
      const from = partsNow(reading.piece.parts, text)[part] ?? null;
      return from === null ? null : { from, to: from + (reading.piece.parts[part]?.opening.length ?? 0) };
    });
  }

  /** Select a place in the followed note, and go there. */
  private async goTo(find: (text: string) => { from: number; to: number } | null): Promise<void> {
    const view = this.followed && await this.openView(this.followed);
    const text = this.followed && await this.textOf(this.followed);
    if (!view || text === null) return;
    const at = find(text);
    if (at) this.selectIn(view, at);
  }

  private selectIn(view: MarkdownView, at: { from: number; to: number }): void {
    const range = { from: view.editor.offsetToPos(at.from), to: view.editor.offsetToPos(at.to) };
    view.editor.setSelection(range.from, range.to);
    view.editor.scrollIntoView(range, true);
    // Reading view does not follow the editor. It takes a line, also before it has drawn the note.
    if (view.getMode() === 'preview') view.setEphemeralState({ line: range.from.line });
    this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
  }
}

/** A Family's id as the writer reads it: `word-choice` is "Word choice". */
function familyName(id: string): string {
  const words = id.replace(/[-_]/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What happened to a file, where it is and what the writer can do. */
function problemOf(t: Trouble, all: Trouble[]): Problem {
  // Say only that notes are safe in a file if that file was written.
  const unsaved = all.filter((o) => o.kind === 'unsaved');
  if (t.kind === 'damaged') {
    const settings = t.settingsLost ? ' Check the server address and the model in the settings too.' : '';
    return {
      label: 'Saved notes',
      detail: `${t.part ? `Part of ${t.name}` : t.name} could not be read. The damaged file is kept as ${t.path}. ${t.found} ${t.found === 1 ? 'note was' : 'notes were'} loaded. If notes are missing, copy a good data.json into that folder, from a backup or another computer. Its notes are added to these.${settings}`,
      action: 'hide',
      path: t.path,
    };
  }
  // Node adds the call and the whole path to the reason. The path is here already.
  const [reason] = t.reason.split(/, \w+ '/);
  if (t.kind === 'locked') {
    const beside = unsaved.length ? '' : ' New notes are saved in another file beside it.';
    return { label: 'Saved notes', detail: `${t.path} cannot be opened or copied (${reason}). It is left as it is.${beside} Close other programs that use this file, or allow Obsidian to read it.`, action: 'look', path: t.path };
  }
  const isBeside = unsaved.length === 1 && t.path.endsWith('/data.json');
  const where = isBeside ? `Your last changes are saved in another file of the plugin, but not in ${t.path} (${reason}).` : `Your last changes are not in ${t.path} (${reason}). Keep Obsidian open.`;
  return { label: 'Saved notes', detail: `${where} Free some disk space, or allow Obsidian to write in that folder.`, action: 'look', path: t.path };
}
