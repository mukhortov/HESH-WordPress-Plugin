// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { EditorView } from '@codemirror/view';
import { rememberSelection, restoreSelection } from './selection-memory';

// jsdom lays nothing out, so to the plugin these editors are hidden, like in
// the Classic editor's Visual tab or once the block editor left code view.

// jsdom has no Range.getClientRects, which CodeMirror measures text with.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

const key = 'hesh-selection-7';
const place = { anchor: 12, head: 12, top: 9, offset: 57.5 };

const open = () =>
	new EditorView( {
		parent: document.body,
		doc: 'line one\nline two\nline three',
		extensions: rememberSelection( 7 ),
	} );
const stored = () => JSON.parse( localStorage.getItem( key )! );

beforeEach( () => localStorage.setItem( key, JSON.stringify( place ) ) );
afterEach( () => {
	localStorage.clear();
	vi.restoreAllMocks();
} );

test( 'leaves the saved place alone when the editor closes before it opened', () => {
	open().destroy();
	expect( stored() ).toEqual( place );
} );

test( 'keeps the scroll position while the editor is hidden', () => {
	const view = open();
	restoreSelection( view, 7 );
	view.dispatch( { selection: { anchor: 3 } } );
	view.destroy();
	expect( stored() ).toEqual( { ...place, anchor: 3, head: 3 } );
} );

test.each( [ 'wheel', 'touchmove', 'pointerdown', 'keydown' ] )(
	'does not scroll back once the user scrolls (%s)',
	async ( type ) => {
		const page = document.documentElement;
		page.scrollTop = 0;
		const view = open();
		vi.spyOn( view.dom, 'getClientRects' ).mockReturnValue( [
			new DOMRect(),
		] as unknown as DOMRectList );
		// always 100px too low, so that every frame scrolls
		vi.spyOn( view, 'coordsAtPos' ).mockReturnValue( {
			top: place.offset + 100,
			bottom: 0,
			left: 0,
			right: 0,
		} );
		restoreSelection( view, 7 );
		await vi.waitUntil( () => page.scrollTop > 0, { interval: 1 } );
		window.dispatchEvent( new Event( type ) );
		page.scrollTop = 1000;
		await new Promise( ( resolve ) => setTimeout( resolve, 150 ) );
		expect( page.scrollTop ).toBe( 1000 );
		view.destroy();
	}
);
