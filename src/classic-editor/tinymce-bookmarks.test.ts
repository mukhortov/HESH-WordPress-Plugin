import { describe, expect, it } from 'vitest';
import {
	hasTinymceBookmarks,
	stripTinymceBookmarks,
} from './tinymce-bookmarks';

const start =
	'<span data-mce-type="bookmark" style="display: inline-block; width: 0px; overflow: hidden; line-height: 0;" class="mce_SELRES_start">\ufeff</span>';
const end =
	'<span style="display: inline-block; width: 0px; overflow: hidden; line-height: 0;" data-mce-type="bookmark" class="mce_SELRES_end">\ufeff</span>';

describe( 'tinymce bookmarks', () => {
	it( 'detects start and end markers', () => {
		expect( hasTinymceBookmarks( `<p>Hi</p>${ start }` ) ).toBe( true );
		expect( hasTinymceBookmarks( `${ end }<p>Hi</p>` ) ).toBe( true );
		expect( hasTinymceBookmarks( '<p>Hi</p>' ) ).toBe( false );
		expect(
			hasTinymceBookmarks(
				'<span class="mce_SELRES_start_lookalike">x</span>'
			)
		).toBe( false );
	} );

	it( 'strips bookmarks without touching the rest of the markup', () => {
		const html = `<p>Before</p>${ start }<strong>Mid</strong>${ end }<p>After</p>`;
		expect( stripTinymceBookmarks( html ) ).toBe(
			'<p>Before</p><strong>Mid</strong><p>After</p>'
		);
	} );

	it( 'strips bookmarks that use a selection id as text', () => {
		const marked =
			'<p>A</p><span class="mce_SELRES_start" data-mce-type="bookmark">SELRES_0.123</span><p>B</p>';
		expect( stripTinymceBookmarks( marked ) ).toBe( '<p>A</p><p>B</p>' );
	} );

	it( 'does not strip spans that only mention the class in data-class', () => {
		const keep =
			'<span class="note" data-class="mce_SELRES_start">Keep me</span>';
		expect( hasTinymceBookmarks( keep ) ).toBe( false );
		expect( stripTinymceBookmarks( keep ) ).toBe( keep );
	} );

	it( 'does not strip prefixed or suffixed lookalike class tokens', () => {
		const keep =
			'<span class="custom-mce_SELRES_start-note">Keep me</span>';
		expect( hasTinymceBookmarks( keep ) ).toBe( false );
		expect( stripTinymceBookmarks( keep ) ).toBe( keep );
	} );

	it( 'does not split class tokens on a non-breaking space', () => {
		const keep = '<span class="note\u00a0mce_SELRES_start">Keep me</span>';
		expect( hasTinymceBookmarks( keep ) ).toBe( false );
		expect( stripTinymceBookmarks( keep ) ).toBe( keep );
		expect(
			hasTinymceBookmarks(
				'<span class="note\tmce_SELRES_start">\ufeff</span>'
			)
		).toBe( true );
	} );

	it( 'does not treat class text inside another attribute value as a class', () => {
		const keep = `<span title=' class="mce_SELRES_start"' class="note">Keep me</span>`;
		expect( hasTinymceBookmarks( keep ) ).toBe( false );
		expect( stripTinymceBookmarks( keep ) ).toBe( keep );
	} );

	it( 'stays linear on unfinished span openers', () => {
		for ( const malformed of [
			'<span '.repeat( 16000 ),
			'<span '.repeat( 16000 ) + '<p>ok</p>',
			`<span class="mce_SELRES_start">`.repeat( 8000 ),
		] ) {
			const startMs = Date.now();
			expect( stripTinymceBookmarks( malformed ) ).toBe( malformed );
			expect( Date.now() - startMs ).toBeLessThan( 200 );
		}
	} );
} );
