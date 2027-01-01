/**
 * Reads the ISBN barcode of a book from a camera frame or a photo, in the browser.
 * Uses the browser's own BarcodeDetector when it reads EAN-13 (Chrome on Android, macOS,
 * ChromeOS), else the barcode-detector ponyfill (ZXing in WebAssembly). The .wasm is bundled
 * and served by BookShelf itself: no CDN, and nothing leaves the device.
 */
import type { BarcodeDetector as BarcodeDetectorType } from 'barcode-detector/ponyfill';
import { isbn13FromBarcode } from './isbn.ts';

export interface IsbnReader {
	/** The first valid ISBN-13 seen in the frame or photo, or null */
	read(source: HTMLVideoElement | Blob): Promise<string | null>;
}

type DetectorClass = typeof BarcodeDetectorType;

async function nativeDetector(): Promise<DetectorClass | null> {
	const native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
	if (!native) return null;
	try {
		const formats = await native.getSupportedFormats();
		return formats.includes('ean_13') ? native : null;
	} catch {
		return null;
	}
}

async function wasmDetector(): Promise<DetectorClass> {
	const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
		import('barcode-detector/ponyfill'),
		import('zxing-wasm/reader/zxing_reader.wasm?url')
	]);
	// Instantiate now so a failed download shows when the scanner opens, not on the first read
	await prepareZXingModule({
		overrides: {
			locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path)
		},
		fireImmediately: true
	});
	return BarcodeDetector;
}

/** Longest side a photo is decoded at: enough for a barcode, and phones' 12-48 MP photos stay quick */
const MAX_PHOTO_SIDE = 2000;

/** The size that fits within max on its longest side, same shape; never enlarges */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
	const scale = Math.min(1, max / Math.max(width, height));
	return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** A photo as a bitmap, scaled down on a canvas when it is larger than MAX_PHOTO_SIDE */
async function photoSource(blob: Blob): Promise<ImageBitmap | HTMLCanvasElement> {
	const bitmap = await createImageBitmap(blob);
	const size = fitWithin(bitmap.width, bitmap.height, MAX_PHOTO_SIDE);
	if (size.width === bitmap.width && size.height === bitmap.height) return bitmap;

	const canvas = document.createElement('canvas');
	canvas.width = size.width;
	canvas.height = size.height;
	const context = canvas.getContext('2d');
	if (!context) return bitmap;
	context.drawImage(bitmap, 0, 0, size.width, size.height);
	bitmap.close();
	return canvas;
}

let reader: Promise<IsbnReader> | null = null;

/** The reader, created once per page load; rejects when no decoder can start */
export function createIsbnReader(): Promise<IsbnReader> {
	reader ??= (async (): Promise<IsbnReader> => {
		const Detector = (await nativeDetector()) ?? (await wasmDetector());
		const detector = new Detector({ formats: ['ean_13'] });
		return {
			async read(source) {
				const image = source instanceof Blob ? await photoSource(source) : source;
				const found = await detector.detect(image).finally(() => {
					if (image instanceof ImageBitmap) image.close();
				});
				for (const barcode of found) {
					const isbn = isbn13FromBarcode(barcode.rawValue);
					if (isbn) return isbn;
				}
				return null;
			}
		};
	})().catch((e) => {
		reader = null;
		throw e;
	});
	return reader;
}
