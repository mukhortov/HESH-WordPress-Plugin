/**
 * Webpack loader for the `@lezer` parser packages, see webpack.config.js.
 *
 * The HTML of a post is parsed as one document with a gap at every shortcode,
 * so a post with thousands of shortcodes is a list of thousands of ranges. The
 * packages search that list, and the elements of the post, from the start each
 * time, for every node they parse and every piece of text they colour. That
 * made typing near the end of such a post slow. This makes them go straight to
 * the place they need, and fails the build if a new version has other code
 * there. Remove a change once the package has it.
 */

// Index of the first range that ends after `pos`. Ranges are in order.
const firstRangeAfter = `
function firstRangeAfter(ranges, pos) {
    let low = 0, high = ranges.length;
    while (low < high) {
        let middle = (low + high) >> 1;
        if (ranges[middle].to > pos)
            high = middle;
        else
            low = middle + 1;
    }
    return low;
}
`;

// [ code in the package, code to use instead ] for each package
const changes = {
	common: [
		// whether a node lies in the ranges, asked for every node
		[
			`function checkCover(covered, from, to) {
    for (let range of covered) {
`,
			`${ firstRangeAfter }function checkCover(covered, from, to) {
    for (let i = firstRangeAfter(covered, from); i < covered.length; i++) {
        let range = covered[i];
`,
		],
		// A cursor that moves from a large element to a small one keeps the large one
		// as its parent. Some names in a script then had the wrong colour, or, now
		// that colouring starts further down, one that changed while scrolling.
		[
			`        this.buffer = node.context;
        return this.yieldBuf(node.index, node.type);
`,
			`        this.buffer = node.context;
        this._tree = node.context.parent;
        return this.yieldBuf(node.index, node.type);
`,
		],
		// cuts the gaps out of a script, style or attribute, for each of them
		[
			`    for (let i = 1, j = 0; i < outer.length; i++) {
        let gapFrom = outer[i - 1].to, gapTo = outer[i].from;
`,
			`    if (!ranges.length)
        return ranges;
    let lastTo = ranges[ranges.length - 1].to;
    for (let i = Math.max(1, firstRangeAfter(outer, ranges[0].from)), j = 0; i < outer.length; i++) {
        let gapFrom = outer[i - 1].to, gapTo = outer[i].from;
        if (gapFrom >= lastTo)
            break;
`,
		],
	],
	lr: [
		// the next place with text, asked for every token
		[
			`        for (let range of this.ranges)
            if (range.to > pos)
                return Math.max(pos, range.from);
        return this.end;
`,
			`        let index = firstRangeAfter(this.ranges, pos);
        return index < this.ranges.length ? Math.max(pos, this.ranges[index].from) : this.end;
`,
		],
		// moves to another place, after every element
		[
			`            while (pos < this.range.from)
                this.range = this.ranges[--this.rangeIndex];
            while (pos >= this.range.to)
                this.range = this.ranges[++this.rangeIndex];
`,
			`            if (pos < this.range.from || pos >= this.range.to)
                this.range = this.ranges[this.rangeIndex = firstRangeAfter(this.ranges, pos)];
`,
		],
		[
			'class InputStream {\n',
			`${ firstRangeAfter }class InputStream {\n`,
		],
	],
	highlight: [
		// the first element to colour, for every piece of text on the screen
		[
			'let hasChild = cursor.firstChild();',
			'let hasChild = cursor.childAfter(from);',
		],
		[
			'else if (cursor.firstChild()) {',
			'else if (cursor.childAfter(from)) {',
		],
	],
};

/**
 * @param {string} source The module's code.
 * @return {string} The code with the faster searches.
 */
module.exports = function ( source ) {
	const [ , name ] =
		/[\\/]@lezer[\\/](\w+)[\\/]dist[\\/]index\.js$/.exec(
			this.resourcePath
		) ?? [];
	return ( changes[ name ] ?? [] ).reduce( ( code, [ before, after ] ) => {
		const parts = code.split( before );
		if ( parts.length !== 2 ) {
			throw new Error(
				`${ this.resourcePath } no longer has the code bin/lezer-ranges-loader.cjs expects, check whether it still needs to change:\n${ before }`
			);
		}
		return parts.join( after );
	}, source );
};
