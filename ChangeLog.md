# Changelog

## 3.0.4

Fixes edits that could be lost, highlighting that disappeared while editing, `Ctrl+S` and the scroll position.
* Lost edits: with an invisible character on screen (a zero width space or byte order mark, for example), a _Replace all_ or _Undo_ further up could make CodeMirror throw in the middle of the update, and the change never reached the post.
* Highlighting: HTML could lose its colours after an edit, and posts over 100,000 characters kept uncoloured lines. The visible code is now parsed first, and until it is done, also on slow computers. Typing in a 95 KB post takes about 18 ms per key instead of 102 ms.
* Block editor: _Undo_ in the toolbar no longer adds blank lines to posts with Windows line ends, and a newer version of the post from the server is shown instead of being overwritten by the next key press.
* Block editor: the plugin starts for users who disabled the visual editor in their profile. Their settings button is above the code.
* Classic editor: `Ctrl+S`/`Cmd+S` saves when the _Publish_ box is collapsed, and from the search, go to line and Vim panels. When there is no button to save with, it autosaves, like WordPress's own textarea. With Emacs keys, `Ctrl+S` and `Ctrl+R` in the search panel no longer reach the browser when nothing matches.
* Scroll position: the code comes back where it was after a save, or when code view opens again. It moved by several lines each time. Opening a post no longer scrolls away from WordPress's offer to restore a newer version of it.
* GitHub downloads: 3.0.1, 3.0.2 and 3.0.3 had some files from an earlier version in them. The releases on WordPress.org were right.
* Known limit: posts with around 8,000 shortcodes or more open more slowly than in 3.0.3.

## 3.0.3

Brings the plugin's themes back to the Theme & Plugin file editors.
* The Theme & Plugin file editors use the theme chosen in the plugin's settings, like in 2.x. They are still WordPress's own code editor (CodeMirror 5), with its error checking, and stay off when _Syntax Highlighting_ is off in the user's profile. The other settings don't apply there. _Default_ is WordPress's own look.
* 2.x settings are deleted only once they are saved as 3.0 settings. They were lost when saving failed.

## 3.0.2

