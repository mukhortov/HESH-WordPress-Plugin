/**
 * TinyMCE selection bookmarks WordPress inserts when switching Visual ↔ Text.
 * They are meant to be temporary; when they stick in the post they break the
 * markup and the highlighter (see GitHub issue #123).
 */

const bookmarkClass = /(?:^|\s)mce_SELRES_(?:start|end)(?:\s|$)/;

/**
 * True when `attrs` has a real `class` attribute whose tokens include a
 * TinyMCE selection-restore bookmark class (not `data-class` or prefixed names).
 *
 * @param attrs Attribute text inside a `<span …>` opener.
 */
function attrsHaveBookmarkClass( attrs: string ): boolean {
	const classAttr =
		/\sclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec( attrs );
	if ( ! classAttr ) {
		return false;
	}
	const value = classAttr[ 1 ] ?? classAttr[ 2 ] ?? classAttr[ 3 ] ?? '';
	return bookmarkClass.test( value );
}

/**
 * Walk `text` once and collect `[from, to)` ranges of TinyMCE bookmark spans.
 * Incomplete `<span` openers do not rescan later content (linear in input size).
 *
 * @param text Post content.
 */
function bookmarkRanges( text: string ): Array< [ number, number ] > {
	const ranges: Array< [ number, number ] > = [];
	let i = 0;
	while ( i < text.length ) {
		const open = text.indexOf( '<span', i );
		if ( open < 0 ) {
			break;
		}
		if ( open + 5 < text.length ) {
			const afterName = text.charCodeAt( open + 5 );
			// Require a tag boundary after `span` (space, `/`, or `>`).
			if (
				afterName > 32 &&
				afterName !== 47 &&
				afterName !== 62 &&
				afterName !== 9 &&
				afterName !== 10 &&
				afterName !== 13
			) {
				i = open + 5;
				continue;
			}
		}
		const gt = text.indexOf( '>', open + 5 );
		if ( gt < 0 ) {
			// Unfinished opener: advance past this `<span` and keep scanning.
			i = open + 5;
			continue;
		}
		const opener = text.slice( open, gt + 1 );
		if ( opener.endsWith( '/>' ) || ! attrsHaveBookmarkClass( opener ) ) {
			i = gt + 1;
			continue;
		}
		const close = text.indexOf( '</span>', gt + 1 );
		if ( close < 0 ) {
			i = gt + 1;
			continue;
		}
		ranges.push( [ open, close + 7 ] );
		i = close + 7;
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
