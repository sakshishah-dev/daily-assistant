// Runs the Apple Health import off the main thread so the screen stays smooth while a very large file is read.
// The file is read here, on the phone. Only the small result (daily totals) goes back to the page.
import { importFile } from '../lib/healthImport';

let stop = false;
self.onmessage = async (e: MessageEvent<{ type: 'start'; file: File } | { type: 'cancel' }>) => {
  if (e.data.type === 'cancel') { stop = true; return; }
  stop = false;
  try {
    const result = await importFile(e.data.file, fraction => self.postMessage({ type: 'progress', fraction }), () => stop);
    self.postMessage({ type: 'done', result });
  } catch (err) {
    self.postMessage({ type: 'error', code: (err as Error).message || 'FAILED' });          // a short code only, never file content
  }
};
