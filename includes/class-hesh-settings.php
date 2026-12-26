<?php
/**
 * Per-user editor settings, stored in the `hesh_settings` user meta.
 *
 * @package HESH_plugin
 */

defined( 'ABSPATH' ) || exit;

/**
 * Registers the settings meta, saves what the settings panel sends, and moves
 * 2.x settings into the meta.
 */
class HESH_Settings {

	const META_KEY = 'hesh_settings';

	/**
	 * The admin-ajax.php action the settings panel saves with.
	 */
	const SAVE_ACTION = 'hesh_save_settings';

	/**
	 * Settings 2.x kept in one user meta each, `hesh_<name>`.
	 */
	const LEGACY_KEYS = array(
		'theme',
		'tabSize',
		'lineWrapping',
		'lineNumbers',
		'fontSize',
		'lineHeight',
		'matchBrackets',
		'matchTags',
		'highlightSelectionMatches',
		'autoCloseTags',
		'autoCloseBrackets',
		'foldGutter',
		'scrollbarStyle',
		'keyMap',
	);

	/**
	 * User meta of 2.x that is deleted without being carried over: the dismissed
	 * state of the UX survey notice (2.3.3 to 2.4.1).
	 */
	const OBSOLETE_KEYS = array( 'surveyNoticeDismissedB' );

	/**
	 * 2.x CodeMirror 5 themes that have a 3.0 counterpart. Other light themes
	 * become `default`, other dark themes the `wordpress` theme.
	 */
	const LEGACY_THEMES = array(
		'wordpress'          => 'wordpress',
		'default'            => 'default',
		'none'               => 'default',
		'dracula'            => 'dracula',
		'monokai'            => 'monokai',
		'nord'               => 'nord',
		'eclipse'            => 'eclipse',
		'gruvbox-dark'       => 'gruvbox-dark',
		'github'             => 'github-light',
		'solarized'          => 'solarized-light',
		'material'           => 'material-dark',
		'material-darker'    => 'material-dark',
		'material-ocean'     => 'material-dark',
		'material-palenight' => 'material-dark',
	);

	const LEGACY_LIGHT_THEMES = array(
		'3024-day',
		'base16-light',
		'duotone-light',
		'elegant',
		'idea',
		'juejin',
		'mdn-like',
		'neat',
		'neo',
		'paraiso-light',
		'ssms',
		'ttcn',
		'xq-light',
		'yeti',
	);

	/**
	 * The JSON schema shared with the JavaScript settings.
	 *
	 * @var array|null
	 */
	private static $schema = null;

	/**
	 * Settings schema from includes/settings-schema.json.
	 *
	 * @return array
	 */
	public static function schema() {
		if ( null === self::$schema ) {
			$schema = wp_json_file_decode( HESH_DIR . 'includes/settings-schema.json', array( 'associative' => true ) );
			unset( $schema['$schema'], $schema['title'] );
			self::$schema = $schema;
		}
		return self::$schema;
	}

	/**
	 * Default value of every setting.
	 *
	 * @return array
	 */
	public static function defaults() {
		return wp_list_pluck( self::schema()['properties'], 'default' );
	}

	/**
	 * Registers the user meta, on `rest_api_init` and `admin_init`: only REST
	 * requests and admin screens use it, so the front end skips reading the schema.
	 * Both can run in one request (the block editor preloads REST data).
	 */
	public static function register() {
		static $registered = false;
		if ( $registered ) {
			return;
		}
		$registered = true;
		register_meta(
			'user',
			self::META_KEY,
			array(
				'type'              => 'object',
				'description'       => __( 'Code editor settings for HTML Editor Syntax Highlighter.', 'html-editor-syntax-highlighter' ),
				'single'            => true,
				'default'           => self::defaults(),
				'sanitize_callback' => array( __CLASS__, 'sanitize' ),
				'auth_callback'     => array( __CLASS__, 'can_edit' ),
				'show_in_rest'      => array(
					// only in responses to the user editing their profile, not in public author data
					'schema' => array_merge( self::schema(), array( 'context' => array( 'edit' ) ) ),
				),
			)
		);
	}

	/**
	 * Users can change their own settings, and administrators anyone's.
	 *
	 * @param bool $allowed   Whether the user can edit the meta.
	 * @param string $meta_key  Meta key.
	 * @param int  $object_id ID of the user the meta belongs to.
	 * @return bool
	 */
	public static function can_edit( $allowed, $meta_key, $object_id ) {
		return current_user_can( 'edit_user', $object_id );
	}

	/**
	 * Address the settings panel saves to.
	 *
	 * @return string
	 */
	public static function save_url() {
		return add_query_arg( 'action', self::SAVE_ACTION, admin_url( 'admin-ajax.php', 'relative' ) );
	}

