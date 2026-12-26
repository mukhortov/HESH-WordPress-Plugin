import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const loaderFile = fileURLToPath(
	new URL( './bin/lezer-ranges-loader.cjs', import.meta.url )
);
const lezerRangesLoader = createRequire( import.meta.url )( loaderFile );

export default defineConfig( {
	plugins: [
		{
			// the tests run on the parser code the build ships, see webpack.config.js
			name: 'lezer-ranges',
			enforce: 'pre',
			transform: ( code: string, id: string ) => ( {
				code: lezerRangesLoader.call( { resourcePath: id }, code ),
				map: null,
			} ),
			// changed code is cached between runs, until the loader changes
			configureVitest( { defineCacheKeyGenerator } ) {
				const loader = readFileSync( loaderFile, 'utf8' );
				defineCacheKeyGenerator( ( { id } ) =>
					id.includes( '/@lezer/' ) ? loader : undefined
				);
			},
		},
	],
	test: {
		include: [ 'src/**/*.test.ts', 'bin/**/*.test.mjs' ],
		environment: 'node',
		// only code that goes through Vite is changed, with all that imports it
		server: {
			deps: { inline: [ /[\\/](@lezer|@codemirror|@replit|@uiw)[\\/]/ ] },
		},
	},
} );
