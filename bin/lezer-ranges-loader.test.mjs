import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const require = createRequire( import.meta.url );
const loader = require( './lezer-ranges-loader.cjs' );
const packageFolder = ( name ) =>
	fileURLToPath(
		new URL( `../node_modules/@lezer/${ name }/`, import.meta.url )
	);
const run = ( source, resourcePath ) => loader.call( { resourcePath }, source );

describe( 'lezer-ranges-loader', () => {
	it.each( [ 'common', 'lr', 'highlight' ] )(
		'changes the file of @lezer/%s that webpack builds',
		( name ) => {
			const folder = packageFolder( name );
			const { exports } = JSON.parse(
				readFileSync( `${ folder }package.json`, 'utf8' )
			);
			expect( exports.import ).toBe( './dist/index.js' );

			const file = `${ folder }dist/index.js`;
			const source = readFileSync( file, 'utf8' );
			const result = run( source, file );
			expect( result ).not.toBe( source );
			// already changed, or changed in a new version
			expect( () => run( result, file ) ).toThrow(
				/lezer-ranges-loader/
			);
		}
	);

	it( 'leaves other files', () => {
		for ( const file of [
			'/x/node_modules/@lezer/html/dist/index.js',
			'/x/node_modules/@lezer/common/dist/index.cjs',
			'/x/src/common/dist/index.js',
		] ) {
			expect( run( 'export {};', file ) ).toBe( 'export {};' );
		}
	} );
} );
