import { EditorView } from '@codemirror/view';
import {
	defaultHighlightStyle,
	HighlightStyle,
	syntaxHighlighting,
} from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

/**
 * CodeMirror's own light colours. They have none for attribute names and the
 * brackets of tags, most of the code in a post: those, tag names and entities
 * have their 2.x colours.
 */
export const defaultTheme = [
	EditorView.theme(
		{ '&': { color: '#1e1e1e', backgroundColor: '#ffffff' } },
		{ dark: false }
	),
	syntaxHighlighting(
		HighlightStyle.define( [
			...defaultHighlightStyle.specs,
			{ tag: t.attributeName, color: '#00c' },
			{ tag: [ t.tagName, t.angleBracket ], color: '#170' },
			{ tag: t.character, color: '#219' },
		] )
	),
];
