/**
 * TinyMCE selection bookmarks WordPress inserts when switching Visual ↔ Text.
 * They are meant to be temporary; when they stick in the post they break the
 * markup and the highlighter (see GitHub issue #123).
 */

// HTML splits class tokens on ASCII whitespace only, not on U+00A0 like `\s`.
const bookmarkClass =
	/(?:^|[ \t\n\f\r])mce_SELRES_(?:start|end)(?:[ \t\n\f\r]|$)/;

const isSpace = ( ch: string ) =>
	ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';

interface Opener {
	/** Offset just past the opener's `>`, or where scanning stopped. */
	end: number;
	complete: boolean;
	isBookmark: boolean;
}

/**
 * Reads the attributes of a `<span` opener starting at `from` (just past the
 * name), honouring quoted values so `title=' class="…"'` is not a class.
 * Stops at `>` (complete) or at a `<` outside quotes (unfinished opener).
 *
 * @param text Post content.
 * @param from Offset just past `<span`.
 */
function readOpener( text: string, from: number ): Opener {
	let i = from;
	let isBookmark = false;
	const n = text.length;
	while ( i < n ) {
		const ch = text[ i ];
		if ( ch === '>' ) {
			return { end: i + 1, complete: true, isBookmark };
		}
		if ( ch === '<' ) {
			return { end: i, complete: false, isBookmark: false };
		}
		if ( isSpace( ch ) || ch === '/' ) {
			i++;
			continue;
		}
		const nameStart = i;
		while (
			i < n &&
			! isSpace( text[ i ] ) &&
			! '=/<>'.includes( text[ i ] )
		) {
			i++;
		}
		const name = text.slice( nameStart, i ).toLowerCase();
		while ( i < n && isSpace( text[ i ] ) ) {
			i++;
		}
		if ( text[ i ] !== '=' ) {
			continue;
		}
		i++;
		while ( i < n && isSpace( text[ i ] ) ) {
			i++;
		}
		let value: string;
		const quote = text[ i ];
		if ( quote === '"' || quote === "'" ) {
			const close = text.indexOf( quote, i + 1 );
			if ( close < 0 ) {
				return { end: n, complete: false, isBookmark: false };
			}
			value = text.slice( i + 1, close );
			i = close + 1;
		} else {
			const valueStart = i;
			while (
				i < n &&
				! isSpace( text[ i ] ) &&
				! '<>'.includes( text[ i ] )
			) {
				i++;
			}
			value = text.slice( valueStart, i );
		}
		if ( name === 'class' && bookmarkClass.test( value ) ) {
			isBookmark = true;
		}
	}
	return { end: n, complete: false, isBookmark: false };
}

/**
 * Collects `[from, to)` ranges of TinyMCE bookmark spans. Every step resumes
 * at or past where the previous one stopped, so the scan is linear even for
 * runs of unfinished `<span` openers.
 *
 * @param text Post content.
 */
function bookmarkRanges( text: string ): Array< [ number, number ] > {
	const ranges: Array< [ number, number ] > = [];
	let nextClose = -1;
	let i = 0;
	while ( i < text.length ) {
		const open = text.indexOf( '<span', i );
		if ( open < 0 ) {
			break;
		}
		const after = text[ open + 5 ];
		if (
			after !== undefined &&
			! isSpace( after ) &&
			after !== '/' &&
			after !== '>'
		) {
			i = open + 5;
			continue;
		}
		const opener = readOpener( text, open + 5 );
		i = Math.max( opener.end, open + 5 );
		if ( ! opener.complete || ! opener.isBookmark ) {
			continue;
		}
		if ( nextClose < opener.end ) {
			nextClose = text.indexOf( '</span>', opener.end );
		}
		if ( nextClose < 0 ) {
			break;
		}
		if ( text.slice( opener.end, nextClose ).includes( '<' ) ) {
			continue;
		}
		ranges.push( [ open, nextClose + 7 ] );
		i = nextClose + 7;
	}
	return ranges;
}

/**
 * Whether the text still has a TinyMCE selection-restore bookmark.
 *
 * @param text Post content.
 */
export function hasTinymceBookmarks( text: string ): boolean {
	return bookmarkRanges( text ).length > 0;
}

/**
 * Removes TinyMCE selection-restore bookmark spans from post content.
 *
 * @param text Post content.
 */
export function stripTinymceBookmarks( text: string ): string {
	const ranges = bookmarkRanges( text );
	if ( ! ranges.length ) {
		return text;
	}
	let out = '';
	let last = 0;
	for ( const [ from, to ] of ranges ) {
		out += text.slice( last, from );
		last = to;
	}
	out += text.slice( last );
	return out;
}
