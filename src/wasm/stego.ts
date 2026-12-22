// Wrapper & lazy loader for stego.wasm (wasm/stego/stego.c — 7.6 KB Feistel LSB steganography engine).
// `bindStego(inst)` is environment-neutral so Node unit tests and browser share the exact same ABI.
import { instantiateWasi, memIO, type WasiInstance } from './wasi';
import wasmUrl from './bin/stego.wasm?url';
import { lazyEngine } from '../lifecycle';

export function bindStego(inst: WasiInstance | any) {
  const e = inst.exports ?? inst;
  const x: WasiInstance = { exports: e, memory: inst.memory ?? e.memory };
  const io = memIO(x, 'st_alloc', 'st_free');

  return {
    crc32(data: Uint8Array): number {
      const p = io.put(data);
      try {
        return (e.st_crc32(p, data.length) as number) >>> 0;
      } finally {
        io.free(p);
      }
    },

    embedRgba(
      rgba: Uint8ClampedArray | Uint8Array,
      numPixels: number,
      hdr32: Uint8Array,
      body: Uint8Array,
      bpc: 1 | 2,
    ): { rgba: Uint8ClampedArray; psnrDb: number } {
      if (hdr32.length !== 32) throw new Error('Stego header must be 32 bytes.');
      const pImg = io.put(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength));
      const pHdr = io.put(hdr32);
      const pBody = io.put(body);
      const pPsnr = io.alloc(4);
      try {
        const rc = e.st_embed_rgba(pImg, numPixels, pHdr, pBody, body.length, bpc, pPsnr);
        if (rc === -2) throw new Error('Payload exceeds this image’s hidden capacity. Try 2-bit depth or a larger photo.');
        if (rc !== 0) throw new Error(`Image steganography failed (code ${rc}).`);
        const psnrDb = new DataView(x.memory.buffer, pPsnr, 4).getFloat32(0, true);
        const out = new Uint8ClampedArray(x.memory.buffer.slice(pImg, pImg + numPixels * 4));
        return { rgba: out, psnrDb };
      } finally {
        io.free(pImg);
        io.free(pHdr);
        io.free(pBody);
        io.free(pPsnr);
      }
    },

    extractHdrRgba(rgba: Uint8ClampedArray | Uint8Array, numPixels: number): Uint8Array {
      const pImg = io.put(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength));
      const pHdr = io.alloc(32);
      try {
        const rc = e.st_extract_hdr_rgba(pImg, numPixels, pHdr);
        if (rc !== 0) throw new Error('Image is too small to contain a hidden message.');
        return io.get(pHdr, 32);
      } finally {
        io.free(pImg);
        io.free(pHdr);
      }
    },

    extractBodyRgba(
      rgba: Uint8ClampedArray | Uint8Array,
      numPixels: number,
      hdr32: Uint8Array,
      bodyLen: number,
      bpc: 1 | 2,
    ): Uint8Array {
      const pImg = io.put(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength));
      const pHdr = io.put(hdr32);
      const pBody = io.alloc(Math.max(1, bodyLen));
      try {
        const rc = e.st_extract_body_rgba(pImg, numPixels, pHdr, pBody, bodyLen, bpc);
        if (rc !== 0) throw new Error('Hidden message body is corrupted or truncated.');
        return io.get(pBody, bodyLen);
      } finally {
        io.free(pImg);
        io.free(pHdr);
        io.free(pBody);
      }
    },

    lsbVisual(rgba: Uint8ClampedArray | Uint8Array, numPixels: number, bitPlane = 0): Uint8ClampedArray {
      const byteLen = numPixels * 4;
      const pIn = io.put(new Uint8Array(rgba.buffer, rgba.byteOffset, byteLen));
      const pOut = io.alloc(byteLen);
      try {
        const rc = e.st_lsb_visual(pIn, numPixels, pOut, bitPlane);
        if (rc !== 0) throw new Error('LSB visual preview failed.');
        return new Uint8ClampedArray(x.memory.buffer.slice(pOut, pOut + byteLen));
      } finally {
        io.free(pIn);
        io.free(pOut);
      }
    },

    embedPcm16(
      samples: Int16Array,
      hdr32: Uint8Array,
      body: Uint8Array,
      bpc: 1 | 2,
    ): { samples: Int16Array; snrDb: number } {
      if (hdr32.length !== 32) throw new Error('Stego header must be 32 bytes.');
      const byteLen = samples.length * 2;
      const pAud = io.alloc(byteLen);
      new Uint8Array(x.memory.buffer, pAud, byteLen).set(new Uint8Array(samples.buffer, samples.byteOffset, byteLen));
      const pHdr = io.put(hdr32);
      const pBody = io.put(body);
      const pSnr = io.alloc(4);
      try {
        const rc = e.st_embed_pcm16(pAud, samples.length, pHdr, pBody, body.length, bpc, pSnr);
        if (rc === -2) throw new Error('Payload exceeds this audio clip’s hidden capacity. Try 2-bit depth or a longer clip.');
        if (rc !== 0) throw new Error(`Audio steganography failed (code ${rc}).`);
        const snrDb = new DataView(x.memory.buffer, pSnr, 4).getFloat32(0, true);
        const out = new Int16Array(x.memory.buffer.slice(pAud, pAud + byteLen));
        return { samples: out, snrDb };
      } finally {
        io.free(pAud);
        io.free(pHdr);
        io.free(pBody);
        io.free(pSnr);
      }
    },

    extractHdrPcm16(samples: Int16Array): Uint8Array {
      const byteLen = samples.length * 2;
      const pAud = io.alloc(byteLen);
      new Uint8Array(x.memory.buffer, pAud, byteLen).set(new Uint8Array(samples.buffer, samples.byteOffset, byteLen));
      const pHdr = io.alloc(32);
      try {
        const rc = e.st_extract_hdr_pcm16(pAud, samples.length, pHdr);
        if (rc !== 0) throw new Error('Audio clip is too short to contain a hidden message.');
        return io.get(pHdr, 32);
      } finally {
        io.free(pAud);
        io.free(pHdr);
      }
    },

    extractBodyPcm16(samples: Int16Array, hdr32: Uint8Array, bodyLen: number, bpc: 1 | 2): Uint8Array {
      const byteLen = samples.length * 2;
      const pAud = io.alloc(byteLen);
      new Uint8Array(x.memory.buffer, pAud, byteLen).set(new Uint8Array(samples.buffer, samples.byteOffset, byteLen));
      const pHdr = io.put(hdr32);
      const pBody = io.alloc(Math.max(1, bodyLen));
      try {
        const rc = e.st_extract_body_pcm16(pAud, samples.length, pHdr, pBody, bodyLen, bpc);
        if (rc !== 0) throw new Error('Hidden audio payload is corrupted or truncated.');
        return io.get(pBody, bodyLen);
      } finally {
        io.free(pAud);
        io.free(pHdr);
        io.free(pBody);
      }
    },
  };
}

export type StegoEngine = ReturnType<typeof bindStego>;

export const getStego = lazyEngine<StegoEngine>('stego', async () =>
  bindStego(await instantiateWasi(wasmUrl)),
);
