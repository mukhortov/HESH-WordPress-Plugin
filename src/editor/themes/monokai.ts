/**
 * The Monokai theme of 2.x: the colours of CodeMirror 5's monokai.css, which
 * follows Sublime Text. 3.0 and 3.0.1 used a package with the same name that
 * gives most of the code another colour.
 */
import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

const background = '#272822';
const foreground = '#f8f8f2';
const comment = '#75715e';
const pink = '#f92672';
const green = '#a6e22e';
const blue = '#66d9ef';
const purple = '#ae81ff';
const orange = '#fd971f';
const yellow = '#e6db74';

const theme = EditorView.theme(
	{
		'&': { color: foreground, backgroundColor: background },
		'.cm-content': { caretColor: '#f8f8f0' },
		'.cm-cursor, .cm-dropCursor': { borderLeftColor: '#f8f8f0' },
		'.cm-selectionBackground': { backgroundColor: '#49483e' },
		'&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
			{
				backgroundColor: '#49483e',
			},
		'.cm-gutters': {
			backgroundColor: background,
			color: '#d0d0d0',
			border: 'none',
		},
		// #373831 in 2.x, see-through here: the selection is drawn below the line
		'.cm-activeLine, .cm-activeLineGutter': {
			backgroundColor: 'rgba(255, 255, 255, 0.07)',
		},
		// pink on the green is hard to read
		'&.cm-focused .cm-matchingBracket': {
			color: '#ffffff',
			textDecoration: 'underline',
			backgroundColor: 'rgba(0, 255, 175, 0.2)',
		},
		// highlighted code is in an element of its own, with its own colour
		'&.cm-focused .cm-matchingBracket *': {
			color: '#ffffff !important',
		},
		'.cm-selectionMatch': { backgroundColor: 'rgba(0, 255, 175, 0.2)' },
	},
	{ dark: true }
);

const highlightStyle = HighlightStyle.define( [
	{ tag: t.comment, color: comment },
	{
		tag: [ t.keyword, t.modifier, t.self, t.tagName, t.angleBracket ],
		color: pink,
	},
	{ tag: [ t.attributeName, t.propertyName ], color: green },
	{
		tag: [
			t.string,
			t.attributeValue,
			t.special( t.string ),
			t.regexp,
			t.escape,
		],
		color: yellow,
	},
	{
		tag: [
			t.atom,
			t.bool,
			t.null,
			t.number,
			t.unit,
			t.color,
			t.character,
			t.link,
		],
		color: purple,
	},
	{ tag: t.definition( t.variableName ), color: orange },
	{
		tag: [ t.typeName, t.labelName, t.constant( t.className ) ],
		color: blue,
	},
	{
		tag: [ t.variableName, t.className, t.operator, t.punctuation, t.meta ],
		color: foreground,
	},
	{ tag: t.invalid, color: '#f8f8f0', backgroundColor: pink },
] );

export const monokai = [ theme, syntaxHighlighting( highlightStyle ) ];
