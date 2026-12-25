/**
 * The block editor's Code Editor: CodeMirror replaces the post content
 * textarea while the editor is in code view.
 */
import domReady from '@wordpress/dom-ready';
import { dispatch, select, subscribe } from '@wordpress/data';
import { Annotation, Transaction } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { createEditor, type Editor } from '../editor/editor';
import { minimalChange } from '../editor/diff';
import {
	rememberSelection,
	restoreSelection,
} from '../editor/selection-memory';
import {
	getSettings,
	subscribe as subscribeToSettings,
} from '../settings/store';
import { mountSettingsMenu } from '../settings/SettingsMenu';
import './index.scss';
import '../settings/settings.scss';

interface EditorSelectors {
	getCurrentPostType: () => string | null;
	getCurrentPostId: () => number | string | null;
	/** The post as last loaded or saved, an empty object if there is none. */
	getCurrentPost: () => { id?: number | string };
	getEditedPostContent: () => string;
	getEditorSettings: () => { richEditingEnabled: boolean };
	/** core/editor since WordPress 6.6 */
	getEditorMode?: () => string;
}

interface NoticesSelectors {
	getNotices: () => { status: string; type: string }[];
}

interface CoreSelectors {
	getEntityRecordEdits: (
		kind: string,
		name: string,
		key: number | string
	) => unknown;
}

interface CoreActions {
	editEntityRecord: (
		kind: string,
		name: string,
		key: number | string,
		edits: Record< string, unknown >
	) => void;
}

// The textarea keeps its class from WordPress 6.5 (inside .edit-post-text-editor__body)
// to 7.x (inside .editor-text-editor__body).
const textareaSelector =
	'.editor-text-editor__body textarea.editor-post-text-editor, .edit-post-text-editor__body textarea.editor-post-text-editor';
const toolbarSelector =
	'.editor-text-editor__toolbar, .edit-post-text-editor__toolbar';

const editorStore = () => select( 'core/editor' ) as unknown as EditorSelectors;

function editorMode(): string {
	const store = editorStore();
	// With the visual editor disabled in the user's profile, WordPress shows the
	// code editor whichever mode is stored, and no button to switch.
	if ( ! store.getEditorSettings().richEditingEnabled ) {
		return 'text';
	}
	if ( typeof store.getEditorMode === 'function' ) {
		return store.getEditorMode();
	}
	// WordPress 6.5
	return (
		select( 'core/edit-post' ) as unknown as { getEditorMode: () => string }
	 ).getEditorMode();
}

interface Entity {
	type: string;
	id: number | string;
}

function currentPost(): Entity | null {
	const store = editorStore();
	const type = store.getCurrentPostType();
	const id = store.getCurrentPostId();
	return type && id ? { type, id } : null;
}

const isSameEntity = ( a: Entity | null, b: Entity | null ) =>
	!! a && !! b && a.type === b.type && a.id === b.id;

/** Marks transactions that bring in content changed outside CodeMirror. */
const fromStore = Annotation.define< boolean >();

interface Session {
	/**
	 * The post or template CodeMirror holds. The block editor can switch to
	 * another one in the same textarea (going back from a template to the post).
	 */
	entity: Entity;
	textarea: HTMLTextAreaElement;
	editor: Editor;
	container: HTMLElement;
	cleanup: () => void;
	/** The content CodeMirror and the store last agreed on. */
	synced: string;
	/**
	 * Saved post and edits objects last seen, cheap to compare before
	 * serializing the post. Either can change without the other: a post without
	 * edits has none before and after a newer version of it is loaded.
	 */
	saved: unknown;
	edits: unknown;
}

let session: Session | null = null;
let starting: HTMLTextAreaElement | null = null;
// textareas CodeMirror failed to start on, which keep core's editor
const failed = new WeakSet< HTMLTextAreaElement >();

// Write every change to the post the way core's code editor textarea does.
// The block editor parses the blocks from the content again when it needs them.
function push( content: string ): void {
	if ( ! session ) {
		return;
	}
	const { entity } = session;
	session.synced = content;
	( dispatch( 'core' ) as unknown as CoreActions ).editEntityRecord(
		'postType',
		entity.type,
		entity.id,
		{
			content,
			blocks: undefined,
			selection: undefined,
		}
	);
}

