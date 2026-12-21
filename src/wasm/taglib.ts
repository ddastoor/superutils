// Lazy loader for TagLib 2.3.2 WebAssembly (`taglib-wasm`, MIT bindings + LGPL-2.1/MPL-1.1 TagLib C++).
// Fetched only when the user actually opens an audio file in the Music Tag Editor (#/musictag),
// and freed automatically via `lazyEngine` when the user leaves the tab.
import { TagLib } from 'taglib-wasm';
import wasmUrl from 'taglib-wasm/taglib-web.wasm?url';
import { lazyEngine } from '../lifecycle';

export const getTagLib = lazyEngine<TagLib>('TagLib', async () => {
  const res = await fetch(wasmUrl);
  if (!res.ok) throw new Error(`Could not load TagLib WebAssembly (${res.status})`);
  return TagLib.initialize({ wasmBinary: await res.arrayBuffer() });
});
