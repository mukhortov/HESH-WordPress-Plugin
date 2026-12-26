import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TreeCursor, TreeFragment, IterMode, type Tree } from '@lezer/common';
import {
	classHighlighter,
	highlightTree,
	tagHighlighter,
	tags,
} from '@lezer/highlight';
import { shortcodeLanguage, unmatchedCloseTags, wordpressPost } from './index';

// the "Sample Text for testing" block in README.md
const readme = readFileSync(
	new URL( '../../README.md', import.meta.url ),
	'utf8'
);
const sample = /## Sample Text for testing[\s\S]*?```HTML\n([\s\S]*?)```/.exec(
	readme
)![ 1 ];

const shortcodeParser = shortcodeLanguage.parser;
const mixedParser = wordpressPost().language.parser;

// The top-level shortcode nodes, as `Name text` lines.
function shortcodeNodes( text: string ): string[] {
	const nodes: string[] = [];
	const cursor = shortcodeParser.parse( text ).cursor();
	if ( cursor.firstChild() ) {
		do {
			if ( cursor.name !== 'Text' ) {
				nodes.push(
					`${ cursor.name } ${ text.slice( cursor.from, cursor.to ) }`
				);
			}
		} while ( cursor.nextSibling() );
	}
	return nodes;
}

// Highlight classes for each highlighted token, as `class: text` lines.
function highlights(
	text: string,
	tree = mixedParser.parse( text )
): string[] {
	const tokens: string[] = [];
	highlightTree( tree, classHighlighter, ( from, to, classes ) =>
		tokens.push( `${ classes }: ${ text.slice( from, to ) }` )
	);
	return tokens;
}

// Names of the nodes around the nth `search` in `text`, innermost first.
function nodePath(
	tree: Tree,
	text: string,
	search: string,
	nth = 0
): string[] {
	let pos = -1;
	for ( let i = 0; i <= nth; i++ ) {
		pos = text.indexOf( search, pos + 1 );
	}
	if ( pos < 0 ) {
		throw new Error( `"${ search }" not found` );
	}
	const path: string[] = [];
	for (
		let node: ReturnType< Tree[ 'resolveInner' ] > | null =
			tree.resolveInner( pos, 1 );
		node;
		node = node.parent
	) {
		path.push( node.name );
	}
	return path;
}

function unmatched( text: string ): string[] {
	return unmatchedCloseTags( shortcodeParser.parse( text ), text ).map(
		( { from, to } ) => text.slice( from, to )
	);
}

describe( 'shortcode parser on the README sample', () => {
	it( 'finds the shortcodes, escapes and More tags', () => {
		expect( shortcodeNodes( sample ) ).toEqual( [
			'OpenTag [shortcode attribute="value" standAloneAttribute bool=true int=42 ]',
			'OpenTag [oneliner noquotes=stringvaluewithnospaces]',
			`SelfClosingTag [self-closing-syntax html='<label class="name">Label</label>' /]`,
			'EscapedShortcode [[escapedshortcode]]',
			'OpenTag [brackets that-dont-count]',
			'CloseTag [/shortcode]',
			'WordPressComment <!--more WordPress More Tag Text -->',
			'WordPressComment <!--noteaser-->',
			'WordPressComment <!--nextpage-->',
			'CloseTag [/matchlessEndTag]',
			`OpenTag [shortcode no_square_brackets='aa[<div here="whatever" adn=" ></div>]aaa']`,
			'SelfClosingTag [no/special|characters\\in*shortcode^names or.attribute`names=error /]',
		] );
	} );

	it( 'highlights shortcode names, attributes and values', () => {
		const tokens = highlights( sample );
		expect( tokens ).toEqual(
			expect.arrayContaining( [
				'tok-typeName: shortcode',
				'tok-propertyName: attribute',
				'tok-string: "value"',
				'tok-propertyName: standAloneAttribute',
				'tok-string: true',
				'tok-string: 42',
				'tok-punctuation: /]',
				'tok-punctuation: [/',
			] )
		);
	} );

	it( 'keeps HTML inside a quoted attribute as one value', () => {
		const tokens = highlights( sample );
		expect( tokens ).toContain(
			`tok-string: '<label class="name">Label</label>'`
		);
		expect( tokens ).not.toContain( 'tok-typeName: label' );
	} );

	it( 'marks invalid names and values', () => {
		expect( highlights( sample ) ).toEqual(
			expect.arrayContaining( [
				`tok-invalid: 'aa[<div here="whatever" adn=" ></div>]aaa'`,
				'tok-invalid: no/special|characters\\in*shortcode^names',
				'tok-invalid: or.attribute`names',
			] )
		);
	} );

	it( 'flags the closing tag without an opening tag', () => {
		expect( unmatched( sample ) ).toEqual( [ '[/matchlessEndTag]' ] );
	} );

	it( 'leaves square brackets in CSS and JavaScript alone', () => {
		const tree = mixedParser.parse( sample );
		expect( nodePath( tree, sample, '[attribute="value"]' ) ).toContain(
			'StyleSheet'
		);
		expect( nodePath( tree, sample, "['valueone'" ) ).toContain( 'Script' );
	} );

	it( 'leaves comments and PHP blocks to the HTML parser', () => {
		const tree = mixedParser.parse( sample );
		expect( nodePath( tree, sample, '[shortcode]-->' ) ).toContain(
			'Comment'
		);
		expect( nodePath( tree, sample, '[shortcode] \n\t<div' ) ).toContain(
			'ProcessingInst'
		);
	} );

	it( 'highlights More tags as meta and escaped shortcodes as comments', () => {
		expect( highlights( sample ) ).toEqual(
			expect.arrayContaining( [
				'tok-meta: <!--more WordPress More Tag Text -->',
				'tok-meta: <!--nextpage-->',
				'tok-comment: [[escapedshortcode]]',
				'tok-comment: <!--HTML comment-->',
			] )
		);
	} );
} );