// Bring in changes made outside CodeMirror: the toolbar undo button,
// content filtered by the server on save, another plugin editing the post.
function pull(): void {
	if ( ! session ) {
		return;
	}
	const { entity } = session;
	// getEditedPostContent() is the current entity's, start again for the new one
	if ( ! isSameEntity( entity, currentPost() ) ) {
		reconcile();
		return;
	}
	const edits = (
		select( 'core' ) as unknown as CoreSelectors
	 ).getEntityRecordEdits( 'postType', entity.type, entity.id );
	const saved = editorStore().getCurrentPost();
	// without an ID the post is gone (moved to the trash), not empty
	if (
		! saved.id ||
		( saved === session.saved && edits === session.edits )
	) {
		return;
	}
	session.saved = saved;
	session.edits = edits;
	const content = editorStore().getEditedPostContent();
	if ( content === session.synced ) {
		return;
	}
	session.synced = content;
	const { view } = session.editor;
	const current = view.state.doc.toString();
	// Posts from the Classic editor have \r\n line ends, CodeMirror's document
	// has \n. Compared as they are, a \r left at the end of the change would
	// become a line of its own.
	const text = content.replace( /\r\n?/g, '\n' );
	if ( text === current ) {
		return;
	}
	view.dispatch( {
		changes: minimalChange( current, text ),
		annotations: [
			fromStore.of( true ),
			Transaction.addToHistory.of( false ),
		],
	} );
}

// Store updates can arrive while CodeMirror is still applying the change that
// caused them, so look at them once that is done.
let pullScheduled = false;
function schedulePull(): void {
	if ( pullScheduled ) {
		return;
	}
	pullScheduled = true;
	queueMicrotask( () => {
		pullScheduled = false;
		pull();
	} );
}

const pushChanges = EditorView.updateListener.of( ( update ) => {
	if (
		update.docChanged &&
		! update.transactions.every( ( tr ) => tr.annotation( fromStore ) )
	) {
		push( update.state.doc.toString() );
	}
} );

// CodeMirror keeps its own undo history, so the block editor's undo and redo
// shortcuts must not also revert the post. Nor does a key CodeMirror has
// handled run a block editor shortcut as well: with Emacs keys, Ctrl+S
// searches and must not also save the post. The listener is on the whole
// editor, panels included (search, Vim's command line), and outside
// CodeMirror's own handlers, which stop once its keymap has handled a key.
function isUndoOrRedo( event: KeyboardEvent ): boolean {
	const key = event.key.toLowerCase();
	return ( event.ctrlKey || event.metaKey ) && ( key === 'z' || key === 'y' );
}

// Block editor shortcuts that CodeMirror's default keys handle only some of
// the time, so they would work or not depending on where the cursor is:
// Ctrl/Cmd+Shift+\ (distraction free; CodeMirror jumps to the matching
// bracket when there is one) and, on Macs, Ctrl+Option+H (keyboard shortcuts;
// CodeMirror deletes the word before the cursor). Both get them, as before.
function isSharedShortcut( event: KeyboardEvent ): boolean {
	return (
		( event.code === 'Backslash' &&
			event.shiftKey &&
			! event.altKey &&
			( event.ctrlKey || event.metaKey ) ) ||
		( event.code === 'KeyH' &&
			event.ctrlKey &&
			event.altKey &&
			! event.metaKey &&
			! event.shiftKey &&
			/Mac/.test( navigator.platform ) )
	);
}

const keepKeysInCodeMirror = ViewPlugin.define( ( view ) => {
	const onKeyDown = ( event: KeyboardEvent ) => {
		if (
			( event.defaultPrevented && ! isSharedShortcut( event ) ) ||
			isUndoOrRedo( event )
		) {
			event.stopPropagation();
		}
	};
	view.dom.addEventListener( 'keydown', onKeyDown );
	return {
		destroy: () => view.dom.removeEventListener( 'keydown', onKeyDown ),
	};
} );

// core's "Editing code" bar sticks over the top of the scrolling area
function stickyToolbarHeight( textarea: HTMLTextAreaElement ): number {
	const toolbar = textarea
		.closest( '.editor-text-editor, .edit-post-text-editor' )
		?.querySelector< HTMLElement >( toolbarSelector );
	return toolbar && getComputedStyle( toolbar ).position === 'sticky'
		? toolbar.offsetHeight
		: 0;
}

function mountSettings(
	textarea: HTMLTextAreaElement,
	container: HTMLElement
): () => void {
	const toolbar = textarea
		.closest( '.editor-text-editor, .edit-post-text-editor' )
		?.querySelector( toolbarSelector );
	const slot = document.createElement( 'div' );
	slot.className = toolbar ? 'hesh-toolbar-settings' : 'hesh-settings-row';
	if ( toolbar ) {
		toolbar.insertBefore( slot, toolbar.lastElementChild );
	} else {
		container.prepend( slot );
	}
	const unmount = mountSettingsMenu( slot );
	return () => {
		unmount();
		slot.remove();
	};
}

// Whether code view has opened since the page loaded.
let opened = false;

