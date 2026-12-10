/**
 * TinyMCE selection bookmarks WordPress inserts when switching Visual ↔ Text.
 * They are meant to be temporary; when they stick in the post they break the
 * markup and the highlighter (see GitHub issue #123).
 */

const bookmarkPattern =
	/<span\b[^>]*\bclass=(["'])[^"']*\bmce_SELRES_(?:start|end)\b[^"']*\1[^>]*>[^<]*<\/span>/gi;

/**
 * Whether the text still has a TinyMCE selection-restore bookmark.
 * @param text Post content.
 */
export function hasTinymceBookmarks( text: string ): boolean {
	bookmarkPattern.lastIndex = 0;
	return bookmarkPattern.test( text );
}

/**
 * Removes TinyMCE selection-restore bookmark spans from post content.
 * @param text Post content.
 */
export function stripTinymceBookmarks( text: string ): string {
	bookmarkPattern.lastIndex = 0;
	return text.replace( bookmarkPattern, '' );
}
