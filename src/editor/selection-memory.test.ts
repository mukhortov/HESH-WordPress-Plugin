// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test } from 'vitest';
import { EditorView } from '@codemirror/view';
import { rememberSelection, restoreSelection } from './selection-memory';

// jsdom lays nothing out, so to the plugin these editors are hidden, like in
// the Classic editor's Visual tab or once the block editor left code view.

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
afterEach( () => localStorage.clear() );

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
