import { EditorSelection, Prec, type Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';

/**
 * Restores the cursor and scroll position after the page reloads, per post.
 * 2.x kept this in a cookie, it lives in localStorage now.
 */

interface Saved {
	anchor: number;
	head: number;
	/** Document position at the top of the visible code. */
	top: number;
	/**
	 * How far below the top of the scrolling area (or the window) that was, in
	 * pixels. Left out with the page at its top, and by older versions.
	 */
	offset?: number;
}

// Places restoreSelection() was told not to scroll to, kept until the user
// goes somewhere else.
const unvisited = new WeakMap< EditorView, Pick< Saved, 'top' | 'offset' > >();

const key = ( postId: number ) => `hesh-selection-${ postId }`;

function read( postId: number ): Saved | null {
	try {
		const saved = JSON.parse(
			window.localStorage.getItem( key( postId ) ) ?? 'null'
		);
		if (
			saved &&
			[ saved.anchor, saved.head, saved.top ].every( Number.isInteger ) &&
			[ 'undefined', 'number' ].includes( typeof saved.offset )
		) {
			return saved as Saved;
		}
	} catch {
		// storage blocked or unreadable, start at the top
	}
	return null;
}

function write( postId: number, saved: Saved ): void {
	try {
		window.localStorage.setItem( key( postId ), JSON.stringify( saved ) );
	} catch {
		// storage full or blocked
	}
}

// Not in the Classic editor's Visual tab, nor once the block editor took the
// code view out of the page.
const isShown = ( view: EditorView ) => view.dom.getClientRects().length > 0;

// How much of the top of the scrolling area bars and panels cover.
const coveredTop = ( view: EditorView ) =>
	Math.max(
		0,
		...view.state
			.facet( EditorView.scrollMargins )
			.map( ( margins ) => margins( view )?.top ?? 0 )
	);

/**
 * What scrolls the code (its own box, a panel around it or the page), and where
 * the top of that is in the window.
 *
 * @param view The editor.
 */
function findScroller( view: EditorView ): {
	scroller: Element;
	scrollerTop: number;
} {
	const page = document.scrollingElement ?? document.documentElement;
	for (
		let element: Element | null = view.scrollDOM;
		element && element !== document.body && element !== page;
		element = element.parentElement
	) {
		if (
			element.scrollHeight > element.clientHeight + 1 &&
			/auto|scroll/.test( window.getComputedStyle( element ).overflowY )
		) {
			return {
				scroller: element,
				scrollerTop: element.getBoundingClientRect().top,
			};
		}
	}
	return { scroller: page, scrollerTop: 0 };
}

/**
 * Where the code is scrolled to: its first line not covered by bars, and where
 * that is.
 *
 * @param view The editor.
 */
function visiblePlace( view: EditorView ): Pick< Saved, 'top' | 'offset' > {
	const { scroller, scrollerTop } = findScroller( view );
	if ( scroller.scrollTop <= 0 ) {
		return { top: 0 };
	}
	const top = view.posAtCoords(
		{
			x: view.contentDOM.getBoundingClientRect().left + 10,
			y: scrollerTop + coveredTop( view ) + 1,
		},
		false
	);
	const coords = view.coordsAtPos( top, 1 );
	return coords ? { top, offset: coords.top - scrollerTop } : { top };
}

/**
 * Finishes a scroll that brought a line into view, putting it exactly where it
 * was. The first scroll misses: CodeMirror guesses the height of wrapped lines
 * until it has drawn them, and WordPress pins its bars once the page moves.
 *
 * @param view   The editor.
 * @param pos    Document position of the line.
 * @param offset Where it was, see Saved.
 */
function settle( view: EditorView, pos: number, offset: number ): void {
	const { doc, selection } = view.state;
	let frames = 5;
	// Scroll events don't tell the user's scrolling from this one, their input does.
	const controller = new AbortController();
	for ( const type of [ 'wheel', 'touchmove', 'pointerdown', 'keydown' ] ) {
		window.addEventListener( type, () => controller.abort(), {
			capture: true,
			passive: true,
			signal: controller.signal,
		} );
	}
	const correct = () => {
		// stop if the user has started scrolling or working
		if (
			controller.signal.aborted ||
			! isShown( view ) ||
			view.state.doc !== doc ||
			! view.state.selection.eq( selection )
		) {
			controller.abort();
			return;
		}
		const { scroller, scrollerTop } = findScroller( view );
		const coords = view.coordsAtPos( pos, 1 );
		if ( coords ) {
			const off = coords.top - scrollerTop - offset;
			if ( Math.abs( off ) >= 1 ) {
				scroller.scrollTop += off;
			}
		}
		if ( --frames ) {
			window.requestAnimationFrame( correct );
		} else {
			controller.abort();
		}
	};
	window.requestAnimationFrame( correct );
}

/**
 * Moves the cursor back to where it was when the post was last edited, and
 * scrolls the code back to where it was. If the page was at its top it stays
 * there, with the title and WordPress's messages.
 *
 * @param view   The editor.
 * @param postId The post being edited.
 * @param scroll Whether to scroll. If not, the place is kept for the next time.
 */
export function restoreSelection(
	view: EditorView,
	postId: number,
	scroll = true
): void {
	const saved = postId ? read( postId ) : null;
	if ( ! saved ) {
		return;
	}
	const length = view.state.doc.length;
	const clamp = ( pos: number ) => Math.min( Math.max( pos, 0 ), length );
	const { top, offset } = saved;
	const selection = EditorSelection.single(
		clamp( saved.anchor ),
		clamp( saved.head )
	);
	// the page was at its top
	if ( top <= 0 && offset === undefined ) {
		view.dispatch( { selection } );
		return;
	}
	if ( ! scroll ) {
		view.dispatch( { selection } );
		unvisited.set( view, { top, offset } );
		return;
	}
	view.dispatch( {
		selection,
		effects: EditorView.scrollIntoView( clamp( top ), { y: 'start' } ),
	} );
	if ( offset !== undefined ) {
		settle( view, clamp( top ), offset );
	}
}

/**
 * Saves the cursor position as it moves, and when the page or editor closes.
 * @param postId The post being edited.
 */
export function rememberSelection( postId: number ): Extension {
	if ( ! postId ) {
		return [];
	}
	const plugin = ViewPlugin.fromClass(
		class {
			timer: ReturnType< typeof setTimeout > | undefined;
			// whether the cursor was restored, or moved since
			placed = false;
			constructor( readonly view: EditorView ) {
				this.save = this.save.bind( this );
				window.addEventListener( 'pagehide', this.save );
			}
			update( update: ViewUpdate ) {
				if ( update.selectionSet || update.docChanged ) {
					unvisited.delete( update.view );
					this.placed = true;
					this.schedule();
				}
			}
			schedule() {
				if ( this.timer === undefined ) {
					this.timer = setTimeout( this.save, 250 );
				}
			}
			save() {
				clearTimeout( this.timer );
				this.timer = undefined;
				const { view } = this;
				const { anchor, head } = view.state.selection.main;
				const shown = isShown( view );
				if ( ! shown && ! this.placed ) {
					return; // closed before it opened
				}
				let place: Pick< Saved, 'top' | 'offset' >;
				if ( shown ) {
					place = unvisited.get( view ) ?? visiblePlace( view );
				} else {
					const { top, offset } = read( postId ) ?? { top: 0 };
					place = { top, offset };
				}
				write( postId, { anchor, head, ...place } );
			}
			destroy() {
				window.removeEventListener( 'pagehide', this.save );
				this.save();
			}
		},
		{
			eventHandlers: {
				// also called when nothing scrolled, but the code came into view
				scroll( _event, view ) {
					if (
						isShown( view ) &&
						findScroller( view ).scroller.scrollTop > 0
					) {
						unvisited.delete( view );
					}
					this.schedule();
				},
			},
		}
	);
	// first in line, so it still measures the code with its line numbers and
	// panels when the editor closes: they take themselves out one by one
	return Prec.highest( plugin );
}
