export type SniffedImage = {
  mime: "image/jpeg" | "image/png" | "image/webp";
  ext: "jpg" | "png" | "webp";
};

function startsWith(buf: Uint8Array, sig: number[], offset = 0): boolean {
  if (buf.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (buf[offset + i] !== sig[i]) return false;
  return true;
}

// Trust the bytes, never the client-supplied File.type / Content-Type.
// Only the three formats the photoday pipeline can display are accepted.
export function sniffImage(buf: Uint8Array): SniffedImage | null {
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return { mime: "image/jpeg", ext: "jpg" };
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mime: "image/png", ext: "png" };
  }
  if (
    startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && // RIFF
    startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8) && // WEBP
    (startsWith(buf, [0x56, 0x50, 0x38, 0x20], 12) || // VP8
      startsWith(buf, [0x56, 0x50, 0x38, 0x4c], 12) || // VP8L
      startsWith(buf, [0x56, 0x50, 0x38, 0x58], 12)) // VP8X
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}