// A notice at the top of the page, such as WordPress's offer to restore a newer
// version of the post. Opening the post shouldn't scroll away from it.
function hasWarning(): boolean {
	const store = select( 'core/notices' ) as unknown as
		NoticesSelectors | undefined;
	return !! store
		?.getNotices()
		.some(
			( { status, type } ) => status === 'warning' && type !== 'snackbar'
		);
}

async function start( textarea: HTMLTextAreaElement ): Promise< void > {
	const post = currentPost();
	if ( ! post ) {
		return;
	}
	starting = textarea;
	const container = document.createElement( 'div' );
	container.className = 'hesh-block-editor';
	const content = editorStore().getEditedPostContent();
	const postId = Number( post.id ) || 0;
	let editor: Editor;
	try {
		editor = await createEditor( {
			parent: container,
			doc: content,
			settings: getSettings(),
			stickyTop: () => stickyToolbarHeight( textarea ),
			extensions: [
				pushChanges,
				keepKeysInCodeMirror,
				rememberSelection( postId ),
			],
		} );
	} finally {
		if ( starting === textarea ) {
			starting = null;
		}
	}
	// the user may have left code view, or opened another entity, while the
	// theme or keymap loaded
	if (
		! textarea.isConnected ||
		editorMode() !== 'text' ||
		! isSameEntity( post, currentPost() )
	) {
		editor.destroy();
		queueMicrotask( reconcile );
		return;
	}
	// React writes each change into core's hidden textarea. With dir="auto" the
	// browser works out the direction of the whole post on every write, which
	// takes seconds in a large post, so it goes while the textarea is hidden.
	const dir = textarea.getAttribute( 'dir' );
	const restoreDir = () => {
		if ( dir !== null ) {
			textarea.setAttribute( 'dir', dir );
		}
	};
	let unmountSettings = () => {};
	try {
		textarea.after( container );
		textarea.classList.add( 'hesh-hidden' );
		textarea.removeAttribute( 'dir' );
		unmountSettings = mountSettings( textarea, container );
	} catch ( error ) {
		// leave core's textarea as it was
		unmountSettings();
		container.remove();
		restoreDir();
		textarea.classList.remove( 'hesh-hidden' );
		editor.destroy();
		throw error;
	}
	const unsubscribeSettings = subscribeToSettings( ( state ) => {
		editor.applySettings( state.settings );
	} );
	session = {
		entity: post,
		textarea,
		editor,
		container,
		synced: content,
		saved: null,
		edits: null,
		cleanup() {
			unsubscribeSettings();
			unmountSettings();
			restoreDir();
			textarea.classList.remove( 'hesh-hidden' );
		},
	};
	pull(); // anything typed into the textarea while CodeMirror loaded
	restoreSelection( editor.view, postId, opened || ! hasWarning() );
	opened = true;
}

function stop(): void {
	if ( ! session ) {
		return;
	}
	const { editor, container, cleanup } = session;
	session = null;
	// first, it saves the scroll position, which the textarea coming back changes
	editor.destroy();
	cleanup();
	container.remove();
}

// Start or stop to match the current editor mode and textarea. React may also
// replace the textarea without a mode change, so this runs on DOM changes too.
function reconcile(): void {
	const textarea =
		currentPost() && editorMode() === 'text'
			? document.querySelector< HTMLTextAreaElement >( textareaSelector )
			: null;
	if (
		session &&
		( session.textarea !== textarea ||
			! isSameEntity( session.entity, currentPost() ) )
	) {
		stop();
	}
	if (
		! session &&
		textarea &&
		starting !== textarea &&
		! failed.has( textarea )
	) {
		start( textarea ).catch( ( error ) => {
			failed.add( textarea );
			// eslint-disable-next-line no-console
			console.error(
				'HTML Editor Syntax Highlighter could not start:',
				error
			);
		} );
	}
	watchDom( editorMode() === 'text' );
}

let observer: MutationObserver | null = null;

function watchDom( watch: boolean ): void {
	if ( ! watch ) {
		observer?.disconnect();
		observer = null;
		return;
	}
	if ( observer ) {
		return;
	}
	observer = new MutationObserver( ( records ) => {
		// CodeMirror's own DOM changes on every keystroke, skip those
		if (
			records.some(
				( record ) => ! session?.container.contains( record.target )
			)
		) {
			reconcile();
		}
	} );
	observer.observe( document.body, { childList: true, subtree: true } );
}

domReady( () => {
	let mode: string | null = null;
	subscribe( () => {
		if ( ! currentPost() ) {
			return;
		}
		const nextMode = editorMode();
		if (
			nextMode !== mode ||
			( session && ! isSameEntity( session.entity, currentPost() ) )
		) {
			mode = nextMode;
			reconcile();
		} else {
			schedulePull();
		}
	} );
	reconcile();
} );
