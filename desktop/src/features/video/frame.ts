/** En-tête binaire des trames vidéo : 24 octets, big-endian (miroir de pack_video_header, Python) :
 *  magic « NXV1 », frame_id u32, capture_ns u64, largeur u32, hauteur u32, puis le JPEG brut. */
export const VIDEO_HEADER_SIZE = 24;
const MAGIC = 0x4e585631;

export interface VideoFrame { frameId: number; captureNs: bigint; width: number; height: number; jpegOffset: number }

export function parseVideoHeader(buf: ArrayBuffer): VideoFrame | null {
  if (buf.byteLength <= VIDEO_HEADER_SIZE) return null;
  const v = new DataView(buf);
  if (v.getUint32(0) !== MAGIC) return null;
  return { frameId: v.getUint32(4), captureNs: v.getBigUint64(8), width: v.getUint32(16), height: v.getUint32(20), jpegOffset: VIDEO_HEADER_SIZE };
}

export function parseVideoFrame(buf: ArrayBuffer): (VideoFrame & { jpeg: Blob }) | null {
  const h = parseVideoHeader(buf);
  return h && { ...h, jpeg: new Blob([buf.slice(h.jpegOffset)], { type: "image/jpeg" }) };
}
