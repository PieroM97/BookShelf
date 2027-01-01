import { describe, it, expect } from 'vitest';
import { cameraErrorKey, CAMERA_CONSTRAINTS } from '#lib/utils/camera.ts';

const fail = (name: string) => new DOMException('camera', name);

describe('cameraErrorKey', () => {
	it('says access was denied when the user or the browser refused it', () => {
		expect(cameraErrorKey(fail('NotAllowedError'))).toBe('barcodeScan.denied');
		expect(cameraErrorKey(fail('SecurityError'))).toBe('barcodeScan.denied');
	});

	it('says there is no camera when none matches', () => {
		expect(cameraErrorKey(fail('NotFoundError'))).toBe('barcodeScan.noCamera');
		expect(cameraErrorKey(fail('OverconstrainedError'))).toBe('barcodeScan.noCamera');
	});

	it('says the camera could not start when it is busy or anything else fails', () => {
		expect(cameraErrorKey(fail('NotReadableError'))).toBe('barcodeScan.cameraFailed');
		expect(cameraErrorKey(fail('AbortError'))).toBe('barcodeScan.cameraFailed');
		expect(cameraErrorKey(new Error('boom'))).toBe('barcodeScan.cameraFailed');
		expect(cameraErrorKey('weird')).toBe('barcodeScan.cameraFailed');
	});
});

describe('CAMERA_CONSTRAINTS', () => {
	it('asks for the rear camera at 1280×720, as a preference, without sound', () => {
		expect(CAMERA_CONSTRAINTS).toEqual({
			video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
			audio: false
		});
	});
});
