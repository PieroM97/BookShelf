import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ZXING_WASM_VERSION } from 'barcode-detector/ponyfill';

// barcode-detector bundles ZXing's JavaScript, while the .wasm the scanner loads comes from the
// zxing-wasm package (src/lib/utils/barcodeDecoder.ts). A different zxing-wasm next to it would
// pair code and binary from two versions, and barcode reading would break without an error.
describe('barcode decoder files', () => {
	it('loads the .wasm of the ZXing version barcode-detector was built with', () => {
		const installed = JSON.parse(readFileSync('node_modules/zxing-wasm/package.json', 'utf8')).version;
		expect(installed).toBe(ZXING_WASM_VERSION);
	});
});