describe( 'shortcode parser edge cases', () => {
	it( 'treats brackets that cannot start a shortcode as text', () => {
		expect(
			shortcodeNodes( '[ spaced] [] [/ x] [unclosed and text' )
		).toEqual( [] );
		expect( shortcodeNodes( '[note <strong>bold</strong>]' ) ).toEqual(
			[]
		);
		expect( shortcodeNodes( 'a [b="never closed]' ) ).toEqual( [] );
	} );

	it( 'does not look for shortcodes inside HTML tags', () => {
		expect(
			shortcodeNodes( '<a href="[url]" title=\'x > [y]\'>[link]</a>' )
		).toEqual( [ 'OpenTag [link]' ] );
	} );

	it( 'lets an HTML element span a shortcode', () => {
		const text = '<div class="a">[gallery ids="1,2"]</div>';
		const tree = mixedParser.parse( text );
		const close = nodePath( tree, text, '</div>' );
		expect( close.slice( 0, 4 ) ).toEqual( [
			'StartCloseTag',
			'CloseTag',
			'Element',
			'Document',
		] );
		expect( highlights( text ) ).not.toContain( 'tok-invalid: </div>' );
	} );

	it( 'parses multi-line shortcodes and positional values', () => {
		expect(
			shortcodeNodes( '[video\n\twidth="640"\n\tsrc=\'a.mp4\'\n]' )
		).toEqual( [ 'OpenTag [video\n\twidth="640"\n\tsrc=\'a.mp4\'\n]' ] );
		expect( highlights( '[foo "positional" bar]' ) ).toEqual( [
			'tok-punctuation: [',
			'tok-typeName: foo',
			'tok-string: "positional"',
			'tok-propertyName: bar',
			'tok-punctuation: ]',
		] );
	} );

	it( 'keeps a slash inside unquoted values', () => {
		expect( highlights( '[embed url=https://example.com/a/]' ) ).toContain(
			'tok-string: https://example.com/a'
		);
	} );

	it( 'matches closing tags like the 2.5.0 mode', () => {
		expect( unmatched( '[a][b][/a][/b]' ) ).toEqual( [ '[/b]' ] );
		expect( unmatched( '[a][b][/b][/a]' ) ).toEqual( [] );
		expect( unmatched( '[/a][a]' ) ).toEqual( [ '[/a]' ] );
		expect( unmatched( '[a/][/a]' ) ).toEqual( [ '[/a]' ] );
	} );

	it( 'handles empty and plain documents', () => {
		expect( shortcodeNodes( '' ) ).toEqual( [] );
		expect( highlights( '<p>Hello</p>' ) ).toEqual( [
			'tok-punctuation: <',
			'tok-typeName: p',
			'tok-punctuation: >',
			'tok-punctuation: </',
			'tok-typeName: p',
			'tok-punctuation: >',
		] );
	} );

	it( 'does not treat digit-led brackets as shortcodes', () => {
		expect( shortcodeNodes( '<p>Item [0] and [1]</p>' ) ).toEqual( [] );
		expect( shortcodeNodes( '[_private][gallery]' ) ).toEqual( [
			'OpenTag [_private]',
			'OpenTag [gallery]',
		] );
	} );

	it( 'keeps highlighting when markup contains Cyrillic or Greek text', () => {
		const russian = `<div class="блок" title="Заголовок"><p>Привет <strong>мир</strong></p><a href="/страница">Ссылка</a></div>`;
		const greek = `<div class="ενότητα"><p>Γειά σου <em>κόσμε</em></p></div>`;
		expect( highlights( russian ) ).toEqual(
			expect.arrayContaining( [
				'tok-typeName: div',
				'tok-typeName: p',
				'tok-typeName: strong',
				'tok-typeName: a',
				'tok-string: "блок"',
				'tok-string: "Заголовок"',
			] )
		);
		expect( highlights( greek ) ).toEqual(
			expect.arrayContaining( [
				'tok-typeName: div',
				'tok-typeName: p',
				'tok-typeName: em',
				'tok-string: "ενότητα"',
			] )
		);
		expect( highlights( russian ) ).not.toContainEqual(
			expect.stringMatching( /^tok-invalid:/ )
		);
		expect( highlights( greek ) ).not.toContainEqual(
			expect.stringMatching( /^tok-invalid:/ )
		);
	} );

	it( 'recognises Cyrillic shortcode names and attribute names', () => {
		expect( shortcodeNodes( '[галерея ids="1"][/галерея]' ) ).toEqual( [
			'OpenTag [галерея ids="1"]',
			'CloseTag [/галерея]',
		] );
		expect( highlights( '[gallery название="тест" ids="1"]' ) ).toEqual(
			expect.arrayContaining( [
				'tok-typeName: gallery',
				'tok-propertyName: название',
				'tok-string: "тест"',
			] )
		);
		expect( highlights( '[gallery название="тест"]' ) ).not.toContain(
			'tok-invalid: название'
		);
	} );

	it( 'does not look for shortcodes inside typographic-quoted attributes', () => {
		const text = `<div title=“текст [gallery] ещё” class="x"><p>После</p></div>`;
		expect( shortcodeNodes( text ) ).toEqual( [] );
		expect( highlights( text ) ).toEqual(
			expect.arrayContaining( [ 'tok-typeName: div', 'tok-typeName: p' ] )
		);
	} );

	it( 'does not let same-character curly quotes hide later shortcodes', () => {
		// Pastes often use ”…” or “…” with the same code point twice; treating
		// only the paired opposite as a closer used to swallow the rest of the
		// document in skipHtml (#121 follow-up).
		const bothClose = `<div title=”текст”></div>[gallery]<p>После</p>`;
		const bothOpen = `<div title=“текст“></div>[gallery]<p>После</p>`;
		expect( shortcodeNodes( bothClose ) ).toEqual( [
			'OpenTag [gallery]',
		] );
		expect( shortcodeNodes( bothOpen ) ).toEqual( [ 'OpenTag [gallery]' ] );
		expect( highlights( bothClose ) ).toEqual(
			expect.arrayContaining( [
				'tok-typeName: gallery',
				'tok-typeName: p',
			] )
		);
	} );

	it( 'parses shortcode attributes delimited by the same curly quote', () => {
		expect( shortcodeNodes( `[gallery title=”тест”]` ) ).toEqual( [
			'OpenTag [gallery title=”тест”]',
		] );
		expect( shortcodeNodes( `[gallery title=“тест”]` ) ).toEqual( [
			'OpenTag [gallery title=“тест”]',
		] );
	} );

	it( 'keeps typographic apostrophes inside unquoted values as text', () => {
		expect( shortcodeNodes( `[gallery title=don’t]` ) ).toEqual( [
			'OpenTag [gallery title=don’t]',
		] );
		const html = `<div title=don’t></div>[gallery]<p>После</p>`;
		expect( shortcodeNodes( html ) ).toEqual( [ 'OpenTag [gallery]' ] );
		expect( highlights( html ) ).toEqual(
			expect.arrayContaining( [
				'tok-typeName: gallery',
				'tok-typeName: p',
			] )
		);
	} );

	it( 'keeps page-builder self-closing divs from nesting the rest of the document', () => {
		const text = `<div class="wrap">
  <div class="empty" data-bg="1" />
  <div class="col"><p>Hi</p></div>
</div>`;
		const tree = mixedParser.parse( text );
		// First </div> closes col under wrap. Without selfClosingTags, the empty
		// div stays open and col nests inside it (an extra Element in the path).
		expect( nodePath( tree, text, '</div>' ).slice( 0, 5 ) ).toEqual( [
			'StartCloseTag',
			'CloseTag',
			'Element',
			'Element',
			'Document',
		] );
		expect( highlights( text ) ).not.toContain( 'tok-invalid: div' );
	} );
} );