	/**
	 * Saves the current user's settings, on `wp_ajax_hesh_save_settings`.
	 *
	 * Not saved through `/wp/v2/users/me`: that updates the whole user, so it
	 * fails when anything else about the user is refused (a username on the
	 * `illegal_user_logins` list, for example), or when the site blocks the
	 * users endpoint or the REST API.
	 */
	public static function ajax_save() {
		$nonce = isset( $_POST['_wpnonce'] ) ? sanitize_text_field( wp_unslash( $_POST['_wpnonce'] ) ) : null;
		// The settings panel gets a new nonce and tries once more on this error code
		$error = 'hesh_invalid_nonce';
		if ( null === $nonce && isset( $_SERVER['HTTP_X_WP_NONCE'] ) ) {
			// A page opened before the plugin was updated: up to 3.0.4 the nonce was only in
			// the header, and on this code apiFetch tries again itself. It does so without
			// end, so it is not for requests that lost the header.
			$nonce = sanitize_text_field( wp_unslash( $_SERVER['HTTP_X_WP_NONCE'] ) );
			$error = 'rest_cookie_invalid_nonce';
		}
		if ( ! wp_verify_nonce( (string) $nonce, 'wp_rest' ) ) {
			wp_send_json( array( 'code' => $error ), 403 );
		}

		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- JSON, sanitize() checks every value
		$settings = isset( $_POST['settings'] ) ? json_decode( wp_unslash( $_POST['settings'] ), true ) : null;
		if ( ! is_array( $settings ) ) {
			wp_send_json( array( 'code' => 'hesh_invalid_settings' ), 400 );
		}

		$user_id  = get_current_user_id();
		$settings = self::sanitize( $settings );
		update_user_meta( $user_id, self::META_KEY, $settings );
		// update_user_meta() also returns false when nothing changed
		if ( self::sanitize( get_user_meta( $user_id, self::META_KEY, true ) ) !== $settings ) {
			wp_send_json( array( 'code' => 'hesh_not_saved' ), 500 );
		}
		wp_send_json( $settings );
	}

	/**
	 * Valid settings from any value: unknown keys are dropped, and missing or
	 * invalid values replaced with the default.
	 *
	 * @param mixed $value Settings to check.
	 * @return array
	 */
	public static function sanitize( $value ) {
		$settings = self::defaults();
		if ( ! is_array( $value ) ) {
			return $settings;
		}
		foreach ( self::schema()['properties'] as $key => $property ) {
			if ( ! array_key_exists( $key, $value ) ) {
				continue;
			}
			if ( true === rest_validate_value_from_schema( $value[ $key ], $property, $key ) ) {
				$settings[ $key ] = rest_sanitize_value_from_schema( $value[ $key ], $property, $key );
			}
		}
		return $settings;
	}

	/**
	 * Settings of a user, moving their 2.x settings over the first time.
	 *
	 * @param int $user_id User ID.
	 * @return array
	 */
	public static function get( $user_id ) {
		if ( ! metadata_exists( 'user', $user_id, self::META_KEY ) ) {
			self::migrate( $user_id );
		}
		return self::sanitize( get_user_meta( $user_id, self::META_KEY, true ) );
	}

	/**
	 * Moves the 2.x `hesh_*` user meta into `hesh_settings`, then deletes it.
	 *
	 * @param int $user_id User ID.
	 */
	public static function migrate( $user_id ) {
		// metadata_exists() reads the user meta cache, delete_user_meta() always queries
		foreach ( self::OBSOLETE_KEYS as $key ) {
			if ( metadata_exists( 'user', $user_id, 'hesh_' . $key ) ) {
				delete_user_meta( $user_id, 'hesh_' . $key );
			}
		}

		$legacy = array();
		foreach ( self::LEGACY_KEYS as $key ) {
			if ( metadata_exists( 'user', $user_id, 'hesh_' . $key ) ) {
				$legacy[ $key ] = get_user_meta( $user_id, 'hesh_' . $key, true );
			}
		}
		if ( ! $legacy ) {
			return;
		}

		// not saved: keep the 2.x settings, to try again next time
		if ( ! update_user_meta( $user_id, self::META_KEY, self::from_legacy( $legacy ) ) ) {
			return;
		}
		foreach ( array_keys( $legacy ) as $key ) {
			delete_user_meta( $user_id, 'hesh_' . $key );
		}
	}

	/**
	 * Converts 2.x settings, as stored, to 3.0 settings.
	 *
	 * @param array $legacy Stored 2.x values by setting name.
	 * @return array
	 */
	public static function from_legacy( $legacy ) {
		$settings = array();
		// 2.x stored `false` as an empty string
		$boolean = function ( $value ) {
			return is_bool( $value ) ? $value : in_array( (string) $value, array( '1', 'true' ), true );
		};

		foreach ( array( 'lineWrapping', 'lineNumbers', 'foldGutter', 'matchBrackets', 'highlightSelectionMatches', 'autoCloseTags', 'autoCloseBrackets' ) as $key ) {
			if ( isset( $legacy[ $key ] ) ) {
				$settings[ $key ] = $boolean( $legacy[ $key ] );
			}
		}
		// bracket matching highlights matching tags too now
		if ( isset( $legacy['matchTags'] ) && $boolean( $legacy['matchTags'] ) ) {
			$settings['matchBrackets'] = true;
		}

		foreach ( array( 'tabSize', 'fontSize' ) as $key ) {
			if ( isset( $legacy[ $key ] ) && is_numeric( $legacy[ $key ] ) ) {
				$settings[ $key ] = (int) $legacy[ $key ];
			}
		}
		if ( isset( $legacy['lineHeight'] ) && is_numeric( $legacy['lineHeight'] ) ) {
			$settings['lineHeight'] = (float) $legacy['lineHeight'];
		}

		if ( isset( $legacy['theme'] ) ) {
			$theme = (string) $legacy['theme'];
			if ( isset( self::LEGACY_THEMES[ $theme ] ) ) {
				$settings['theme'] = self::LEGACY_THEMES[ $theme ];
			} else {
				$settings['theme'] = in_array( $theme, self::LEGACY_LIGHT_THEMES, true ) ? 'default' : 'wordpress';
			}
		}

		if ( isset( $legacy['keyMap'] ) ) {
			// the VS Code bindings replace the Sublime Text ones
			$settings['keyMap'] = 'sublime' === $legacy['keyMap'] ? 'vscode' : (string) $legacy['keyMap'];
		}

		return self::sanitize( $settings );
	}
}
