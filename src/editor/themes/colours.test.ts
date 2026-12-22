import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { highlightingFor } from '@codemirror/language';
import { highlightTree } from '@lezer/highlight';
import { describe, expect, it } from 'vitest';
import type { ThemeId } from '../../settings/settings';
import { wordpressPost } from '../../lang-shortcode';
import { themes } from './index';

const doc = `<!-- note -->
<p class="intro">Text &amp; more</p>
[gallery columns="3"]
<style>
.box, #main { margin: 10px; color: #fff; display: block; }
</style>
<script>
function greet( who ) { const ok = true; return who.name + 42; }
</script>`;

// The colour the theme gives to the code at the start of `text`, or undefined
// where it has none and the code looks like plain text.
async function colours(
	id: ThemeId
): Promise< ( text: string ) => string | undefined > {
	const language = wordpressPost();
	const state = EditorState.create( {
		doc,
		extensions: [ language, await themes[ id ].load() ],
	} );
	const rules = state
		.facet( EditorView.styleModule )
		.map( ( module ) => module.getRules() )
		.join( '\n' );
	const spans: { from: number; to: number; classes: string }[] = [];
	highlightTree(
		language.language.parser.parse( doc ),
		{ style: ( tags ) => highlightingFor( state, tags ) },
		( from, to, classes ) => spans.push( { from, to, classes } )
	);
	return ( text ) => {
		const pos = doc.indexOf( text );
		if ( pos < 0 ) {
			throw new Error( `${ text } is not in the sample` );
		}
		const span = spans.find( ( s ) => s.from <= pos && pos < s.to );
		const found = span?.classes
			.split( ' ' )
			.map(
				( name ) =>
					rules.match(
						new RegExp(
							`\\.${ name }\\s*\\{[^}]*?(?<![-\\w])color:\\s*([^;}]+)`
						)
					)?.[ 1 ]
			)
			.filter( Boolean );
		return found?.at( -1 )?.trim();
	};
}

describe( 'theme colours', () => {
	it( 'keeps the 2.x colours of Monokai', async () => {
		const colour = await colours( 'monokai' );
		expect( {
			comment: colour( '<!-- note' ),
			bracket: colour( '<p' ),
			tag: colour( 'p class' ),
			attribute: colour( 'class' ),
			equals: colour( '="intro' ),
			string: colour( '"intro' ),
			entity: colour( '&amp;' ),
			shortcodeBracket: colour( '[gallery' ),
			shortcode: colour( 'gallery' ),
			shortcodeAttribute: colour( 'columns' ),
			cssClass: colour( 'box' ),
			cssId: colour( '#main' ),
			cssProperty: colour( 'margin' ),
			cssNumber: colour( '10px' ),
			cssUnit: colour( 'px;' ),
			cssColour: colour( '#fff' ),
			cssValue: colour( 'block' ),
			keyword: colour( 'function' ),
			definition: colour( 'greet' ),
			boolean: colour( 'true' ),
			variable: colour( 'who.name' ),
			property: colour( 'name +' ),
			number: colour( '42' ),
		} ).toEqual( {
			comment: '#75715e',
			bracket: '#f92672',
			tag: '#f92672',
			attribute: '#a6e22e',
			equals: '#f8f8f2',
			string: '#e6db74',
			entity: '#ae81ff',
			shortcodeBracket: '#f92672',
			shortcode: '#f92672',
			shortcodeAttribute: '#a6e22e',
			cssClass: '#f8f8f2',
			cssId: '#66d9ef',
			cssProperty: '#a6e22e',
			cssNumber: '#ae81ff',
			cssUnit: '#ae81ff',
			cssColour: '#ae81ff',
			cssValue: '#ae81ff',
			keyword: '#f92672',
			definition: '#fd971f',
			boolean: '#ae81ff',
			variable: '#f8f8f2',
			property: '#a6e22e',
			number: '#ae81ff',
		} );
	} );

	it( 'keeps the 2.x colours of HTML in Default', async () => {
		const colour = await colours( 'default' );
		expect( colour( 'class' ) ).toBe( '#00c' );
		expect( colour( 'columns' ) ).toBe( '#00c' );
		expect( colour( '<p' ) ).toBe( '#170' );
		expect( colour( 'p class' ) ).toBe( '#170' );
		expect( colour( '[gallery' ) ).toBe( '#170' );
		expect( colour( '"intro' ) ).toBe( '#a11' );
		expect( colour( '&amp;' ) ).toBe( '#219' );
		// the rest is CodeMirror's own
		expect( colour( 'function' ) ).toBe( '#708' );
	} );

	// the packages of the other themes leave some of these out
	it.each( [ 'wordpress', 'default', 'monokai' ] as const )(
		'colours the basic parts of the code in %s',
		async ( id ) => {
			const colour = await colours( id );
			const plain = [
				'<!-- note',
				'<p',
				'p class',
				'class',
				'"intro',
				'&amp;',
				'[gallery',
				'gallery',
				'columns',
				'10px',
				'#fff',
				'block',
				'function',
				'true',
				'42',
			].filter( ( text ) => ! colour( text ) );
			expect( plain ).toEqual( [] );
		}
	);
} );