describe( 'incremental parsing', () => {
	// Reusing the old tree after an edit must give the same tree as parsing from scratch,
	// which only holds if the tokenizers report how far ahead they looked.
	it( 'matches a full parse after edits anywhere in the sample', () => {
		const tree = shortcodeParser.parse( sample );
		const mismatches: string[] = [];
		const inserts = [
			'[',
			']',
			'"',
			"'",
			'<',
			'>',
			'<!--',
			'-->',
			'<script>',
			'\n',
			'[[',
		];
		for ( let pos = 0; pos <= sample.length; pos += 5 ) {
			for ( const insert of inserts ) {
				const text =
					sample.slice( 0, pos ) + insert + sample.slice( pos );
				const fragments = TreeFragment.applyChanges(
					TreeFragment.addTree( tree ),
					[
						{
							fromA: pos,
							toA: pos,
							fromB: pos,
							toB: pos + insert.length,
						},
					]
				);
				const incremental = shortcodeParser.parse( text, fragments );
				const full = shortcodeParser.parse( text );
				if ( incremental.toString() !== full.toString() ) {
					mismatches.push(
						`${ JSON.stringify( insert ) } at ${ pos }`
					);
				}
			}
		}
		expect( mismatches ).toEqual( [] );
	} );

	// parseMixed dropped the HTML of most of the post after an edit (#123)
	it( 'keeps all the HTML highlighted after edits', () => {
		const block =
			'<h2>Title</h2>\n<p class="a">Some <a href="#">text</a></p>\n<ul>\n<li>one</li>\n</ul>\n';
		let text =
			block.repeat( 40 ) + '[gallery ids="1"]\n' + block.repeat( 40 );
		let tree = mixedParser.parse( text );
		let fragments = TreeFragment.addTree( tree );
		const mismatches: string[] = [];
		const inserts = [ 'x', '\n', '<b>', '[caption]', '"' ];
		for ( let i = 0; i < 50; i++ ) {
			const pos = ( i * 1009 ) % text.length;
			const insert = inserts[ i % inserts.length ];
			text = text.slice( 0, pos ) + insert + text.slice( pos );
			fragments = TreeFragment.applyChanges( fragments, [
				{
					fromA: pos,
					toA: pos,
					fromB: pos,
					toB: pos + insert.length,
				},
			] );
			tree = mixedParser.parse( text, fragments );
			fragments = TreeFragment.addTree( tree, fragments );
			if (
				highlights( text, tree ).join( '\n' ) !==
				highlights( text ).join( '\n' )
			) {
				mismatches.push( `${ JSON.stringify( insert ) } at ${ pos }` );
			}
		}
		expect( mismatches ).toEqual( [] );
	} );

	it( 'does not enter the HTML overlay when scanning shortcodes', () => {
		const tree = mixedParser.parse( sample );
		const names = new Set< string >();
		// eslint-disable-next-line no-bitwise -- IterMode is a set of flags
		tree.cursor( IterMode.IgnoreMounts | IterMode.IgnoreOverlays ).iterate(
			( node ) => {
				names.add( node.name );
			}
		);
		expect( names.has( 'Element' ) ).toBe( false );
	} );
} );

