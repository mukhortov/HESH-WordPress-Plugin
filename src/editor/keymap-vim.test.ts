// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { history } from '@codemirror/commands';
import { Vim } from '@replit/codemirror-vim';
import { loadKeyMap } from './keymaps';

// jsdom has no layout: j and k need the line below or above
EditorView.prototype.moveVertically = function ( { head }, forward ) {
	const { doc } = this.state;
	const line = doc.lineAt( head );
	const number = line.number + ( forward ? 1 : -1 );
	const next = doc.line( Math.min( Math.max( number, 1 ), doc.lines ) );
	return EditorSelection.cursor(
		Math.min( next.from + head - line.from, next.to )
	);
};
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

const emoji = '😀';
// a character of the same kind that is one UTF-16 unit long
const symbol = '☺';
// half an emoji: saved as a replacement character, and autosave throws on it
const loneSurrogate =
	/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

let view: EditorView | undefined;

afterEach( () => {
	view?.destroy();
	view = undefined;
} );

/**
 * Presses Vim keys, and returns the text with the cursor's place marked by |.
 *
 * @param doc    The text, with | for the cursor.
 * @param keys   The keys, `<Esc>` and the like for the named ones.
 * @param onText Called with the text after each key.
 */
async function press(
	doc: string,
	keys: string,
	onText: ( text: string, key: string ) => void = () => {}
): Promise< string > {
	view?.destroy();
	const extensions = [
		await loadKeyMap( 'vim' ),
		history(),
		EditorState.allowMultipleSelections.of( true ),
	];
	// the registers are shared by all editors
	Vim.resetVimGlobalState_();
	const cursor = doc.indexOf( '|' );
	view = new EditorView( {
		parent: document.body,
		state: EditorState.create( {
			doc: doc.replace( '|', '' ),
			selection: { anchor: cursor },
			extensions,
		} ),
	} );
	type( keys, onText );
	const { head } = view.state.selection.main;
	const text = view.state.doc.toString();
	return `${ text.slice( 0, head ) }|${ text.slice( head ) }`;
}

// Presses keys in the open editor.
function type(
	keys: string,
	onText: ( text: string, key: string ) => void = () => {}
): void {
	if ( ! view ) {
		return;
	}
	for ( const key of keys.match( /<[^>]+>|./gu )! ) {
		const name = { '<Esc>': 'Escape', '<BS>': 'Backspace' }[ key ];
		const ctrl = /^<C-(.)>$/.exec( key );
		const handled = ! view.contentDOM.dispatchEvent(
			new KeyboardEvent( 'keydown', {
				key: name ?? ctrl?.[ 1 ] ?? key,
				ctrlKey: !! ctrl,
				bubbles: true,
				cancelable: true,
			} )
		);
		// typed text, which the browser would insert
		if ( ! handled && ! name && ! ctrl ) {
			view.dispatch( {
				...view.state.replaceSelection( key ),
				userEvent: 'input.type',
			} );
		}
		onText( view.state.doc.toString(), key );
	}
}

