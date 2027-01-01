/** Camera settings and error messages for the ISBN barcode scanner */

/**
 * The rear camera, asked for at 1280×720: browsers otherwise often give 640×480, little for an
 * EAN-13 held at arm's length. "ideal" makes these preferences, so any camera still works.
 */
export const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
	video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
	audio: false
};

export type CameraErrorKey = 'barcodeScan.denied' | 'barcodeScan.noCamera' | 'barcodeScan.cameraFailed';

/** The message for a getUserMedia failure */
export function cameraErrorKey(error: unknown): CameraErrorKey {
	const name = error instanceof Error || error instanceof DOMException ? error.name : '';
	if (name === 'NotAllowedError' || name === 'SecurityError') return 'barcodeScan.denied';
	if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'barcodeScan.noCamera';
	// NotReadableError (in use by another app), AbortError and anything else
	return 'barcodeScan.cameraFailed';
}
