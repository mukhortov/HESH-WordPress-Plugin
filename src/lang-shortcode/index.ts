import {
	parseMixed,
	IterMode,
	type PartialParse,
	type SyntaxNode,
	type Tree,
} from '@lezer/common';
import { styleTags, tags as t } from '@lezer/highlight';
import { LRLanguage, LanguageSupport, syntaxTree } from '@codemirror/language';
import { html } from '@codemirror/lang-html';
import { RangeSetBuilder, type EditorState } from '@codemirror/state';
import {
	Decoration,
	EditorView,
	ViewPlugin,
	type DecorationSet,
	type ViewUpdate,
} from '@codemirror/view';
import { parser } from './parser';

/** Shortcodes and More tags, with everything else left as `Text`. */
export const shortcodeLanguage = LRLanguage.define( {
	name: 'shortcode',
	parser: parser.configure( {
		props: [
			styleTags( {
				'StartTag StartCloseTag EndTag SelfCloseEndTag': t.angleBracket,
				TagName: t.tagName,
				AttributeName: t.attributeName,
				'QuotedValue UnquotedValue': t.attributeValue,
				Is: t.definitionOperator,
				'InvalidTagName InvalidAttribute InvalidValue': t.invalid,
				EscapedShortcode: t.comment,
				WordPressComment: t.meta,
			} ),
		],
	} ),
	languageData: {
		commentTokens: { block: { open: '<!--', close: '-->' } },
	},
} );

export interface WordPressPostConfig {
	/** Insert the closing HTML tag when `>` or `/` is typed (default true). */
	autoCloseTags?: boolean;
}

export interface Range {
	from: number;
	to: number;
}

/**
 * The text between shortcodes, which the HTML parser reads as one document.
 *
 * parseMixed also takes a function that picks the nodes, but then loses text
 * when it parses again after an edit: it joins neighbouring nodes into one long
 * range (`Text` ends at every line) and, for a part of the old tree it reuses,
 * keeps only the ranges that lie wholly inside that part. HTML in the dropped
 * ranges stays plain text (issue #123). Ranges worked out here are always whole.
 *
 * @param root The top node of the shortcode tree.
 */
function textRanges( root: SyntaxNode ): Range[] {
	const ranges: Range[] = [];
	const cursor = root.cursor();
	if ( ! cursor.firstChild() ) {
		return ranges;
	}
	do {
		if ( cursor.name !== 'Text' ) {
			continue;
		}
		const last = ranges[ ranges.length - 1 ];
		if ( last?.to === cursor.from ) {
			last.to = cursor.to;
		} else {
			ranges.push( { from: cursor.from, to: cursor.to } );
		}
	} while ( cursor.nextSibling() );
	return ranges;
}

/**
 * A parse that may run a little longer before it is first interrupted.
 *
 * CodeMirror stops the parse after a change once 20 ms have passed. A nested
 * parse that is stopped before its HTML part is done replaces the whole previous
 * tree, so all the HTML turns plain and the next change has to parse it from the
 * start, which takes too long again. On a slow computer that never ended while
 * typing. Parsing after an edit rarely needs more than this.
 */
class UnhurriedParse implements PartialParse {
	private started = false;

	constructor( private readonly parse: PartialParse ) {}

	advance() {
		let tree = this.parse.advance();
		if ( ! this.started ) {
			this.started = true;
			const end = Date.now() + 80;
			while ( ! tree && Date.now() < end ) {
				tree = this.parse.advance();
			}
		}
		return tree;
	}

	get parsedPos() {
		return this.parse.parsedPos;
	}

	get stoppedAt() {
		return this.parse.stoppedAt;
	}

	stopAt( pos: number ) {
		this.parse.stopAt( pos );
	}
}

/**
 * Post content: HTML with inline CSS and JavaScript, plus shortcodes.
 * The HTML parser sees all the text between shortcodes as one document,
 * so an element can start before a shortcode and end after it.
 * @param config Language options.
 */
export function wordpressPost(
	config: WordPressPostConfig = {}
): LanguageSupport {
	// Page builders often emit XML-style `/>` on non-void elements. Without
	// selfClosingTags those opens nest the rest of the document, so tag matching
	// and highlighting look broken on otherwise valid markup (issue #123).
	const htmlSupport = html( {
		autoCloseTags: config.autoCloseTags ?? true,
		selfClosingTags: true,
	} );
	const parseHtml = parseMixed( ( node ) => {
		const overlay = node.type.isTop ? textRanges( node.node ) : [];
		return overlay.length
			? { parser: htmlSupport.language.parser, overlay }
			: null;
	} );
	return new LanguageSupport(
		shortcodeLanguage.configure( {
			wrap: ( ...args ) => new UnhurriedParse( parseHtml( ...args ) ),
		} ),
		[ htmlSupport.support, unmatchedCloseTagHighlighter ]
	);
}

/**
 * Closing shortcodes with no opening tag before them, like the 2.5.0 mode
 * flagged. Opening tags are never errors, a shortcode may stand alone.
 *
 * @param tree A tree from the shortcode parser.
 * @param text The document.
 */
export function unmatchedCloseTags( tree: Tree, text: string ): Range[] {
	const open: string[] = [];
	const unmatched: Range[] = [];
	const cursor = tree.cursor(
		// eslint-disable-next-line no-bitwise -- IterMode is a set of flags
		IterMode.IgnoreMounts | IterMode.IgnoreOverlays
	);
	if ( ! cursor.firstChild() ) {
		return unmatched;
	}
	// runs after every key, so this moves one cursor and makes no nodes
	do {
		const { name: type, from, to } = cursor;
		if ( type !== 'OpenTag' && type !== 'CloseTag' ) {
			continue;
		}
		let name = '';
		if ( cursor.firstChild() ) {
			do {
				if ( cursor.name === 'TagName' ) {
					name = text.slice( cursor.from, cursor.to );
				}
			} while ( ! name && cursor.nextSibling() );
			cursor.parent();
		}
		if ( ! name ) {
			continue;
		}
		if ( type === 'OpenTag' ) {
			open.push( name );
			continue;
		}
		// a closing tag also closes the standalone shortcodes opened after its opening tag
		const index = open.lastIndexOf( name );
		if ( index < 0 ) {
			unmatched.push( { from, to } );
		} else {
			open.length = index;
		}
	} while ( cursor.nextSibling() );
	return unmatched;
}

const unmatchedMark = Decoration.mark( { class: 'cm-hesh-unmatchedTag' } );

function unmatchedDecorations( state: EditorState ): DecorationSet {
	const builder = new RangeSetBuilder< Decoration >();
	const tree = syntaxTree( state );
	for ( const { from, to } of unmatchedCloseTags(
		tree,
		state.doc.toString()
	) ) {
		builder.add( from, to, unmatchedMark );
	}
	return builder.finish();
}

const unmatchedCloseTagHighlighter = [
	ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			constructor( view: EditorView ) {
				this.decorations = unmatchedDecorations( view.state );
			}
			update( update: ViewUpdate ) {
				if (
					syntaxTree( update.state ) !==
					syntaxTree( update.startState )
				) {
					this.decorations = unmatchedDecorations( update.state );
				}
			}
		},
		{ decorations: ( plugin ) => plugin.decorations }
	),
	EditorView.baseTheme( {
		'.cm-hesh-unmatchedTag': {
			textDecoration: 'underline wavy #e65054',
			textUnderlineOffset: '3px',
		},
	} ),
];
