import { EditorSelection } from '@codemirror/state';
import { CodeMirror, Vim, vim } from '@replit/codemirror-vim';

/**
 * Vim key bindings that keep emoji whole.
 *
 * The package (6.4) counts in UTF-16 units, and an emoji is two of them. Many
 * commands (X, R, a paste) worked on one half: the post was saved with a
 * replacement character, and WordPress's autosave failed. Here `h` and `l`, and
 * every command made of them, step over whole characters, and the positions that
 * other commands pass to the editor are moved out of an emoji.
 */

interface Position {
	line: number;
	ch: number;
}

const isPair = ( text: string, index: number ) =>
	/^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test( text.slice( index, index + 2 ) );

const insideEmoji = ( cm: CodeMirror, { line, ch }: Position ) =>
	ch > 0 && isPair( cm.getLine( line ), ch - 1 );

/**
 * Widens a range to whole characters. An empty one moves behind the emoji.
 *
 * Changes the positions themselves, as the Vim commands go on with them.
 *
 * @param cm   The Vim adapter of the editor.
 * @param from Start of the range.
 * @param to   End of the range, can be the same object.
 */
function coverEmoji( cm: CodeMirror, from: Position, to: Position ): void {
	const empty = from.line === to.line && from.ch === to.ch;
	if ( insideEmoji( cm, to ) ) {
		to.ch++;
	}
	if ( empty ) {
		from.ch = to.ch;
	} else if ( insideEmoji( cm, from ) ) {
		from.ch--;
	}
}

Vim.defineMotion( 'moveByCharacters', ( cm, head, { forward, repeat } ) => {
	const text = cm.getLine( head.line );
	let { ch } = head;
	let left = repeat;
	for ( ; left > 0 && ch >= 0 && ch <= text.length; left-- ) {
		if ( forward ) {
			ch += isPair( text, ch ) ? 2 : 1;
		} else {
			ch -= ch > 1 && isPair( text, ch - 2 ) ? 2 : 1;
		}
	}
	// past the line, where the package's own motion ends up too
	return new CodeMirror.Pos( head.line, forward ? ch + left : ch - left );
} );

const {
	setCursor,
	setSelections,
	getRange,
	replaceRange,
	replaceSelections,
	overWriteSelection,
	posFromIndex,
} = CodeMirror.prototype;

// Commands that have placed their cursor in insert mode.
const startedEdits = new WeakSet< object >();

/**
 * Moves the cursor that `I` makes to the first character of the line. With the
 * cursor on an emoji the package starts one place further.
 *
 * @param cm           The Vim adapter of the editor.
 * @param state        Its Vim state.
 * @param range        The new cursor.
 * @param range.anchor
 * @param range.head
 */
function correctInsertStart(
	cm: CodeMirror,
	state: NonNullable< CodeMirror[ 'state' ][ 'vim' ] >,
	{ anchor, head }: { anchor: Position; head: Position }
): void {
	const edit = state.lastEditInputState;
	const isFirst = !! edit && ! startedEdits.has( edit );
	if ( isFirst ) {
		startedEdits.add( edit );
	}
	const cursor = cm.getCursor();
	const line = cm.getLine( cursor.line );
	const start = line.search( /\S|$/ );
	if (
		state.lastEditActionCommand?.actionArgs?.insertAt === 'firstNonBlank' &&
		isPair( line, cursor.ch ) &&
		head.line === cursor.line &&
		head.ch === start + 1 &&
		// a paste or Ctrl+O later on starts insert mode at the cursor
		( isFirst || head.ch !== cursor.ch )
	) {
		anchor.ch = start;
		head.ch = start;
	}
}

