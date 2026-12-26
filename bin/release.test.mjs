// Runs scripts/release.sh for real, against repositories in a temporary folder.
import { execFileSync, spawnSync } from 'node:child_process';
import {
	chmodSync,
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.setConfig( { testTimeout: 60_000, hookTimeout: 60_000 } );

const slug = 'html-editor-syntax-highlighter';
const which = ( command ) =>
	spawnSync( 'sh', [ '-c', `command -v ${ command }` ], {
		encoding: 'utf8',
	} ).stdout.trim();
const svn = which( 'svn' );
// WordPress.org can't be tested without Subversion, CI installs it
if ( process.env.CI && ! svn ) {
	throw new Error( 'Subversion is not installed' );
}

let folder, repo, env;

const run = ( command, args, cwd = repo ) =>
	execFileSync( command, args, { cwd, env, encoding: 'utf8' } );
const git = ( ...args ) => run( 'git', args );
const release = ( ...args ) => {
	const { status, stdout, stderr } = spawnSync(
		'scripts/release.sh',
		[ ...args, '--yes', '--skip-install' ],
		{ cwd: repo, env, encoding: 'utf8' }
	);
	return { status, output: stdout + stderr };
};
const write = ( path, text ) => {
	mkdirSync( dirname( path ), { recursive: true } );
	writeFileSync( path, text );
};
const writeCommand = ( name, script ) => {
	write( join( folder, 'commands', name ), `#!/bin/sh\n${ script }\n` );
	chmodSync( join( folder, 'commands', name ), 0o755 );
};
// Gives every file the same time, like a build and a checkout within a second.
const sameTime = ( path ) =>
	`find "${ path }" -type f ! -path '*/.git/*' ! -path '*/.svn/*' -exec touch -t 202601010000 {} +`;

// The plugin at a version. All its files keep their size from one to the next.
function pluginFiles( version ) {
	return {
		[ `${ slug }.php` ]: `<?php\n/**\n * Version: ${ version }\n */\ndefine( 'HESH_VERSION', '${ version }' );\n`,
		'readme.txt': `Stable tag: ${ version }\n\n== Changelog ==\n\n= ${ version } =\n* Fixes.\n`,
		'build/block-editor.asset.php': `<?php return '${ version }';\n`,
		'assets/icon.svg': `<svg><!-- ${ version } --></svg>\n`,
	};
}

function commitVersion( version ) {
	const files = pluginFiles( version );
	for ( const [ path, text ] of Object.entries( files ) ) {
		write( join( repo, path ), text );
	}
	write(
		join( repo, 'package.json' ),
		JSON.stringify( {
			version,
			scripts: {
				package: `mkdir -p "$HESH_DIST" && cp -R ${ slug }.php readme.txt build assets "$HESH_DIST" && ${ sameTime(
					'$HESH_DIST'
				) }`,
			},
		} )
	);
	git( 'add', '-A' );
	git( 'commit', '-qm', `Release ${ version }` );
	git( 'push', '-q', 'origin', 'master' );
	return files;
}

beforeEach( () => {
	folder = mkdtempSync( join( tmpdir(), 'hesh-release-test-' ) );
	repo = join( folder, 'repo' );
	env = {
		PATH: join( folder, 'commands' ) + delimiter + process.env.PATH,
		HOME: folder,
		TMPDIR: folder,
		GIT_CONFIG_NOSYSTEM: '1',
		GIT_AUTHOR_NAME: 'Test',
		GIT_AUTHOR_EMAIL: 'test@example.com',
		GIT_COMMITTER_NAME: 'Test',
		GIT_COMMITTER_EMAIL: 'test@example.com',
		GH_REPO: 'test/test',
		SVN_URL: pathToFileURL( join( folder, 'svn' ) ).href,
		SVN_USERNAME: 'test',
		SVN_PASSWORD: 'test',
	};
	// no release exists yet, and creating one works
	writeCommand( 'gh', '[ "$1 $2" != "release view" ]' );
	mkdirSync( join( repo, 'scripts' ), { recursive: true } );
	run( 'git', [ 'init', '-q', '--bare', join( folder, 'origin' ) ] );
	git( 'init', '-q' );
	git( 'checkout', '-q', '-b', 'master' );
	git( 'remote', 'add', 'origin', join( folder, 'origin' ) );
	copyFileSync(
		resolve( import.meta.dirname, '../scripts/release.sh' ),
		join( repo, 'scripts/release.sh' )
	);
	commitVersion( '1.0.0' );
	git( 'push', '-q', 'origin', 'master:release' );
	write(
		join( repo, '.git/hooks/post-checkout' ),
		`#!/bin/sh\n${ sameTime( '.' ) }\n`
	);
	chmodSync( join( repo, '.git/hooks/post-checkout' ), 0o755 );
} );

afterEach( () => rmSync( folder, { recursive: true, force: true } ) );

// an rsync that goes by size and time, whatever it is told
const breakRsync = () =>
	writeCommand(
		'rsync',
		`for arg; do shift; case "$arg" in --checksum|--no-times) ;; *) set -- "$@" "$arg" ;; esac; done\nexec "${ which(
			'rsync'
		) }" "$@"`
	);

describe( 'release to GitHub', () => {
	it( 'publishes files that kept their size and time', () => {
		const files = commitVersion( '1.0.1' );
		const { status, output } = release( 'github' );
		expect( { status, output } ).toMatchObject( { status: 0 } );
		expect( output ).toContain(
			'all 4 files are the ones that were built\n'
		);
		git( 'fetch', '-q', '--tags', 'origin' );
		for ( const [ path, text ] of Object.entries( files ) ) {
			expect( git( 'show', `v1.0.1:${ path }` ) ).toBe( text );
		}
	} );

	it( 'publishes nothing when a file is not the one that was built', () => {
		commitVersion( '1.0.1' );
		breakRsync();
		const { status, output } = release( 'github' );
		expect( { status, output } ).toMatchObject( { status: 1 } );
		expect( output ).toContain( 'build/block-editor.asset.php' );
		expect( output ).toContain( 'Nothing was published' );
		expect( git( 'ls-remote', '--tags', 'origin' ) ).toBe( '' );
	} );
} );

describe.skipIf( ! svn )( 'release to WordPress.org', () => {
	const cat = ( path ) =>
		run( 'svn', [ 'cat', `${ env.SVN_URL }/${ path }` ] );

	beforeEach( () => {
		run( 'svnadmin', [ 'create', join( folder, 'svn' ) ], folder );
		const start = join( folder, 'start' );
		for ( const [ path, text ] of Object.entries(
			pluginFiles( '1.0.0' )
		) ) {
			write(
				join( start, path.replace( /^(?!assets)/, 'trunk/' ) ),
				text
			);
		}
		write( join( start, 'trunk/build/gone.js' ), 'gone' );
		mkdirSync( join( start, 'tags' ) );
		run( 'svn', [ 'import', '-q', '-m', 'Start', start, env.SVN_URL ] );
		writeCommand(
			'svn',
			`"${ svn }" "$@" || exit\nif [ "$1" = update ]; then for last; do :; done; ${ sameTime(
				'$last'
			) }; fi`
		);
	} );

	it( 'publishes files that kept their size and time', () => {
		const files = commitVersion( '1.0.1' );
		const { status, output } = release( 'wordpress', '--assets' );
		expect( { status, output } ).toMatchObject( { status: 0 } );
		for ( const [ path, text ] of Object.entries( files ) ) {
			const places = path.startsWith( 'assets/' )
				? [ path ]
				: [ `trunk/${ path }`, `tags/1.0.1/${ path }` ];
			expect( places.map( cat ) ).toEqual( places.map( () => text ) );
		}
		expect( output ).toContain(
			'all 3 files are the ones that were built (the images in assets/ are not compared)'
		);
		expect(
			run( 'svn', [ 'ls', '-R', `${ env.SVN_URL }/tags/1.0.1` ] )
		).not.toMatch( /gone|assets/ );
	} );

	it( 'publishes nothing when a file is not the one that was built', () => {
		commitVersion( '1.0.1' );
		breakRsync();
		const { status, output } = release( 'wordpress' );
		expect( { status, output } ).toMatchObject( { status: 1 } );
		expect( output ).toContain( 'build/block-editor.asset.php' );
		expect( output ).toContain( 'Nothing was published' );
		expect( run( 'svn', [ 'ls', `${ env.SVN_URL }/tags` ] ) ).toBe( '' );
	} );
} );
