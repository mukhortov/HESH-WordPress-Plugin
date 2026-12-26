import { expect, test, type Page } from '@playwright/test';
import {
	codeMirror,
	codeMirrorText,
	createPost,
	editedContent,
	getState,
	openBlockEditor,
	saveSettings,
	setEditorMode,
	setPostContent,
	tokenColor,
} from './helpers';

const editor = '.hesh-block-editor';

const undoButton = ( page: Page ) =>
	page
		.locator(
			'.editor-history__undo, .edit-post-header-toolbar__undo, button[aria-label="Undo"]'
		)
		.first();

test.describe( 'block editor Code Editor', () => {
	test.beforeEach( async ( { page } ) => {
		await openBlockEditor( page );
		await saveSettings( page, {} );
	} );

	test.afterEach( async ( { page } ) => {
		// the editor mode is a saved preference, leave the next test in the visual editor
		await setEditorMode( page, 'visual' );
		// and the settings, which the next test's page loads with
		await saveSettings( page, {} );
	} );

	test( 'runs on the expected WordPress and PHP versions', async ( {
		page,
	}, testInfo ) => {
		const { wpVersion, phpVersion } = await getState( page );
		if ( testInfo.project.name === 'wp-6.5' ) {
			expect( wpVersion ).toMatch( /^6\.5(\.|$)/ );
			expect( phpVersion ).toMatch( /^7\.4\./ );
		} else {
			expect( Number.parseFloat( wpVersion ) ).toBeGreaterThan( 6.5 );
		}
	} );

	test( 'replaces the code editor textarea and highlights shortcodes', async ( {
		page,
	} ) => {
		await setPostContent(
			page,
			'<p class="intro">Hi [gallery ids="1,2"]</p>\n[/matchless]'
		);
		await setEditorMode( page, 'text' );

		await expect( codeMirror( page, editor ) ).toBeVisible();
		await expect(
			page.locator( 'textarea.editor-post-text-editor' )
		).toBeHidden();
		await expect( page.locator( editor ) ).toHaveCount( 1 );
		// the wordpress theme colours HTML and shortcode tag names alike
		expect( await tokenColor( page, editor, 'gallery' ) ).toBe(
			'rgb(0, 183, 255)'
		);
		expect( await tokenColor( page, editor, 'p' ) ).toBe(
			'rgb(0, 183, 255)'
		);
		expect( await tokenColor( page, editor, '"1,2"' ) ).toBe(
			'rgb(250, 149, 109)'
		);
		await expect(
			page.locator( `${ editor } .cm-hesh-unmatchedTag` )
		).toHaveText( '[/matchless]' );
	} );

	test( 'writes every change to the post and keeps it in the visual editor', async ( {
		page,
	} ) => {
		await setEditorMode( page, 'text' );
		await codeMirror( page, editor ).click();
		await page.keyboard.type( '<p>Typed in CodeMirror</p>' );
		await expect
			.poll( () => editedContent( page ) )
			.toBe( '<p>Typed in CodeMirror</p>' );

		// switching back straight away, like with the keyboard shortcut
		await setEditorMode( page, 'visual' );
		await expect
			.poll( () =>
				page.evaluate( () =>
					wp.data
						.select( 'core/block-editor' )
						.getBlocks()
						.map(
							( block: { attributes: { content?: unknown } } ) =>
								String( block.attributes.content )
						)
				)
			)
			.toEqual( [ '<p>Typed in CodeMirror</p>' ] );
	} );

	test( 'brings in changes made outside CodeMirror', async ( { page } ) => {
		await setPostContent( page, '<p>one</p>' );
		await setEditorMode( page, 'text' );
		await expect( codeMirror( page, editor ) ).toHaveText( '<p>one</p>' );

		await setPostContent( page, '<p>two</p>' );
		await expect( codeMirror( page, editor ) ).toHaveText( '<p>two</p>' );

		await undoButton( page ).click();
		await expect.poll( () => editedContent( page ) ).toBe( '<p>one</p>' );
		await expect( codeMirror( page, editor ) ).toHaveText( '<p>one</p>' );
	} );

	// posts from the Classic editor have \r\n line ends
	test( 'undo in the toolbar adds no lines to a post with Windows line ends', async ( {
		page,
	} ) => {
		const id = await createPost(
			page,
			'<p>one</p>\r\n<p>two</p>\r\n<p>three</p>'
		);
		await openBlockEditor(
			page,
			`/wp-admin/post.php?post=${ id }&action=edit`
		);
		await setEditorMode( page, 'text' );
		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+Home' );
		await page.keyboard.type( 'X' );
		await expect
			.poll( () => editedContent( page ) )
			.toBe( 'X<p>one</p>\n<p>two</p>\n<p>three</p>' );

		await undoButton( page ).click();
		await expect
			.poll( () => codeMirrorText( page, editor ) )
			.toBe( '<p>one</p>\n<p>two</p>\n<p>three</p>' );

		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+Home' );
		await page.keyboard.type( 'Y' );
		await expect
			.poll( () => editedContent( page ) )
			.toBe( 'Y<p>one</p>\n<p>two</p>\n<p>three</p>' );
	} );

	test( 'brings in a newer version of a post without edits', async ( {
		page,
	} ) => {
		const id = await createPost( page, '<p>old</p>' );
		await openBlockEditor(
			page,
			`/wp-admin/post.php?post=${ id }&action=edit`
		);
		await setEditorMode( page, 'text' );
		await expect( codeMirror( page, editor ) ).toHaveText( '<p>old</p>' );

		// changed somewhere else, then loaded again by another plugin
		await page.evaluate( async ( postId ) => {
			await wp.apiFetch( {
				path: `/wp/v2/posts/${ postId }`,
				method: 'POST',
				data: { content: '<p>new</p>' },
			} );
			const args = [ 'postType', 'post', postId ];
			wp.data
				.dispatch( 'core' )
				.invalidateResolution( 'getEntityRecord', args );
			await wp.data.resolveSelect( 'core' ).getEntityRecord( ...args );
		}, id );
		await expect( codeMirror( page, editor ) ).toHaveText( '<p>new</p>' );
		// showing it is not an edit
		expect(
			await page.evaluate( () =>
				wp.data.select( 'core/editor' ).isEditedPostDirty()
			)
		).toBe( false );

		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+End' );
		await page.keyboard.type( 'X' );
		await expect.poll( () => editedContent( page ) ).toBe( '<p>new</p>X' );
	} );

	test( 'keeps undo inside CodeMirror', async ( { page } ) => {
		await setPostContent( page, '<p>before</p>' );
		await setEditorMode( page, 'text' );
		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+End' );
		await page.keyboard.type( '\n<p>after</p>' );
		await expect
			.poll( () => editedContent( page ) )
			.toBe( '<p>before</p>\n<p>after</p>' );

		await page.keyboard.press( 'ControlOrMeta+z' );
		// CodeMirror undid the typing, the block editor did not also undo the earlier edit
		await expect
			.poll( () => editedContent( page ) )
			.toBe( '<p>before</p>' );
		await expect( codeMirror( page, editor ) ).toHaveText(
			'<p>before</p>'
		);
	} );

	test( 'Backspace deletes an empty pair only with Auto-close brackets on', async ( {
		page,
	} ) => {
		await setEditorMode( page, 'text' );
		await codeMirror( page, editor ).click();
		await page.keyboard.type( '<a href=""' );
		await page.keyboard.press( 'ArrowLeft' );
		await page.keyboard.press( 'Backspace' );
		await expect.poll( () => editedContent( page ) ).toBe( '<a href="' );

		await page
			.getByRole( 'button', { name: 'Code editor settings' } )
			.click();
		await page.getByLabel( 'Auto-close brackets and quotes' ).check();
		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+a' );
		await page.keyboard.press( 'Backspace' );
		await page.keyboard.type( '<a href="' );
		await expect.poll( () => editedContent( page ) ).toBe( '<a href=""' );
		await page.keyboard.press( 'Backspace' );
		await expect.poll( () => editedContent( page ) ).toBe( '<a href=' );
	} );

	test( 'undo in the search panel leaves the post alone', async ( {
		page,
	} ) => {
		await setEditorMode( page, 'text' );
		await codeMirror( page, editor ).click();
		await page.keyboard.type( '<p>one</p>' );
		await page.waitForTimeout( 600 ); // a separate undo step
		await page.keyboard.type( ' two' );
		await expect
			.poll( () => editedContent( page ) )
			.toBe( '<p>one</p> two' );

		await page.keyboard.press( 'ControlOrMeta+f' );
		const search = page.locator(
			`${ editor } .cm-search input[name="search"]`
		);
		await expect( search ).toBeFocused();
		await page.keyboard.type( 'onx' );
		await page.keyboard.press( 'ControlOrMeta+z' );
		// the search field undid its own typing, the post did not change
		await expect( search ).not.toHaveValue( 'onx' );
		expect( await editedContent( page ) ).toBe( '<p>one</p> two' );
	} );

	test( 'keeps text typed into the textarea while CodeMirror loads', async ( {
		page,
	} ) => {
		// CodeMirror waits for the Vim keymap chunk, hold it back
		await saveSettings( page, { keyMap: 'vim' } );
		await page.route( '**/build/keymap-vim.js*', async ( route ) => {
			await new Promise( ( resolve ) => setTimeout( resolve, 6000 ) );
			await route.continue();
		} );
		await openBlockEditor( page );
		await setEditorMode( page, 'text' );
		await page.locator( 'textarea.editor-post-text-editor' ).click();
		await page.keyboard.type( 'typed while loading' );

		await expect( codeMirror( page, editor ) ).toBeVisible();
		await expect( codeMirror( page, editor ) ).toHaveText(
			'typed while loading'
		);
		expect( await editedContent( page ) ).toBe( 'typed while loading' );
	} );

	test( 'keeps the post and its template apart', async ( { page } ) => {
		// an unedited post, so neither it nor its template has edits
		const postId = await page.evaluate(
			async () =>
				(
					await wp.apiFetch< { id: number } >( {
						path: '/wp/v2/posts',
						method: 'POST',
						data: {
							title: 'Post and template',
							content: '<p>Post content</p>',
							status: 'draft',
						},
					} )
				).id
		);
		await openBlockEditor(
			page,
			`/wp-admin/post.php?post=${ postId }&action=edit`
		);
		await setEditorMode( page, 'text' );
		await expect( codeMirror( page, editor ) ).toHaveText(
			'<p>Post content</p>'
		);

		// Edit template and come back without leaving code view. WordPress 7
		// keeps the same textarea for the post and its template.
		// Navigate via the editor API — the Document sidebar "Template options"
		// control is flaky / renamed on wp-latest and times out in CI.
		const templateId = await (
			await page.waitForFunction(
				() =>
					wp.data.select( 'core/editor' ).getCurrentTemplateId?.() ??
					// WordPress 6.5
					wp.data.select( 'core/edit-post' ).getEditedPostTemplate()
						?.id
			)
		).jsonValue();
		await page.evaluate(
			( id ) =>
				wp.data
					.select( 'core/editor' )
					.getEditorSettings()
					.onNavigateToEntityRecord( {
						postId: id,
						postType: 'wp_template',
					} ),
			templateId
		);
		await expect
			.poll( () =>
				page.evaluate( () =>
					wp.data.select( 'core/editor' ).getCurrentPostType()
				)
			)
			.toBe( 'wp_template' );
		await expect( codeMirror( page, editor ) ).toContainText(
			'wp:template-part'
		);
		await page.evaluate(
			( id ) =>
				wp.data
					.select( 'core/editor' )
					.getEditorSettings()
					.onNavigateToEntityRecord( {
						postId: id,
						postType: 'post',
					} ),
			postId
		);
		await expect
			.poll( () =>
				page.evaluate( () =>
					wp.data.select( 'core/editor' ).getCurrentPostType()
				)
			)
			.toBe( 'post' );

		await expect( codeMirror( page, editor ) ).toHaveText(
			'<p>Post content</p>'
		);
		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+End' );
		await page.keyboard.type( '!' );
		await expect
			.poll( () => editedContent( page ) )
			.toBe( '<p>Post content</p>!' );
	} );

	test( 'opens the template straight after typing in a large post', async ( {
		page,
	} ) => {
		const postId = await page.evaluate(
			async ( content ) =>
				(
					await wp.apiFetch< { id: number } >( {
						path: '/wp/v2/posts',
						method: 'POST',
						data: { title: 'Large post', content, status: 'draft' },
					} )
				).id,
			Array.from(
				{ length: 3000 },
				( _, line ) => `<p>Line ${ line } of a large post</p>`
			).join( '\n' )
		);
		await openBlockEditor(
			page,
			`/wp-admin/post.php?post=${ postId }&action=edit`
		);
		await setEditorMode( page, 'text' );
		// the template's id, once WordPress has loaded it
		const templateId = await (
			await page.waitForFunction(
				() =>
					wp.data.select( 'core/editor' ).getCurrentTemplateId?.() ??
					// WordPress 6.5
					wp.data.select( 'core/edit-post' ).getEditedPostTemplate()
						?.id
			)
		).jsonValue();
		const errors: string[] = [];
		page.on( 'pageerror', ( error ) => errors.push( error.message ) );
		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+End' );
		await page.keyboard.type( '!' );
		// what Template options > Edit template does, before anything else runs
		await page.evaluate(
			( id ) =>
				wp.data
					.select( 'core/editor' )
					.getEditorSettings()
					.onNavigateToEntityRecord( {
						postId: id,
						postType: 'wp_template',
					} ),
			templateId
		);
		await expect( codeMirror( page, editor ) ).toContainText(
			'wp:template-part'
		);
		expect( errors ).toEqual( [] );
		expect(
			await page.evaluate(
				( id ) =>
					wp.data
						.select( 'core' )
						.getEditedEntityRecord( 'postType', 'post', id )
						.content as string,
				postId
			)
		).toMatch( /!$/ );
	} );

	test( 'starts when a post opens in code view, and saves with Ctrl+S', async ( {
		page,
	} ) => {
		await setPostContent(
			page,
			'<!-- wp:paragraph -->\n<p>saved [shortcode]</p>\n<!-- /wp:paragraph -->'
		);
		await setEditorMode( page, 'text' );
		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+s' );
		await expect
			.poll( () =>
				page.evaluate(
					() => ! wp.data.select( 'core/editor' ).isEditedPostDirty()
				)
			)
			.toBe( true );
		const postId = await page.evaluate( () =>
			wp.data.select( 'core/editor' ).getCurrentPostId()
		);

		await openBlockEditor(
			page,
			`/wp-admin/post.php?post=${ postId }&action=edit`
		);
		await expect( codeMirror( page, editor ) ).toBeVisible();
		expect( await codeMirrorText( page, editor ) ).toContain(
			'<p>saved [shortcode]</p>'
		);
	} );

	test( 'starts for a user who disabled the visual editor in their profile', async ( {
		page,
	} ) => {
		const id = await createPost( page, '<p>Hi [gallery ids="1,2"]</p>' );
		await page.setExtraHTTPHeaders( { 'X-Hesh-E2e-No-Visual': '1' } );
		await openBlockEditor(
			page,
			`/wp-admin/post.php?post=${ id }&action=edit`
		);
		// WordPress still counts the visual editor as the one that is open
		await expect( codeMirror( page, editor ) ).toBeVisible();
		await expect(
			page.locator( 'textarea.editor-post-text-editor' )
		).toBeHidden();
		await expect(
			page.locator( `${ editor } .hesh-settings-row button` ).first()
		).toBeVisible();

		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+End' );
		await page.keyboard.type( 'typed' );
		expect( await editedContent( page ) ).toContain( 'typed' );
		await page.keyboard.press( 'ControlOrMeta+s' );
		await expect
			.poll( () =>
				page.evaluate(
					() => ! wp.data.select( 'core/editor' ).isEditedPostDirty()
				)
			)
			.toBe( true );
		await page.setExtraHTTPHeaders( {} );
	} );

	test( 'redoes with Ctrl+Shift+Z on Windows', async ( { page } ) => {
		// CodeMirror reads the platform when it loads
		await page.addInitScript( () => {
			Object.defineProperty( Navigator.prototype, 'platform', {
				get: () => 'Win32',
			} );
		} );
		await openBlockEditor( page );
		await setPostContent( page, '<p>before</p>' );
		await setEditorMode( page, 'text' );
		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'Control+End' );
		await page.keyboard.type( '!' );
		await page.waitForTimeout( 600 ); // a separate undo step
		await page.keyboard.type( '?' );
		await page.keyboard.press( 'Control+z' );
		await expect
			.poll( () => editedContent( page ) )
			.toBe( '<p>before</p>!' );
		// as Windows browsers send it, key "Z" with Shift: with history left to
		// undo, a lowercase "z" would find Ctrl+Z's undo first
		await page.keyboard.press( 'Control+Shift+Z' );
		await expect
			.poll( () => editedContent( page ) )
			.toBe( '<p>before</p>!?' );
		await expect( codeMirror( page, editor ) ).toHaveText(
			'<p>before</p>!?'
		);
	} );

	test( 'Emacs Ctrl+S searches without also saving the post on Windows', async ( {
		page,
	} ) => {
		await page.addInitScript( () => {
			Object.defineProperty( Navigator.prototype, 'platform', {
				get: () => 'Win32',
			} );
		} );
		await saveSettings( page, { keyMap: 'emacs' } );
		await openBlockEditor( page );
		await setPostContent(
			page,
			'<p>unfinished one unfinished two unfinished three</p>'
		);
		await setEditorMode( page, 'text' );
		await codeMirror( page, editor ).click();
		await page.evaluate( () => {
			window.heshSaveStarted = false;
			wp.data.subscribe( () => {
				if ( wp.data.select( 'core/editor' ).isSavingPost() ) {
					window.heshSaveStarted = true;
				}
			} );
		} );
		await page.keyboard.press( 'Control+s' );
		await expect( page.locator( `${ editor } .cm-search` ) ).toBeVisible();
		// and in the search field, Ctrl+S and Ctrl+R go to the next and previous match
		await page.keyboard.type( 'unfinished' );
		const selectedMatch = () =>
			page
				.locator( `${ editor } .cm-searchMatch` )
				.evaluateAll( ( matches ) =>
					matches.findIndex( ( match ) =>
						match.classList.contains( 'cm-searchMatch-selected' )
					)
				);
		await page.keyboard.press( 'Control+s' );
		await expect.poll( selectedMatch ).toBe( 0 );
		await page.keyboard.press( 'Control+s' );
		await expect.poll( selectedMatch ).toBe( 1 );
		await page.keyboard.press( 'Control+r' );
		await expect.poll( selectedMatch ).toBe( 0 );
		await page.waitForTimeout( 1000 ); // time for a save to start
		expect(
			await page.evaluate( () => ( {
				saveStarted: window.heshSaveStarted,
				dirty: wp.data.select( 'core/editor' ).isEditedPostDirty(),
			} ) )
		).toEqual( { saveStarted: false, dirty: true } );
	} );

	test( 'leaves Ctrl/Cmd+Shift+\\ to distraction free mode, at a tag too', async ( {
		page,
	} ) => {
		await setPostContent( page, '<p>Hello</p>' );
		await setEditorMode( page, 'text' );
		await codeMirror( page, editor ).click();
		// next to a bracket, where CodeMirror jumps to the matching one
		await page.keyboard.press( 'ControlOrMeta+Home' );
		await page.keyboard.press( 'ArrowRight' );
		await page.keyboard.press( 'ArrowRight' );
		await page.keyboard.press( 'ArrowRight' );
		const distractionFree = () =>
			page.evaluate( () => {
				const preferences = wp.data.select( 'core/preferences' );
				return !! (
					preferences.get( 'core', 'distractionFree' ) ||
					preferences.get( 'core/edit-post', 'distractionFree' )
				);
			} );
		try {
			await page.keyboard.press( 'ControlOrMeta+Shift+Backslash' );
			await expect.poll( distractionFree ).toBe( true );
		} finally {
			// a saved preference
			await page.evaluate( () => {
				for ( const scope of [ 'core', 'core/edit-post' ] ) {
					wp.data
						.dispatch( 'core/preferences' )
						.set( scope, 'distractionFree', false );
				}
			} );
		}
	} );

	test( 'keeps the cursor and the search panel below the sticky toolbar', async ( {
		page,
	} ) => {
		await setPostContent(
			page,
			Array.from(
				{ length: 200 },
				( _, line ) => `<p>Line ${ line }</p>`
			).join( '\n' )
		);
		await setEditorMode( page, 'text' );
		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+End' );
		// up past the top of the window, so CodeMirror scrolls the cursor into view
		for ( let line = 0; line < 80; line++ ) {
			await page.keyboard.press( 'ArrowUp' );
		}
		const toolbar = page.locator(
			'.editor-text-editor__toolbar, .edit-post-text-editor__toolbar'
		);
		const toolbarBottom = async () => {
			const box = ( await toolbar.boundingBox() )!;
			return box.y + box.height;
		};
		const cursor = ( await page
			.locator( `${ editor } .cm-cursor` )
			.first()
			.boundingBox() )!;
		expect( cursor.y ).toBeGreaterThanOrEqual(
			( await toolbarBottom() ) - 1
		);

		await page.keyboard.press( 'ControlOrMeta+f' );
		const panel = page.locator( `${ editor } .cm-panels-top` );
		await expect( panel ).toBeVisible();
		expect( ( await panel.boundingBox() )!.y ).toBeGreaterThanOrEqual(
			( await toolbarBottom() ) - 1
		);
	} );

	test( 'keeps the code where it was when code view opens again', async ( {
		page,
	} ) => {
		// lines of many lengths, some of which wrap elsewhere without line numbers
		await page.setViewportSize( { width: 390, height: 800 } );
		const id = await createPost(
			page,
			Array.from(
				{ length: 150 },
				( _, line ) =>
					`<p>row ${ line }${ ' some words'.repeat(
						( line * 7 ) % 40
					) }</p>`
			).join( '\n' )
		);
		await openBlockEditor(
			page,
			`/wp-admin/post.php?post=${ id }&action=edit`
		);
		await setEditorMode( page, 'text' );
		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+End' );
		await page.waitForTimeout( 500 );
		const line = page.locator( `${ editor } .cm-activeLine` );
		const lineTop = async () => ( await line.boundingBox() )!.y;
		const before = await lineTop();
		for ( let i = 0; i < 4; i++ ) {
			await setEditorMode( page, 'visual' );
			await expect( page.locator( editor ) ).toHaveCount( 0 );
			await setEditorMode( page, 'text' );
			await expect( line ).toBeInViewport();
			await page.waitForTimeout( 700 );
			expect( Math.abs( ( await lineTop() ) - before ) ).toBeLessThan(
				3
			);
		}
	} );

	test( 'opens at the top when WordPress offers a newer autosave', async ( {
		page,
	} ) => {
		const id = await createPost(
			page,
			Array.from(
				{ length: 200 },
				( _, line ) => `<p>row ${ line }</p>`
			).join( '\n' )
		);
		await page.evaluate( async ( postId ) => {
			const path = `/wp/v2/posts/${ postId }`;
			await wp.apiFetch( {
				path,
				method: 'POST',
				data: { status: 'publish' },
			} );
			await wp.apiFetch( {
				path: `${ path }/autosaves`,
				method: 'POST',
				data: { title: 'Test', content: '<p>newer</p>', excerpt: '' },
			} );
			localStorage.setItem(
				`hesh-selection-${ postId }`,
				JSON.stringify( {
					anchor: 2000,
					head: 2000,
					top: 1900,
					offset: 60,
				} )
			);
		}, id );
		await page.setExtraHTTPHeaders( { 'X-Hesh-E2e-No-Visual': '1' } );
		await openBlockEditor(
			page,
			`/wp-admin/post.php?post=${ id }&action=edit`
		);
		await expect( codeMirror( page, editor ) ).toBeVisible();
		await page.waitForTimeout( 1000 );
		await expect(
			page.locator( 'a, button', { hasText: 'View the autosave' } )
		).toBeInViewport();
		await page.setExtraHTTPHeaders( {} );
	} );

	test( 'keeps the settings panel on screen at phone width', async ( {
		page,
	} ) => {
		await page.setViewportSize( { width: 375, height: 812 } );
		await setEditorMode( page, 'text' );
		await page
			.getByRole( 'button', { name: 'Code editor settings' } )
			.click();
		const panel = page.locator(
			'.hesh-settings-menu__content .components-popover__content'
		);
		await expect( panel ).toBeVisible();
		await expect
			.poll( async () => {
				const box = ( await panel.boundingBox() )!;
				return box.x >= 0 && box.x + box.width <= 375;
			} )
			.toBe( true );
	} );

	test( 'writes every change to a large post at once', async ( { page } ) => {
		await setPostContent(
			page,
			Array.from(
				{ length: 3000 },
				( _, line ) => `<p>Line ${ line } of a large post</p>`
			).join( '\n' )
		);
		await setEditorMode( page, 'text' );
		// With dir="auto", writing the post into core's hidden textarea works out
		// the text direction of all of it, which takes seconds in a large post.
		await expect( codeMirror( page, editor ) ).toBeVisible();
		await expect(
			page.locator( 'textarea.editor-post-text-editor' )
		).not.toHaveAttribute( 'dir' );
		await codeMirror( page, editor ).click();
		await page.keyboard.press( 'ControlOrMeta+End' );
		await page.keyboard.type( '\n<p>typed</p>' );
		// no waiting: saving, the leave-page warning and other plugins can read the post any time
		expect(
			( await editedContent( page ) ).endsWith( '<p>typed</p>' )
		).toBe( true );

		await page.keyboard.press( 'ControlOrMeta+s' );
		await expect
			.poll(
				() =>
					page.evaluate( () => {
						const store = wp.data.select( 'core/editor' );
						return (
							! store.isSavingPost() &&
							! store.isEditedPostDirty()
						);
					} ),
				{ timeout: 60_000 }
			)
			.toBe( true );
		const saved = await page.evaluate( () =>
			wp.apiFetch< { content: { raw: string } } >( {
				path: `/wp/v2/posts/${ wp.data
					.select( 'core/editor' )
					.getCurrentPostId() }?context=edit`,
			} )
		);
		expect( saved.content.raw.endsWith( '<p>typed</p>' ) ).toBe( true );

		// leaving code view takes the latest typing along
		await page.keyboard.type( '<p>more</p>' );
		await setEditorMode( page, 'visual' );
		await expect
			.poll( () => editedContent( page ) )
			.toContain( '<p>more</p>' );
	} );

	test( 'applies and saves settings', async ( { page } ) => {
		await setEditorMode( page, 'text' );
		await expect( codeMirror( page, editor ) ).toBeVisible();
		await page
			.getByRole( 'button', { name: 'Code editor settings' } )
			.click();
		await page.getByLabel( 'Theme' ).selectOption( 'dracula' );
		await page.getByLabel( 'Line numbers' ).uncheck();
		await expect(
			page.locator( `${ editor } .cm-lineNumbers` )
		).toHaveCount( 0 );
		await expect
			.poll( () =>
				page
					.locator( `${ editor } .cm-editor` )
					.evaluate(
						( element ) =>
							getComputedStyle( element ).backgroundColor
					)
			)
			.toBe( 'rgb(40, 42, 54)' );

		await expect
			.poll( async () => ( await getState( page ) ).meta.hesh_settings )
			.toMatchObject( { theme: 'dracula', lineNumbers: false } );
	} );

	test( 'saves a setting changed just before leaving the page', async ( {
		page,
	} ) => {
		await setEditorMode( page, 'text' );
		await expect( codeMirror( page, editor ) ).toBeVisible();
		await page
			.getByRole( 'button', { name: 'Code editor settings' } )
			.click();
		await page.getByLabel( 'Theme' ).selectOption( 'nord' );
		// gone well before the 500ms the settings wait for more changes
		await page.goto( 'about:blank' );

		await openBlockEditor( page );
		await expect
			.poll( async () => ( await getState( page ) ).meta.hesh_settings )
			.toMatchObject( { theme: 'nord' } );
	} );

	test( 'opens with the default theme and keys when their chunks fail to load', async ( {
		page,
	} ) => {
		await saveSettings( page, { theme: 'dracula', keyMap: 'vim' } );
		await page.route(
			/\/build\/(theme-dracula|keymap-vim)\.js/,
			( route ) => route.abort()
		);
		await openBlockEditor( page );
		await setEditorMode( page, 'text' );

		await expect( codeMirror( page, editor ) ).toBeVisible();
		// the bundled WordPress theme
		await expect
			.poll( () =>
				page
					.locator( `${ editor } .cm-editor` )
					.evaluate(
						( element ) =>
							getComputedStyle( element ).backgroundColor
					)
			)
			.toBe( 'rgb(42, 48, 54)' );
		// default keys, in Vim's normal mode x, y and z would not insert text
		await codeMirror( page, editor ).click();
		await page.keyboard.type( 'xyz' );
		await expect.poll( () => editedContent( page ) ).toBe( 'xyz' );
		// the settings are there to pick something else
		await expect(
			page.getByRole( 'button', { name: 'Code editor settings' } )
		).toBeVisible();
	} );

	test( 'moves 2.x settings into hesh_settings', async ( { page } ) => {
		await page.evaluate( () =>
			wp.apiFetch( {
				path: '/hesh-e2e/v1/legacy-settings',
				method: 'POST',
				data: {
					theme: 'cobalt',
					keyMap: 'sublime',
					lineNumbers: '',
					lineWrapping: '1',
					matchTags: '1',
					fontSize: '16',
					lineHeight: '1.25',
					scrollbarStyle: '1',
					surveyNoticeDismissedB: '1',
				},
			} )
		);
		await openBlockEditor( page );
		expect(
			await page.evaluate( () => window.heshConfig?.settings )
		).toMatchObject( {
			theme: 'wordpress',
			keyMap: 'vscode',
			lineNumbers: false,
			lineWrapping: true,
			matchBrackets: true,
			fontSize: 16,
			lineHeight: 1.25,
		} );
		const { meta } = await getState( page );
		expect( Object.keys( meta ) ).toEqual( [ 'hesh_settings' ] );
	} );
} );