Fixes settings that could not be saved, and brings back the 2.x colours of three themes.
* Settings ([#123](https://github.com/mukhortov/HESH-WordPress-Plugin/issues/123)): changing the theme or another setting could fail with _Your settings could not be saved_. 3.0 saved them through `/wp/v2/users/me`, which updates the whole user, so it failed when WordPress or another plugin refused anything else about the user, or blocked that address. They are now saved on their own through `admin-ajax.php`, like in 2.x.
* _Monokai_ has its 2.x colours again. 3.0 replaced the theme with a different one of the same name, which gave most of the code another colour. Inline `style` values, `@media` and some JavaScript variables still look a little different from 2.x.
* _Default_: attribute names and the brackets of tags are coloured again, they were plain text in 3.0. Tag names and entities have their 2.x colours too.
* _WordPress_: matching brackets and tags are highlighted like in 2.x, not only underlined, and CSS colours like `#fff` are coloured again.
* The other themes keep their 3.0 colours in this version. Of these, Dracula, Nord, Eclipse, Gruvbox Dark, GitHub Light, Solarized Light and Material Dark differ from the 2.x themes they replaced.

## 3.0.1

Fixes the highlighting regressions reported after 3.0.0.
* Non-Latin text and typographic quotes ([#121](https://github.com/mukhortov/HESH-WordPress-Plugin/issues/121)): highlighting no longer stops after Cyrillic, Greek or other non-Latin characters. Typographic quotes (`“”`, `‘’`, `«»`) open an attribute value only after `=`, so apostrophes in words like `don’t` stay text.
* Page builder markup ([#123](https://github.com/mukhortov/HESH-WordPress-Plugin/issues/123)): non-void elements written as self-closing (`<div />`) no longer break the tag structure for the rest of the document, and bracketed numbers like `[0]` are not read as shortcodes.
* Uncoloured code: CodeMirror's incremental parser could leave part of the document unparsed on first paint, after a settings change (such as _Auto-close HTML tags_) reconfigured the editor, or while editing. The editor now makes sure the visible range is parsed in each of these cases.
* Classic editor: TinyMCE selection bookmarks (`mce_SELRES_start` / `mce_SELRES_end` spans) are stripped when the Text tab reads the content, with a linear, quote-aware scan.
* Tested with WordPress 7.2.

## 3.0.0

**Upgrading from 2.x.** 3.0 is a rewrite on CodeMirror 6. Each user's settings carry over the first time they open a post or page for editing, with these changes:
* _Sublime Text_ key bindings become _VS Code_ ones. _Vim_ and _Emacs_ stay.
* 13 themes instead of 69. Dracula, Monokai, Nord, Eclipse, Gruvbox Dark, GitHub, Solarized and the Material themes switch to their 3.0 version, any other theme to _Default_ (light themes) or _WordPress_ (dark themes).
* _Match tags_ is part of _Match brackets_, and _Show scrollbars_ is gone.
* The Theme & Plugin file editors go back to WordPress's own code editor, which is on when _Syntax Highlighting_ is on in the user's profile. The HESH settings don't apply there. It checks HTML, JavaScript and JSON files for errors, but not PHP or CSS.
* Like 2.5.0, it needs WordPress 6.5 or later and PHP 7.4 or later.
* The 2.x settings are moved, not copied: a user who has opened a post in 3.0 starts from the default settings if the site goes back to 2.x.

**Changes**
* Rewritten in TypeScript on CodeMirror 6, built with `@wordpress/scripts`. HTML, CSS and JavaScript come from `@codemirror/lang-html`; shortcodes from a small Lezer grammar mixed into HTML with `parseMixed`.
* Block editor _Code Editor_: every change is written to the post with `editEntityRecord` as you type, changes made outside the editor (toolbar undo, saving) are brought in, and undo stays inside CodeMirror. Works with the WordPress 6.5 (`.edit-post-text-editor`) and 6.6+ (`.editor-text-editor`) markup.
* Classic editor Text tab: CodeMirror reads and writes the post textarea, so Quicktags buttons, the link dialog, Add Media, the Visual tab, autosave and word count keep working. `Ctrl+S`/`Cmd+S` saves, waiting for an autosave in progress to finish (2.x did nothing then), and `F11` toggles fullscreen.
* The Theme & Plugin file editors are left to WordPress's own code editor (CodeMirror 5).
* 13 themes, including the custom WordPress theme. The key bindings, and the themes other than Default and WordPress, load on demand.
* Closing shortcodes without an opening tag are marked, like in 2.x.
* Settings: one `hesh_settings` user meta registered with a JSON schema and saved with `apiFetch` to `/wp/v2/users/me`, a settings panel built with `@wordpress/components`, and a one-time move of the 2.x `hesh_*` user meta. Deleting the plugin removes the settings.
* Tests: Vitest unit tests (shortcode parser on the README sample text, settings), Playwright end-to-end tests on WordPress 6.5 and the latest version in WordPress Playground, and Plugin Check.

## 2.5.0
* Tested with WordPress 7.1. Now requires WordPress 6.5 or later and PHP 7.4 or later.
* Fixed: in the Gutenberg _Code Editor_, changes were lost when switching back to the _Visual Editor_ with the keyboard shortcut. Changes are now saved as you type, the same way the core code editor does it.
* Fixed: the highlighter did not start when a post opened directly in the Gutenberg _Code Editor_.
* Fixed: undoing with the Gutenberg toolbar, or content changed by saving, now shows up in the _Code Editor_.
* Fixed: Gutenberg _Code Editor_ layout styles for the `.editor-text-editor` markup in WordPress 6.6 and later.
* Fixed: turning off Line Wrap or Numbering did not stay off after reloading the page ([#88](https://github.com/mukhortov/HESH-WordPress-Plugin/issues/88)).
* Fixed: the editor failed to start the first time a user opened it.
* Fixed: JavaScript error in the Theme & Plugin editors. The built-in WordPress code editor is now switched off with the `wp_code_editor_settings` filter instead of being dequeued.
* Fixed: duplicate element IDs in the Key Bindings options ([#90](https://github.com/mukhortov/HESH-WordPress-Plugin/issues/90)).
* Security: settings are validated against their allowed values before they are saved, and all output is escaped.
* The settings panel can now be translated.
* Only loads on the post, theme and plugin editor screens.
* Removed the old UX survey code.

## 2.4.4
* Added about 15 new themes

## 2.4.3
* Updated css for wordpress v5.8

## 2.4.2
* removing survey notice

## 2.4.1
* fixed bug: notification would not dismiss if the visual editor was open
* fix bug: Setting Form can now submit from memory, not just when the dom is in the page.

## 2.4.0
* updating a major number so I can review downloads more accurately.
* reorganized the codebase
* Reverting the name-change of `hesh.php`
This name-change of `html-editor-syntax-highlighter.php` to `hesh.php` caused the plugin to deactivate itself because the php file was missing. Reverting the name-change of `hesh.php` will cause this all over again, but hey.

## 2.3.5
* remove Github Updater headers
* testing WP update Process

## 2.3.4
* fixing typo `$this->$surveyLink` to `$this->surveyLink`

## 2.3.3
* Updated Release process
* Fix bug: #80 Only activate on pages where the editor will run
* Added UX survey notice.

## 2.3.2
* added a seventh screenshot
* removed [`smartIndent`](https://codemirror.net/doc/manual.html#option_smartIndent) because its annoying
* fixed gulp watch task
* updated FAQ

## 2.3.1
* Fixing JS error in issue #81 _(Hopefully?)_
* Updating authorship so James can get a job. Will revert to Peter Later...

## 2.3.0
* Support for Gutenberg Code Editor!
* Added new themes: Codepen and Wordpress (which is now the default).
* Created new screenshots for the plugin page.
* New Logo based on `<W/>`.
* Updated FAQ with Gutenberg info.
* Changed build steps to only export one `.css` and `.js` file

## 2.2.6
* added Gutenberg information after the update to WordPress version 5.0

## 2.2.5
* fixed bug: #75 removing `f` typo

## 2.2.4
* fixed bug: Allow Multiple Instances of CodeMirror on a page #71
* fixed bug: js error when custom post type does not support 'editor' feature #62

## 2.2.3
* A patch for WP 4.9. No more double editors in theme/plugin editors.

## 2.2.2
* fixed bug: github updater in production issue #52
* updated Codemirror to latest release version

## 2.2.1
* fixed bug: editor was not stopping when switching between visual editor and text. reverted fix for #50

## 2.2.0
* added search & replace with dialog
* added highlighting options
* added auto-close tags and brackets option
* added code-folding option
* added scrollbars option
* added keyMap options
* added _Default_ and _None_ themes
* fixed bug: made tab management agnostic to tab count and names - #50

## 2.1.0
* added search #31
* add highlighting for `<!--nextpage-->` #15 
* fixed bug: #51 Theme and Plugin Editor not working

## 2.0.1
* fixed bug: #29 esc key weirdness
* fixed bug: #30 don't steal editor focus from title on _'Add New Post'_
* fixed bug: #43 scrollbar appears in middle of text editor
* fixed bug: #45 toolbar can be too big

## 2.0.0
* The HESH editor now has parity with the standard WP text editor, including compatibility with the _'Enable full-height editor and distraction-free functionality'_ (The last option located under '_Screen Options_' tab at the top of the page).
	* Behavior with full _'Enable full-height editor and distraction-free functionality' __enabled__:
		* The fullscreen button enables '_distraction-free_' mode. All other controls on the screen fade away.
		* The editor has a dynamic height based on its text content. This is the '_full height editor_'. The editor still has a min-height of 300px.
		* The editor toolbar fixes to the top of the screen while scrolling down the editor's length.
	* Behavior with full _'Enable full-height editor and distraction-free functionality' __disabled__:
		* The fullscreen button puts the editor into the traditional fullscreen mode.
		* The editor has a '_content resize handle_' in the bottom right. Dragging this will resize the editor's height with a min-height of 70px.
		* The editor content vertically scrolls within the resize height.
* Syntax highlighting on Theme and Plugin Editor pages.
	* Dynamically picks the right file type for highlighting.
* Fixed bug: native wp editor buttons work on content. No longer overwrites with emulating buttons
* __Settings:__
	* added an extendable settings panel
	* saves settings to WordPress user profile
	* added more text customization settings
* Fixed some release bugs in [issue 24](https://github.com/mukhortov/HESH-WordPress-Plugin/issues/24)

## 1.7.2
* fixed bug: pre v5.4 php was causing an error - `func_that_returns_array()['index']` syntax is [not allowed](http://php.net/manual/en/language.types.array.php#example-105)
* fixed bug: CodeMirror not initializing properly when new user tries to edit post for the first time
* fixed bug: CodeMirror no longer trying to load on "All Posts" and "All Pages"
* fixed bug: Font and theme were reset to default when switching to the visual editor and back

## 1.7.1
* fixed bug: return key would create two new lines and ignore indent
* fixed bug: wp native "Add Media" button was not working
* added version string to .css and .js resources for cache-busting purposes

## 1.7.0
* Ctrl-S / Cmd-S saving will now select "Save Draft" if the post has not been published yet
* Switched to an [npm](https://www.npmjs.com/) and [grunt.js](http://gruntjs.com/) based build so new versions of CodeMirror can be applied easier
* Updated CodeMirror to its latest version
* Fixed FireFox bug: `<select>` dropdown would not display due to `::active` state `transform` property
* Fixed bug: toolbar covering text at small screen width
* Fixed bug: `switchEditors is undefined`
* Updated Css for wp 4.5
* Added all available CodeMirror themes
* Added syntax highlighting:
	- for WordPress shortcodes
	- for `<!--more-->` tags and their variants
	- _NEW_ CodeMirror modes: `shortcode.js` & `wordpresspost.js`
* Now calling `hesh.js` in an anonymous wrapper so it won't pollute the global namespace
* Now initializing `hesh.js` in an async compliant way
* Refactored php to enqueue javascript in the WordPress friendly way
* Tested with WordPress 4.5.2
* Tested in all modern desktop browsers on OSX and Windows 10

## 1.6.9
* Fixed issues with switching editor modes in WP 4.3

## 1.6.7
* Added paragraph tag button, it's visible only when the visual editor is disabled
* Added minimum editor window height for the full-height mode

## 1.6.6
* Added minimum editor window height for the full-height mode

## 1.6.5
* Fixes for full-height mode
* Fixed the issue with a hidden first line on smaller screens

## 1.6.4
* Fixed the issue with a hidden first line on smaller screens

##1.6.3
* Fixed editor window height and resize handler
* "headers already sent" issue

## 1.6.2
* Compatibility with WP 4.0
* Fixed fullscreen mode

## 1.6.0
* You can change font size in the editor
* Fixed issue with restoring cursor position
* Updated CodeMirror library
* Some minor improvements

## 1.5.0
* Updated CodeMirror library
* Some minor improvements

## 1.4.8
* Add Link button now works with page selector window
* Some minor improvements

## 1.4.7
* You can now select Light or Dark editor color theme

## 1.4.6
* Fixed issue when "Add Media" button stopped working
* Fixed editor resize bug in Visual mode.

## 1.4.5
* Bug fixing

## 1.4.4
* Add Media button now works correctly in Text mode
* Fixed jumping cursor issue when ‘:’, '{', '}' keys are pressed

## 1.4.3
* Fixed jumping cursor issue when ‘/’ key is pressed.

## 1.4.2
* Fixed a focus bug

## 1.4.1
* Toggle fullscreen mode with F11/Esc hotkeys
* Publish Post/Page hotkeys Ctrl + S / Cmd + S
* Fixed some bugs for IE 8
* Added development files to the zip bundle

## 1.4.0
* New fullscreen mode
* Remembers tab state
* Editor resize handler
* Code refactoring and minification for better loading performance

## 1.3.2
* Updated CodeMirror library
* Increased loading performance
* Match brackets

## 1.3.0
* CodeMirror library updated to version 3.02
* Added quick-tags toolbar buttons
* Preserve the scroll position after update or page reload

## 1.2.1
* vertical resize for the editing box (works on FireFox, Chrome, Safari).
* not working buttons/tags was hidden

## 1.2
Bug fix:
* plugin does not work in new post/page.

## 1.1
Bug fix (thanks to collinprice):
* when user has the visual editor disabled this plugin does not show up.

## 1.0
Initial release.