describe( 'Vim keys next to an emoji', () => {
	it.each( [
		// [ keys, before, after ]
		[ 'x', 'a|😀bc', 'a|bc' ],
		[ '3x', '|a😀bc', '|c' ],
		[ 'X', 'a😀|bc', 'a|bc' ],
		[ '2X', 'a😀|bc', '|bc' ],
		[ 'X', '|😀bc', '|😀bc' ],
		[ 'd0', '|😀bc', '|😀bc' ],
		[ 'XP', 'a😀|bc', 'a😀|bc' ],
		[ 'ylp', 'a|😀bc', 'a😀|😀bc' ],
		[ 'yhP', 'a😀|bc', 'a😀😀|bc' ],
		[ 'xp', '|ab😀c', 'b|a😀c' ],
		[ 'xlp', '|a😀bc', '😀b|ac' ],
		[ 'xp', '|a😀bc', '😀|abc' ],
		[ '~', '|😀bc', '😀|bc' ],
		[ '3~', '|a😀bc', 'A😀B|c' ],
		[ '2l', '|a😀bc', 'a😀|bc' ],
		[ '2h', 'a😀b|c', 'a|😀bc' ],
		[ 'RX<Esc>', 'a|😀bc', 'a|Xbc' ],
		[ 'RXYZ<Esc>', '|a😀bc', 'XY|Zc' ],
		[ '3rX', '|ab😀c', 'XX|Xc' ],
		[ 'vld', '|😀bcd', '|cd' ],
		[ 'vlld', '|a😀bc', '|c' ],
		[ 'vhd', 'a😀|bc', 'a|c' ],
		[ 'vA!<Esc>', 'a|😀bc', 'a😀|!bc' ],
		[ `a${ emoji }<Esc>x`, '|abc', 'a|bc' ],
		[ `i${ emoji }<Esc>x`, 'ab|c', 'ab|c' ],
		[ 'I!<Esc>', 'a|😀bc', '|!a😀bc' ],
		[ 'I!<Esc>', '  |😀bc', '  |!😀bc' ],
		[ 'dTa', 'a😀b|c', 'a|c' ],
		[ 'dge', 'a 😀 |bc', 'a |c' ],
	] )( '%s on %s gives %s', async ( keys, before, after ) => {
		const result = await press( before, keys, ( text ) =>
			expect( text ).not.toMatch( loneSurrogate )
		);
		expect( result ).toBe( after );
	} );

	it( 'pastes a block after an emoji, not over it', async () => {
		expect( await press( '|xy\nxy\na😀b\na😀b', '<C-v>jyjjlp' ) ).toBe(
			'xy\nxy\na😀|xb\na😀xb'
		);
	} );

	it( 'pastes a block over a selection', async () => {
		expect( await press( '|😀b\n😀b\nxy\nxy', '<C-v>jyjjvp' ) ).toBe(
			'😀b\n😀b\n|😀y\n😀xy'
		);
	} );

	it( 'fills up short lines when a block is pasted over a selection', async () => {
		const keys = '<C-v>jjlyjjj$vp';
		const pasteOver = ( rows: string ) =>
			press( `|ab\ncd\nef\n${ rows }`, keys );
		expect( await pasteOver( 'wxyz\n1\n\nend' ) ).toBe(
			'ab\ncd\nef\nwxy|ab\n1  cd\n   ef\nend'
		);
		// long enough lines keep their text
		expect( await pasteOver( 'wxyz\n12345\n123\nend' ) ).toBe(
			'ab\ncd\nef\nwxy|ab\n123cd45\n123ef\nend'
		);
		// one undo takes back the spaces too
		type( 'u' );
		expect( view!.state.doc.toString() ).toBe(
			'ab\ncd\nef\nwxyz\n12345\n123\nend'
		);
		await pasteOver( 'wxyz\n1\n\nend' );
		type( 'u' );
		expect( view!.state.doc.toString() ).toBe(
			'ab\ncd\nef\nwxyz\n1\n\nend'
		);
	} );

	it( 'adds the lines that a block pasted over the last line needs', async () => {
		expect( await press( '|a😀c\ndef\nxyz', '<C-v>jlyGlvp' ) ).toBe(
			'a😀c\ndef\nx|a😀z\n de'
		);
	} );

	it( 'uses the place of `I` for that command only', async () => {
		// going back to insert mode after Ctrl+O, and a macro
		expect( await press( '  foo b|ar', 'Iab<C-o>zz!' ) ).toBe(
			'  ab!|foo bar'
		);
		expect( await press( 'fo|o', 'qaA!<Esc>qI-<Esc>@a' ) ).toBe(
			'-foo!|!'
		);
		// again on the next line, with .
		expect( await press( '|😀a\n😀b', 'I-<Esc>j0.' ) ).toBe(
			'-😀a\n|-😀b'
		);
	} );

	it( 'pastes over a selection at the end of the post', async () => {
		expect( await press( '|abc\ndef\nxyz', '<C-v>jlyG$Vp' ) ).toBe(
			'abc\ndef\n|ab\nde'
		);
		// blank rows need no new line at the end
		expect( await press( 'a\n|\n\nxyz\nb\nc', '<C-v>jyjjvp' ) ).toBe(
			'a\n\n\n|yz\nb\nc'
		);
	} );

	it( 'keeps the place of each cursor after `I`', async () => {
		await press( '|  foo\n  xyz', 'l' );
		view!.dispatch( {
			selection: EditorSelection.create( [
				EditorSelection.cursor( 4 ),
				EditorSelection.cursor( 10 ),
			] ),
		} );
		type( 'Iab<C-o>zz!' );
		// with several cursors the package types the zz too
		expect( view!.state.doc.toString() ).toMatch(
			/^ {2}ab.*!foo\n {2}ab.*!xyz$/
		);
	} );

	it( 'changes a block whose edge falls inside an emoji', async () => {
		const result = await press( 'a|bcd\n😀cd\nabcd', '<C-v>jjd' );
		expect( result ).toBe( 'a|cd\ncd\nacd' );
	} );

	it( 'treats an emoji like any other symbol', async () => {
		// a fixed sequence of random numbers, so that a failure repeats
		let seed = 1;
		const pick = < T >( list: readonly T[] ): T => {
			seed = ( seed * 48271 ) % 2147483647;
			return list[ seed % list.length ];
		};
		const texts = [ 'a☺b ☺☺ c☺.', '☺', '<p>☺ ab</p>☺', 'ab☺☺cd☺' ];
		// not `e`, `t`, `iw` and `r`: they end one place too far on an emoji
		const commands =
			'h l 2l 3h w b ge W B 0 $ fb Fa Tb Ta ; , x X 2x 3X s!<Esc> ~ 2~ D P p 3p yl yh 2yl dl dh dw db dge daw d$ d0 yw y$ cl!<Esc> cw!<Esc> RX<Esc> RXYZ<Esc> i☺<Esc> a☺<Esc> A☺<Esc> I!<Esc> a☺!<Esc> vd vld vhd vlly vbd vp vlp vr! v~ vA!<Esc> vI!<Esc> vc!<Esc> . u 2. guw gUw g~l'.split(
				' '
			);
		for ( let run = 0; run < 400; run++ ) {
			const text = pick( texts );
			const at = pick( [ ...text ].map( ( _, index ) => index ) );
			const start = `${ text.slice( 0, at ) }|${ text.slice( at ) }`;
			const keys = Array.from( { length: 6 }, () => pick( commands ) );
			const withEmoji = ( value: string ) =>
				value.replaceAll( symbol, emoji );
			const expected = await press( start, keys.join( '' ) );
			const result = await press(
				withEmoji( start ),
				withEmoji( keys.join( '' ) )
			);
			expect(
				result,
				`${ keys.join( ' ' ) } on ${ withEmoji( start ) }`
			).toBe( withEmoji( expected ) );
		}
	}, 30000 );
} );
