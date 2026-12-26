// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
	defaultHighlightStyle,
	forceParsing,
	syntaxHighlighting,
	syntaxTree,
	syntaxTreeAvailable,
} from '@codemirror/language';
import { highlightTree, classHighlighter } from '@lezer/highlight';
import { wordpressPost } from '../lang-shortcode';
import { defaultSettings } from '../settings/settings';
import { createEditor, ensureParsed } from './editor';

function mount( doc: string ): EditorView {
	const parent = document.createElement( 'div' );
	document.body.appendChild( parent );
	parent.style.height = '600px';
	parent.style.width = '800px';
	return new EditorView( {
		parent,
		state: EditorState.create( {
			doc,
			extensions: [
				wordpressPost(),
				syntaxHighlighting( defaultHighlightStyle ),
			],
		} ),
	} );
}

/**
 * Markup characters that the highlighter should wrap in spans.
 *
 * @param view Editor whose syntax tree to inspect.
 * @param upto Where to stop looking, the end of the document by default.
 */
function unhighlightedMarkup( view: EditorView, upto?: number ): number {
	const tree = syntaxTree( view.state );
	const text = view.state.doc.sliceString( 0, upto );
	const covered = new Uint8Array( text.length );
	highlightTree( tree, classHighlighter, ( from, to ) => {
		for ( let i = from; i < to; i++ ) {
			covered[ i ] = 1;
		}
	} );
	let uncovered = 0;
	for ( let i = 0; i < text.length; i++ ) {
		if ( ( text[ i ] === '<' || text[ i ] === '>' ) && ! covered[ i ] ) {
			uncovered++;
		}
	}
	return uncovered;
}

function stressDoc(): string {
	const chunks: string[] = [];
	for ( let i = 1; i <= 40; i++ ) {
		chunks.push(
			`<section class="s" data-i="${ i }"><div class="e" data-n="${ i }" /><p>Строка ${ i } / Γραμμή ${ i }</p></section>`
		);
	}
	return (
		`<!-- wp:heading -->\n<h2 class="wp-block-heading">Stress</h2>\n<!-- /wp:heading -->\n` +
		`<div class="wrap">\n  <div class="empty" data-bg="1" />\n` +
		`  <div class="блок" title=“Заголовок”>\n` +
		`    <p>Кириллица</p>\n` +
		`    [gallery title=”тест” ids="2"]\n` +
		`    <div class="ενότητα" title=«Δοκιμή»><p>Ελληνικά</p></div>\n` +
		`  </div>\n</div>\n` +
		chunks.join( '\n' )
	);
}

/**
 * Makes every look at the clock take some time, like on a slow computer.
 *
 * @param step Milliseconds that pass each time.
 */
function slowClock( step: number ) {
	let now = Date.now();
	vi.spyOn( Date, 'now' ).mockImplementation( () => ( now += step ) );
}

afterEach( () => {
	vi.restoreAllMocks();
	vi.useRealTimers();
} );

describe( 'ensureParsed', () => {
	it( 'highlights a post CodeMirror has only started to parse', () => {
		const doc = stressDoc();
		const view = mount( doc );
		try {
			expect( unhighlightedMarkup( view ) ).toBeGreaterThan( 0 );

			ensureParsed( view );
			expect( syntaxTreeAvailable( view.state, doc.length ) ).toBe(
				true
			);
			expect( unhighlightedMarkup( view ) ).toBe( 0 );
		} finally {
			view.destroy();
			view.dom.remove();
		}
	} );
} );

