import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { HttpError } from '../../../../backend/src/errors.js';
export { requireAccess } from '../../../../backend/src/access.js';
export const digest = (value) =>
  bytesToHex(sha256(new TextEncoder().encode(value)));
export const randomUUID = () => crypto.randomUUID();
export const invite = () => {
  throw new HttpError(
    403,
    'Account management is unavailable in the sample workspace.',
  );
};
// No shared service is contacted. Operations and uploads are bounded by this tab.
export const limit = () => {};
export default { raw: () => (_req, _res, next) => next() };
export async function identityCopy(bytes, type) {
  if (
    !(bytes instanceof Uint8Array) ||
    !bytes.length ||
    bytes.length > 5 * 1024 * 1024
  )
    throw new HttpError(422, 'Choose a file under 5 MB.');
  if (
    type === 'application/pdf' &&
    new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-'
  )
    return { type, content: bytes };
  if (!['image/jpeg', 'image/png'].includes(type))
    throw new HttpError(422, 'Choose a PDF, PNG or JPEG file.');
  const bitmap = await createImageBitmap(new Blob([bytes], { type }));
  try {
    const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale)),
    );
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({
      type: 'image/jpeg',
      quality: 0.86,
    });
    return {
      type: 'image/jpeg',
      content: new Uint8Array(await blob.arrayBuffer()),
    };
  } finally {
    bitmap.close();
  }
}
