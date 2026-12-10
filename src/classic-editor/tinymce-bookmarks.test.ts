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
} );
