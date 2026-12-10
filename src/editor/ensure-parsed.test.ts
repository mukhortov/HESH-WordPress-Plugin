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
import { createEditor, ensureParsed, editorParseExtensions } from './editor';

function mount(
	doc: string,
	options: { withParseExtensions?: boolean } = {}
): EditorView {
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
				...( options.withParseExtensions === false
					? []
					: [ editorParseExtensions() ] ),
			],
		} ),
	} );
}

/**
 * Markup characters that the highlighter should wrap in spans.
 *
 * @param view Editor whose syntax tree to inspect.
 */
function unhighlightedMarkup( view: EditorView ): number {
	const tree = syntaxTree( view.state );
	const text = view.state.doc.toString();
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
	it( 'replaces a hollow incremental tree so markup is highlightable', () => {
		const doc = stressDoc();
		// Skip auto ensureParsed so we can observe the hollow InitViewport tree.
		const view = mount( doc, { withParseExtensions: false } );
		try {
			expect( unhighlightedMarkup( view ) ).toBeGreaterThan( 0 );

			ensureParsed( view, { refresh: true } );
			expect( syntaxTreeAvailable( view.state, doc.length ) ).toBe(
				true
			);
			expect( syntaxTree( view.state ).length ).toBe( doc.length );
			expect( unhighlightedMarkup( view ) ).toBe( 0 );
		} finally {
			view.destroy();
			view.dom.remove();
		}
	} );

	it( 'is idempotent when refresh is requested on an already-fixed tree', () => {
		const doc =
			`<!-- wp:paragraph -->\n<p>Hello <strong>world</strong></p>\n<!-- /wp:paragraph -->\n`.repeat(
				30
			);
		const view = mount( doc );
		try {
			ensureParsed( view, { refresh: true } );
			expect( syntaxTreeAvailable( view.state, doc.length ) ).toBe(
				true
			);
			ensureParsed( view, { refresh: true } );
			expect( unhighlightedMarkup( view ) ).toBe( 0 );
		} finally {
			view.destroy();
			view.dom.remove();
		}
	} );

	it( 'keeps markup highlightable after Auto-close HTML tags toggles language', async () => {
		const doc = stressDoc();
		const parent = document.createElement( 'div' );
		document.body.appendChild( parent );
		parent.style.height = '600px';
		parent.style.width = '800px';
		const editor = await createEditor( {
			parent,
			doc,
			settings: { ...defaultSettings, autoCloseTags: false },
		} );
		try {
			expect( unhighlightedMarkup( editor.view ) ).toBe( 0 );
			await editor.applySettings( {
				...defaultSettings,
				autoCloseTags: true,
			} );
			expect( unhighlightedMarkup( editor.view ) ).toBe( 0 );
			await editor.applySettings( {
				...defaultSettings,
				autoCloseTags: false,
			} );
			expect( unhighlightedMarkup( editor.view ) ).toBe( 0 );
		} finally {
			editor.destroy();
			parent.remove();
		}
	} );

	it( 'repairs a hollow tree after a document edit (keystroke)', async () => {
		const doc = stressDoc();
		const parent = document.createElement( 'div' );
		document.body.appendChild( parent );
		parent.style.height = '600px';
		parent.style.width = '800px';
		const editor = await createEditor( {
			parent,
			doc,
			settings: { ...defaultSettings },
		} );
		try {
			await Promise.resolve();
			expect( unhighlightedMarkup( editor.view ) ).toBe( 0 );

			// Typing used to leave hollow parseMixed overlays: LanguageState.apply
			// only works ~20ms, and ensureParsed could not dispatch mid-update.
			editor.view.dispatch( {
				changes: { from: 0, to: 0, insert: ' ' },
			} );
			await Promise.resolve();
			await Promise.resolve();
			expect( unhighlightedMarkup( editor.view ) ).toBe( 0 );

			editor.view.dispatch( {
				changes: { from: 0, to: 1, insert: '' },
			} );
			await Promise.resolve();
			await Promise.resolve();
			expect( unhighlightedMarkup( editor.view ) ).toBe( 0 );
		} finally {
			editor.destroy();
			parent.remove();
		}
	} );
} );