Object.assign( CodeMirror.prototype, {
	setCursor( this: CodeMirror, line: number | Position, ch = 0 ) {
		const position = typeof line === 'object' ? line : { line, ch };
		if ( insideEmoji( this, position ) ) {
			// Before pasting a block the cursor goes one place on, which is behind
			// the emoji it is on. After any change (a paste, typed text) the place
			// is the last character, so on the emoji.
			const cursor = this.getCursor();
			const isNext =
				! this.curOp?.change &&
				cursor.line === position.line &&
				cursor.ch === position.ch - 1;
			position.ch += isNext ? 1 : -1;
		}
		( setCursor as ( line: number, ch: number ) => void ).call(
			this,
			position.line,
			position.ch
		);
	},

	setSelections(
		this: CodeMirror,
		ranges: { anchor: Position; head: Position }[],
		primary?: number
	) {
		const state = this.state.vim;
		if ( state?.insertMode && ranges.length === 1 ) {
			correctInsertStart( this, state, ranges[ 0 ] );
		}
		for ( const { anchor, head } of ranges ) {
			// a command with nothing to work on, `d0` at the start of a line say,
			// comes with half of the emoji under the cursor
			if (
				! state?.visualMode &&
				anchor.line === head.line &&
				anchor.ch === head.ch - 1 &&
				insideEmoji( this, head )
			) {
				head.ch--;
			}
			const isForward =
				anchor.line < head.line ||
				( anchor.line === head.line && anchor.ch <= head.ch );
			coverEmoji(
				this,
				isForward ? anchor : head,
				isForward ? head : anchor
			);
		}
		// `v` on an emoji puts the end of the selection inside it, and the next
		// motion would start from behind it
		if ( state?.visualMode ) {
			for ( const position of [ state.sel.anchor, state.sel.head ] ) {
				if ( insideEmoji( this, position ) ) {
					position.ch--;
				}
			}
		}
		setSelections.call( this, ranges, primary );
	},

	getRange( this: CodeMirror, from: Position, to: Position ) {
		const start = { ...from };
		const end = { ...to };
		coverEmoji( this, start, end );
		return getRange.call( this, start, end );
	},

	replaceRange(
		this: CodeMirror,
		text: string,
		from: Position,
		to: Position = from,
		source?: string
	) {
		// a paste places the cursor from where the text went in
		const isInsert = to === from;
		const start = isInsert ? from : { ...from };
		const end = isInsert ? from : { ...to };
		coverEmoji( this, start, end );
		replaceRange.call( this, text, start, end, source );
	},

	// Pasting a block over a selection passes the text itself, not its lines,
	// with a selection as many lines high as the text has characters. Each line
	// got one unit of it, and at the end of the post lost what it had. Lines the
	// post doesn't have yet are added, and short ones are filled up with spaces,
	// as in a paste without a selection.
	replaceSelections( this: CodeMirror, texts: string[] | string ) {
		let lines = texts;
		if ( typeof lines === 'string' ) {
			lines = lines.split( '\n' );
			const { line, ch } = this.listSelections()[ 0 ].anchor;
			lines.forEach( ( _, index ) => {
				const last = this.lastLine();
				const isNew = line + index > last;
				const row = isNew ? last : line + index;
				const { length } = this.getLine( row );
				const indent = ' '.repeat(
					Math.max( 0, isNew ? ch : ch - length )
				);
				if ( isNew || indent ) {
					this.replaceRange(
						( isNew ? '\n' : '' ) + indent,
						new CodeMirror.Pos( row, length )
					);
				}
			} );
			this.setSelections(
				lines.map( ( _, index ) => {
					const start = new CodeMirror.Pos( line + index, ch );
					return { anchor: start, head: start };
				} )
			);
		}
		replaceSelections.call( this, lines );
	},

	// After a paste over a selection near the end of the post the package asks for
	// a place past the end. That threw, and the key was typed as text.
	posFromIndex( this: CodeMirror, offset: number ) {
		return posFromIndex.call(
			this,
			Math.min( offset, this.cm6.state.doc.length )
		);
	},

	// what `R` does with each typed character
	overWriteSelection( this: CodeMirror, text: string ) {
		const { doc, selection } = this.cm6.state;
		const ranges = selection.ranges.map( ( range ) =>
			range.empty &&
			isPair( doc.sliceString( range.from, range.from + 2 ), 0 )
				? EditorSelection.range( range.from, range.from + 2 )
				: range
		);
		this.cm6.dispatch( {
			selection: EditorSelection.create( ranges, selection.mainIndex ),
		} );
		overWriteSelection.call( this, text );
	},
} );

export { vim };
