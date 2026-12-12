import type { GitTreeItem, UploadDiffStatus } from "@/lib/types";

const textEncoder = new TextEncoder();

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Pure TypeScript RFC 3174 SHA-1 fallback for non-HTTPS local environments
 * where `window.crypto.subtle` may be unavailable.
 */
function sha1Fallback(data: Uint8Array): string {
  const len = data.length;
  const bitLenHi = Math.floor(len / 0x20000000);
  const bitLenLo = (len << 3) >>> 0;

  const paddedLen = (((len + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[len] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Int32Array(80);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getInt32(offset + i * 4, false);
    }
    for (let i = 16; i < 80; i++) {
      const n = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = (n << 1) | (n >>> 31);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i++) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }

      const temp = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) | 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0 >>> 0, false);
  outView.setUint32(4, h1 >>> 0, false);
  outView.setUint32(8, h2 >>> 0, false);
  outView.setUint32(12, h3 >>> 0, false);
  outView.setUint32(16, h4 >>> 0, false);
  return bytesToHex(out);
}

async function computeGitBlobShaFromBytes(bytes: Uint8Array): Promise<string> {
  const header = textEncoder.encode(`blob ${bytes.byteLength}\0`);
  const combined = new Uint8Array(header.byteLength + bytes.byteLength);
  combined.set(header, 0);
  combined.set(bytes, header.byteLength);

  if (
    typeof globalThis !== "undefined" &&
    globalThis.crypto &&
    globalThis.crypto.subtle
  ) {
    try {
      const digest = await globalThis.crypto.subtle.digest("SHA-1", combined);
      return bytesToHex(new Uint8Array(digest));
    } catch {
      // fall through to pure-JS SHA-1
    }
  }
  return sha1Fallback(combined);
}

function stripCrBeforeLfIfText(bytes: Uint8Array): Uint8Array | null {
  const probeLen = Math.min(bytes.length, 4096);
  for (let i = 0; i < probeLen; i++) {
    if (bytes[i] === 0) return null; // binary file
  }
  let crlfCount = 0;
  for (let i = 0; i < bytes.length - 1; i++) {
    if (bytes[i] === 0x0d && bytes[i + 1] === 0x0a) {
      crlfCount += 1;
    }
  }
  if (crlfCount === 0) return null;

  const out = new Uint8Array(bytes.length - crlfCount);
  let j = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0x0d && i + 1 < bytes.length && bytes[i + 1] === 0x0a) {
      continue;
    }
    out[j++] = bytes[i];
  }
  return out;
}

/**
 * Computes exact GitHub-compatible Git blob SHA-1 hash (`SHA-1("blob <size>\0<bytes>")`)
 * and, for text files containing CRLF line endings, also computes the LF-normalized SHA-1
 * so Windows/Android line-ending differences don't trigger unnecessary re-uploads.
 */
export async function computeGitBlobHashes(
  blob: Blob
): Promise<{ gitSha: string; lfGitSha?: string }> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const gitSha = await computeGitBlobShaFromBytes(bytes);

  const lfBytes = stripCrBeforeLfIfText(bytes);
  if (lfBytes) {
    const lfGitSha = await computeGitBlobShaFromBytes(lfBytes);
    if (lfGitSha !== gitSha) {
      return { gitSha, lfGitSha };
    }
  }
  return { gitSha };
}

export function buildBlobShaMap(items: GitTreeItem[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of items) {
    if (item.type === "blob" && item.path && item.sha) {
      map.set(item.path, item.sha.toLowerCase());
    }
  }
  return map;
}

export function classifyFileDiff(params: {
  gitSha?: string;
  lfGitSha?: string;
  existingSha?: string;
}): { diffStatus: UploadDiffStatus; existingSha?: string } {
  const existing = params.existingSha?.toLowerCase();
  if (!existing) {
    return { diffStatus: "new" };
  }
  if (
    (params.gitSha && params.gitSha.toLowerCase() === existing) ||
    (params.lfGitSha && params.lfGitSha.toLowerCase() === existing)
  ) {
    return { diffStatus: "unchanged", existingSha: existing };
  }
  return { diffStatus: "modified", existingSha: existing };
}
