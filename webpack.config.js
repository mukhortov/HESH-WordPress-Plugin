const defaultConfig = require( '@wordpress/scripts/config/webpack.config' );

module.exports = {
	...defaultConfig,
	entry: {
		'block-editor': './src/block-editor/index.ts',
		'classic-editor': './src/classic-editor/index.ts',
		'file-editor': './src/file-editor/index.scss',
	},
	module: {
		...defaultConfig.module,
		rules: [
			...defaultConfig.module.rules,
			{
				// keeps the Emacs key bindings through minification
				test: /[\\/]@replit[\\/]codemirror-emacs[\\/].*\.js$/,
				use: require.resolve( './bin/emacs-bindings-loader.cjs' ),
			},
			{
				// keeps posts with thousands of shortcodes fast
				test: /[\\/]@lezer[\\/](common|lr|highlight)[\\/]dist[\\/]index\.js$/,
				use: require.resolve( './bin/lezer-ranges-loader.cjs' ),
			},
		],
	},
	optimization: {
		...defaultConfig.optimization,
		splitChunks: {
			...defaultConfig.optimization.splitChunks,
			cacheGroups: {
				...defaultConfig.optimization.splitChunks.cacheGroups,
				// one file for each keymap, together with its package
				defaultVendors: false,
			},
		},
	},
	// CodeMirror with the HTML, CSS and JavaScript parsers is about 570 KiB,
	// themes and keymaps are loaded separately when they are used
	performance: {
		maxAssetSize: 700 * 1024,
		maxEntrypointSize: 700 * 1024,
	},
};
