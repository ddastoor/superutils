// Wrapper & lazy loader for official `@pemistahl/grex` WebAssembly (`grex_bg.wasm`, Apache-2.0, Rust → WASM).
// Instantiates the vendored WASM binary directly via standard `WebAssembly.instantiate` with zero bundler hacks,
// works identically in browsers and Node unit tests, and releases via `lazyEngine` when the user leaves the tab.
import { lazyEngine } from '../lifecycle';

export interface GrexBuildOptions {
  digits?: boolean;
  nonDigits?: boolean;
  whitespace?: boolean;
  nonWhitespace?: boolean;
  words?: boolean;
  nonWords?: boolean;
  repetitions?: boolean;
  minRepetitions?: number;
  minSubstringLength?: number;
  caseInsensitive?: boolean;
  capturingGroups?: boolean;
  escapeNonAscii?: boolean;
  verbose?: boolean;
  startAnchor?: boolean;
  endAnchor?: boolean;
}

export interface GrexEngine {
  build(examples: string[], opts?: GrexBuildOptions): string;
}

/** Instantiate `@pemistahl/grex` WASM from raw binary bytes (environment-neutral: browser & Node). */
export async function initGrex(wasmBytes: BufferSource): Promise<GrexEngine> {
  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });

  const heap: any[] = new Array(128).fill(undefined);
  heap.push(undefined, null, true, false);
  let heapNext = heap.length;
  let wasm: any = null;
  let vectorLen = 0;

  const u8 = () => new Uint8Array(wasm.memory.buffer);
  const i32 = () => new Int32Array(wasm.memory.buffer);
  const u32 = () => new Uint32Array(wasm.memory.buffer);

  const addObj = (obj: any): number => {
    if (heapNext === heap.length) heap.push(heap.length + 1);
    const idx = heapNext;
    heapNext = heap[idx];
    heap[idx] = obj;
    return idx;
  };
  const dropObj = (idx: number) => {
    if (idx < 132) return;
    heap[idx] = heapNext;
    heapNext = idx;
  };
  const takeObj = (idx: number) => {
    const r = heap[idx];
    dropObj(idx);
    return r;
  };

  const passString = (arg: string, malloc: (n: number, a: number) => number, realloc?: (p: number, o: number, n: number, a: number) => number) => {
    if (!realloc) {
      const buf = enc.encode(arg);
      const ptr = malloc(buf.length, 1) >>> 0;
      u8().subarray(ptr, ptr + buf.length).set(buf);
      vectorLen = buf.length;
      return ptr;
    }
    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;
    const mem = u8();
    let offset = 0;
    for (; offset < len; offset++) {
      const code = arg.charCodeAt(offset);
      if (code > 0x7f) break;
      mem[ptr + offset] = code;
    }
    if (offset !== len) {
      const rest = offset !== 0 ? arg.slice(offset) : arg;
      ptr = realloc(ptr, len, (len = offset + rest.length * 3), 1) >>> 0;
      const view = u8().subarray(ptr + offset, ptr + len);
      const res = enc.encodeInto(rest, view);
      offset += res.written;
    }
    vectorLen = offset;
    return ptr;
  };

  const getString = (ptr: number, len: number) => dec.decode(u8().subarray(ptr >>> 0, (ptr >>> 0) + len));

  const imports = {
    './grex_bg.js': {
      __wbindgen_string_get(arg0: number, arg1: number) {
        const obj = heap[arg1];
        const ret = typeof obj === 'string' ? obj : undefined;
        const ptr1 = ret == null ? 0 : passString(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = vectorLen;
        const m = i32();
        m[arg0 / 4 + 1] = len1;
        m[arg0 / 4 + 0] = ptr1;
      },
      __wbindgen_string_new(arg0: number, arg1: number) {
        return addObj(getString(arg0, arg1));
      },
      __wbindgen_object_drop_ref(arg0: number) {
        takeObj(arg0);
      },
      __wbindgen_throw(arg0: number, arg1: number) {
        throw new Error(getString(arg0, arg1));
      },
    },
  };

  const instantiated = await WebAssembly.instantiate(wasmBytes, imports);
  wasm = instantiated.instance.exports;

  const checkStackCall = (fn: (retptr: number) => void): number => {
    const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
    try {
      fn(retptr);
      const m = i32();
      const r0 = m[retptr / 4 + 0];
      const r1 = m[retptr / 4 + 1];
      const r2 = m[retptr / 4 + 2];
      if (r2) throw new Error(String(takeObj(r1)));
      return r0 >>> 0;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  };

  return {
    build(examples: string[], opts: GrexBuildOptions = {}): string {
      if (!examples.length) throw new Error('Enter at least one positive example.');
      let ptr = checkStackCall((retptr) => {
        const arrPtr = wasm.__wbindgen_malloc(examples.length * 4, 4) >>> 0;
        const m = u32();
        for (let i = 0; i < examples.length; i++) m[arrPtr / 4 + i] = addObj(examples[i]);
        wasm.regexpbuilder_from(retptr, arrPtr, examples.length);
      });

      try {
        if (opts.digits) ptr = wasm.regexpbuilder_withConversionOfDigits(ptr) >>> 0;
        if (opts.nonDigits) ptr = wasm.regexpbuilder_withConversionOfNonDigits(ptr) >>> 0;
        if (opts.whitespace) ptr = wasm.regexpbuilder_withConversionOfWhitespace(ptr) >>> 0;
        if (opts.nonWhitespace) ptr = wasm.regexpbuilder_withConversionOfNonWhitespace(ptr) >>> 0;
        if (opts.words) ptr = wasm.regexpbuilder_withConversionOfWords(ptr) >>> 0;
        if (opts.nonWords) ptr = wasm.regexpbuilder_withConversionOfNonWords(ptr) >>> 0;
        if (opts.repetitions) {
          ptr = wasm.regexpbuilder_withConversionOfRepetitions(ptr) >>> 0;
          if (opts.minRepetitions && opts.minRepetitions >= 1) {
            ptr = checkStackCall((rp) => wasm.regexpbuilder_withMinimumRepetitions(rp, ptr, opts.minRepetitions));
          }
          if (opts.minSubstringLength && opts.minSubstringLength >= 1) {
            ptr = checkStackCall((rp) => wasm.regexpbuilder_withMinimumSubstringLength(rp, ptr, opts.minSubstringLength));
          }
        }
        if (opts.caseInsensitive) ptr = wasm.regexpbuilder_withCaseInsensitiveMatching(ptr) >>> 0;
        if (opts.capturingGroups) ptr = wasm.regexpbuilder_withCapturingGroups(ptr) >>> 0;
        if (opts.escapeNonAscii) ptr = wasm.regexpbuilder_withEscapingOfNonAsciiChars(ptr, false) >>> 0;
        if (opts.verbose) ptr = wasm.regexpbuilder_withVerboseMode(ptr) >>> 0;

        const wantStart = opts.startAnchor !== false;
        const wantEnd = opts.endAnchor !== false;
        if (!wantStart && !wantEnd) ptr = wasm.regexpbuilder_withoutAnchors(ptr) >>> 0;
        else if (!wantStart) ptr = wasm.regexpbuilder_withoutStartAnchor(ptr) >>> 0;
        else if (!wantEnd) ptr = wasm.regexpbuilder_withoutEndAnchor(ptr) >>> 0;

        const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
        let sPtr = 0;
        let sLen = 0;
        try {
          wasm.regexpbuilder_build(retptr, ptr);
          const m = i32();
          sPtr = m[retptr / 4 + 0];
          sLen = m[retptr / 4 + 1];
          return getString(sPtr, sLen);
        } finally {
          wasm.__wbindgen_add_to_stack_pointer(16);
          if (sPtr) wasm.__wbindgen_free(sPtr, sLen, 1);
        }
      } finally {
        if (ptr) wasm.__wbg_regexpbuilder_free(ptr);
      }
    },
  };
}

export const getGrex = lazyEngine<GrexEngine>('grex', async () => {
  const url = new URL('vendor/grex/grex_bg.wasm', document.baseURI);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load grex WebAssembly (${res.status})`);
  return initGrex(await res.arrayBuffer());
});
