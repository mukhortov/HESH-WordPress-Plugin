import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import schema from '../../includes/settings-schema.json';

it( 'has every theme of the settings, but WordPress’s own look', () => {
	const styles = readFileSync(
		join( process.cwd(), 'src/file-editor/index.scss' ),
		'utf8'
	);
	const names = [ ...styles.matchAll( /@include theme\(\s*"([^"]+)"/g ) ].map(
		( match ) => match[ 1 ]
	);
	expect( names.sort() ).toEqual(
		schema.properties.theme.enum
			.filter( ( name ) => name !== 'default' )
			.sort()
	);
} );
