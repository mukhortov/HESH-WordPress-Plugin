<?php
/**
 * Loads the editor on the post edit screens, and the colour theme in the file editors.
 *
 * @package HESH_plugin
 */

defined( 'ABSPATH' ) || exit;

/**
 * Enqueues the block editor or the Classic editor build, whichever the
 * screen uses. The theme and plugin file editors keep core's own editor, in the
 * colours of the user's theme.
 */
class HESH_Assets {

	/**
	 * Enqueues the scripts and styles, on `admin_enqueue_scripts`.
	 *
	 * @param string $hook_suffix The current admin page.
	 */
	public static function enqueue( $hook_suffix ) {
		if ( 'post.php' !== $hook_suffix && 'post-new.php' !== $hook_suffix ) {
			return;
		}
		$screen = get_current_screen();
		if ( ! $screen || ! post_type_supports( $screen->post_type, 'editor' ) ) {
			return;
		}

		$entry      = $screen->is_block_editor() ? 'block-editor' : 'classic-editor';
		$asset_file = HESH_DIR . "build/{$entry}.asset.php";
		if ( ! file_exists( $asset_file ) ) {
			return;
		}
		$asset  = require $asset_file;
		$handle = "hesh-{$entry}";
		$url    = plugins_url( "build/{$entry}", HESH_FILE );

		wp_enqueue_script( $handle, "{$url}.js", $asset['dependencies'], $asset['version'], true );
		wp_set_script_translations( $handle, 'html-editor-syntax-highlighter' );
		wp_enqueue_style( $handle, "{$url}.css", array( 'wp-components' ), $asset['version'] );
		wp_style_add_data( $handle, 'rtl', 'replace' );

		if ( 'classic-editor' === $entry ) {
			// WordPress's emoji script swaps emoji for images in any new DOM, CodeMirror's
			// included, and CodeMirror reads that as the emoji being deleted. Core turns
			// it off for the block editor the same way (wp-admin/edit-form-blocks.php).
			remove_action( 'admin_print_scripts', 'print_emoji_detection_script' );
		}

		$post   = get_post();
		$config = array(
			'settings' => HESH_Settings::get( get_current_user_id() ),
			'saveUrl'  => HESH_Settings::save_url(),
			'postId'   => $post ? $post->ID : 0,
		);
		wp_add_inline_script( $handle, 'window.heshConfig = ' . wp_json_encode( $config ) . ';', 'before' );
	}

	/**
	 * On the theme and plugin file editor screens, before they set up core's editor.
	 */
	public static function load_file_editor() {
		add_filter( 'wp_code_editor_settings', array( __CLASS__, 'file_editor_settings' ) );
	}

	/**
	 * Gives core's code editor the user's colour theme, on `wp_code_editor_settings`.
	 * Core doesn't get here when the user has syntax highlighting off in their profile.
	 *
	 * @param array|false $settings Code editor settings, false when a plugin switched it off.
	 * @return array|false
	 */
	public static function file_editor_settings( $settings ) {
		// leave the theme of another plugin alone
		if ( empty( $settings['codemirror'] ) || ! empty( $settings['codemirror']['theme'] ) ) {
			return $settings;
		}
		$theme      = HESH_Settings::get( get_current_user_id() )['theme'];
		$asset_file = HESH_DIR . 'build/file-editor.asset.php';
		// `default` is core's own look
		if ( 'default' === $theme || ! file_exists( $asset_file ) ) {
			return $settings;
		}
		$asset = require $asset_file;

		wp_enqueue_style( 'hesh-file-editor', plugins_url( 'build/file-editor.css', HESH_FILE ), array( 'code-editor' ), $asset['version'] );
		$settings['codemirror']['theme'] = "hesh-{$theme}";
		return $settings;
	}
}