// see bin/lezer-ranges-loader.cjs
describe( 'posts with thousands of shortcodes', () => {
	const post = Array.from(
		{ length: 3000 },
		( _, i ) =>
			`<p style="width: ${ i }px">[icon id="${ i }"] <b>Text</b> [sale]</p>\n`
	).join( '' );
	const tree = mixedParser.parse( post );

	afterEach( () => {
		vi.restoreAllMocks();
	} );

	it( 'highlights the end without going through the whole post', () => {
		const from = post.length - 2000;
		const tokens = ( start: number ) => {
			const found: string[] = [];
			highlightTree(
				tree,
				classHighlighter,
				( a, b, classes ) => {
					if ( b > from ) {
						found.push(
							`${ Math.max( a, from ) }-${ b } ${ classes }`
						);
					}
				},
				start
			);
			return found;
		};
		const expected = tokens( 0 );
		const next = vi.spyOn( TreeCursor.prototype, 'nextSibling' );
		expect( tokens( from ) ).toEqual( expected );
		expect( expected.length ).toBeGreaterThan( 100 );
		// 390,000 steps when it starts at the top for each piece of text
		expect( next.mock.calls.length ).toBeLessThan( 3000 );
	} );

	it( 'gives a name in a script the same colour wherever the screen starts', () => {
		const properties = Array.from(
			{ length: 150 },
			( _, i ) => `  a${ i }: ${ i },\n`
		).join( '' );
		const text = `<script>\nstart(new Slider({\n${ properties }}),\noptions,\nlast);\n</script>`;
		const highlighter = tagHighlighter( [
			{ tag: tags.function( tags.variableName ), class: 'function' },
			{ tag: tags.variableName, class: 'variable' },
		] );
		const script = mixedParser.parse( text );
		const classOf = ( name: string, start: number ) => {
			const at = text.indexOf( name );
			let found = '';
			highlightTree(
				script,
				highlighter,
				( from, to, classes ) => {
					if ( from <= at && to > at ) {
						found = classes;
					}
				},
				start
			);
			return found;
		};
		for ( const name of [ 'options', 'last' ] ) {
			expect( classOf( name, 0 ) ).toBe( 'variable' );
			expect( classOf( name, text.indexOf( name ) ) ).toBe( 'variable' );
		}
	} );
} );
