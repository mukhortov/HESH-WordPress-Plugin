import { expect, test, type Page } from '@playwright/test';
import { acceptDialogs, getState, saveSettings } from './helpers';

// WordPress's own code editor
const editor = '.CodeMirror';
const pluginFile =
	'/wp-admin/plugin-editor.php?plugin=html-editor-syntax-highlighter%2Fhtml-editor-syntax-highlighter.php';
const monokai = {
	background: 'rgb(39, 40, 34)',
	comment: 'rgb(117, 113, 94)',
	keyword: 'rgb(249, 38, 114)',
	lineNumber: 'rgb(208, 208, 208)',
};

async function saveTheme( page: Page, theme: string ) {
	// wp.apiFetch isn't on the file editor screens
	await page.goto( '/wp-admin/post-new.php?post_type=page' );
	await saveSettings( page, { theme } );
}

async function openFileEditor( page: Page, path: string ) {
	await page.goto( path );
	// "Heads up!", the first time a user opens one of these screens
	const warning = page.locator( '.file-editor-warning-dismiss' );
	if ( await warning.isVisible() ) {
		await warning.click();
	}
}

// The "Disable syntax highlighting when editing code" option of the profile.
async function setHighlightingOff( page: Page, off: boolean ) {
	await page.goto( '/wp-admin/profile.php' );
	await page.locator( '#syntax_highlighting' ).setChecked( off );
	await page.click( '#submit' );
	await expect( page.locator( '#message.updated' ) ).toBeVisible();
}

test.describe( 'Theme and Plugin File Editors', () => {
	for ( const [ name, path ] of [
		[ 'Theme', '/wp-admin/theme-editor.php?file=functions.php' ],
		[ 'Plugin', pluginFile ],
	] ) {
		test( `the ${ name } File Editor uses the colour theme`, async ( {
			page,
		} ) => {
			await saveTheme( page, 'monokai' );
			await openFileEditor( page, path );
			await expect( page.locator( editor ) ).toHaveCSS(
				'background-color',
				monokai.background
			);
			await expect(
				page.locator( `${ editor } .cm-comment` ).first()
			).toHaveCSS( 'color', monokai.comment );
			await expect(
				page.locator( `${ editor } .cm-keyword` ).first()
			).toHaveCSS( 'color', monokai.keyword );
			await expect(
				page.locator( `${ editor } .CodeMirror-linenumber` ).first()
			).toHaveCSS( 'color', monokai.lineNumber );

			// WordPress has colours of its own for this too
			await page.evaluate( () => {
				const { CodeMirror } = document.querySelector(
					'.CodeMirror'
				) as unknown as {
					CodeMirror: {
						setValue: ( value: string ) => void;
						setCursor: ( line: number, ch: number ) => void;
						focus: () => void;
					};
				};
				CodeMirror.setValue( '<?php\nstrlen( $a );' );
				CodeMirror.focus();
				CodeMirror.setCursor( 1, 7 );
			} );
			const bracket = page
				.locator( `${ editor } .CodeMirror-matchingbracket` )
				.first();
			await expect( bracket ).toHaveCSS( 'color', 'rgb(255, 255, 255)' );
			await expect( bracket ).toHaveCSS(
				'background-color',
				'rgba(0, 255, 175, 0.2)'
			);

			// `(` with `]`: its dark red is unreadable on a dark theme
			await page.keyboard.press( 'ControlOrMeta+a' );
			await page.keyboard.type( 'a(]' );
			await page.keyboard.press( 'ArrowLeft' );
			await expect(
				page
					.locator( `${ editor } .CodeMirror-nonmatchingbracket` )
					.first()
			).toHaveCSS( 'color', 'rgb(255, 107, 107)' );
		} );
	}

	test( 'the Default theme is WordPress’s own look', async ( { page } ) => {
		await saveTheme( page, 'default' );
		await openFileEditor( page, pluginFile );
		await expect( page.locator( editor ) ).toHaveClass( /cm-s-default/ );
		await expect( page.locator( '#hesh-file-editor-css' ) ).toHaveCount(
			0
		);
	} );

	test( 'keeps the 2.x settings until they are moved to the new ones', async ( {
		page,
	} ) => {
		const postEditor = '/wp-admin/post-new.php?post_type=page';
		acceptDialogs( page );
		await page.goto( postEditor );
		await page.evaluate( () =>
			wp.apiFetch( {
				path: '/hesh-e2e/v1/legacy-settings',
				method: 'POST',
				data: { theme: 'monokai' },
			} )
		);

		await page.setExtraHTTPHeaders( { 'X-Hesh-E2e-No-Save': '1' } );
		await openFileEditor( page, pluginFile );
		await page.goto( postEditor );
		expect( ( await getState( page ) ).meta ).toEqual( {
			hesh_theme: 'monokai',
		} );

		await page.setExtraHTTPHeaders( {} );
		await openFileEditor( page, pluginFile );
		await expect( page.locator( editor ) ).toHaveCSS(
			'background-color',
			monokai.background
		);
		await page.goto( postEditor );
		const { meta } = await getState( page );
		expect( meta.hesh_settings ).toMatchObject( { theme: 'monokai' } );
		expect( meta ).not.toHaveProperty( 'hesh_theme' );
	} );

	test( 'stays off when the user has syntax highlighting off', async ( {
		page,
	} ) => {
		await saveTheme( page, 'monokai' );
		await setHighlightingOff( page, true );
		try {
			await openFileEditor( page, pluginFile );
			await expect( page.locator( '#newcontent' ) ).toBeVisible();
			await expect( page.locator( editor ) ).toHaveCount( 0 );
			await expect( page.locator( '#hesh-file-editor-css' ) ).toHaveCount(
				0
			);
		} finally {
			await setHighlightingOff( page, false );
		}
	} );
} );