describe( 'createEditor', () => {
	async function create( doc: string ) {
		const parent = document.createElement( 'div' );
		document.body.appendChild( parent );
		const editor = await createEditor( {
			parent,
			doc,
			settings: defaultSettings,
		} );
		return {
			editor,
			remove() {
				editor.destroy();
				parent.remove();
			},
		};
	}

	it( 'keeps markup highlighted when Auto-close HTML tags is switched', async () => {
		const { editor, remove } = await create( stressDoc() );
		try {
			expect( unhighlightedMarkup( editor.view ) ).toBe( 0 );
			for ( const autoCloseTags of [ true, false ] ) {
				await editor.applySettings( {
					...defaultSettings,
					autoCloseTags,
				} );
				expect( unhighlightedMarkup( editor.view ) ).toBe( 0 );
			}
		} finally {
			remove();
		}
	} );

	// posts over 100,000 characters stayed plain text
	it.each( [ 5_000, 130_000 ] )(
		'keeps the markup of a post of %i characters highlighted while typing',
		async ( size ) => {
			const block =
				'<h2>Title</h2>\n<p class="a">Some <a href="#">text</a></p>\n<ul>\n<li>one</li>\n</ul>\n';
			const { editor, remove } = await create(
				block.repeat( Math.ceil( size / block.length ) )
			);
			const { view } = editor;
			const parse = () =>
				vi.waitUntil( () => forceParsing( view, 90_000, 250 ), 4000 );
			try {
				await parse();
				expect( unhighlightedMarkup( view, 90_000 ) ).toBe( 0 );
				for ( let i = 0; i < 10; i++ ) {
					view.dispatch( { changes: { from: 20 + i, insert: 'x' } } );
					await parse();
					expect( unhighlightedMarkup( view, 90_000 ) ).toBe( 0 );
				}
			} finally {
				remove();
			}
		}
	);

	it( 'highlights the visible code first when a post opens', async () => {
		slowClock( 0.3 );
		const { editor, remove } = await create( stressDoc().repeat( 40 ) );
		const { view } = editor;
		try {
			expect( unhighlightedMarkup( view, view.viewport.to ) ).toBe( 0 );
		} finally {
			remove();
		}
	} );

	it( 'stays highlighted when parsing an edit takes a slow computer a while', async () => {
		const { editor, remove } = await create( stressDoc() );
		const { view } = editor;
		try {
			slowClock( 0.08 );
			for ( let i = 0; i < 5; i++ ) {
				view.dispatch( { changes: { from: 20, insert: 'x' } } );
				expect( unhighlightedMarkup( view, view.viewport.to ) ).toBe(
					0
				);
			}
		} finally {
			remove();
		}
	} );

	it( 'highlights the visible code even after the background parser gave up', async () => {
		vi.useFakeTimers();
		const { editor, remove } = await create( stressDoc() );
		const { view } = editor;
		try {
			// so slow that the background parser uses up its 3 seconds
			slowClock( 40 );
			view.dispatch( { changes: { from: 20, insert: 'x' } } );
			expect(
				unhighlightedMarkup( view, view.viewport.to )
			).toBeGreaterThan( 0 );
			await vi.runAllTimersAsync();
			expect( unhighlightedMarkup( view, view.viewport.to ) ).toBe( 0 );
		} finally {
			remove();
		}
	} );

	it( 'keeps invisible characters in place when text above the visible code changes', async () => {
		const lines = Array.from(
			{ length: 600 },
			( _, i ) => `<p>${ i }</p>`
		);
		lines[ 300 ] = '\u200b' + lines[ 300 ];
		const { editor, remove } = await create( lines.join( '\n' ) );
		const { view } = editor;
		try {
			const position = () =>
				view.state.doc.toString().indexOf( '\u200b' );
			view.dispatch( {
				effects: EditorView.scrollIntoView( position(), {
					y: 'center',
				} ),
			} );
			expect( view.viewport.from ).toBeGreaterThan( 100 );
			const marker = () => view.dom.querySelector( '.cm-specialChar' )!;
			expect( view.posAtDOM( marker() ) ).toBe( position() );

			// moves the line break before the character to where that was
			view.dispatch( { changes: { from: 5, insert: 'x' } } );
			expect( view.posAtDOM( marker() ) ).toBe( position() );
		} finally {
			remove();
		}
	} );
} );
