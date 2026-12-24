// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
	defaultHighlightStyle,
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
			try {
				expect( unhighlightedMarkup( view, 90_000 ) ).toBe( 0 );
				for ( let i = 0; i < 10; i++ ) {
					view.dispatch( { changes: { from: 20 + i, insert: 'x' } } );
					// the rest of the parse, when a slow machine needs more than
					// the moment CodeMirror gives it for each change
					ensureParsed( view );
					expect( unhighlightedMarkup( view, 90_000 ) ).toBe( 0 );
				}
			} finally {
				remove();
			}
		}
	);
} );
