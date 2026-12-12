// Text-to-clipboard helper shared by the pet window and the settings menu.
//
// WebKit (macOS WKWebView, Linux WebKitGTK) only lets the page write to the
// clipboard while the click's user activation is still alive. Our copy buttons
// first `await invoke(...)` for the text, which drops that activation, so a
// later `navigator.clipboard.writeText()` rejects and nothing gets copied.
// We therefore start a ClipboardItem write synchronously with a promised
// payload, and fall back to writeText and then execCommand('copy') when an
// earlier path rejects instead of giving up.

export interface ClipboardEnv {
  clipboard?: Partial<Pick<Clipboard, 'write' | 'writeText'>>;
  ClipboardItem?: typeof ClipboardItem;
  document?: Pick<Document, 'createElement' | 'execCommand' | 'body'>;
}

function defaultEnv(): ClipboardEnv {
  return {
    clipboard: typeof navigator !== 'undefined' ? navigator.clipboard : undefined,
    ClipboardItem: typeof ClipboardItem !== 'undefined' ? ClipboardItem : undefined,
    document: typeof document !== 'undefined' ? document : undefined,
  };
}

function execCommandCopy(text: string, doc: ClipboardEnv['document']): void {
  if (!doc) throw new Error('Clipboard is unavailable');
  const ta = doc.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  doc.body.appendChild(ta);
  try {
    ta.select();
    if (!doc.execCommand('copy')) throw new Error('execCommand("copy") was rejected');
  } finally {
    doc.body.removeChild(ta);
  }
}

/**
 * Copies `source` to the clipboard. Call it synchronously from the click
 * handler (before any other `await`) so the user gesture is still valid.
 * Rejects when every clipboard path failed.
 */
export async function copyTextToClipboard(
  source: string | Promise<string>,
  env: ClipboardEnv = defaultEnv(),
): Promise<void> {
  const textPromise = Promise.resolve(source);
  const { clipboard, ClipboardItem: Item, document: doc } = env;

  // Issued before the first await so it runs inside the user gesture.
  let itemWrite: Promise<void> | null = null;
  if (clipboard?.write && Item) {
    try {
      const blob = textPromise.then((text) => new Blob([text], { type: 'text/plain' }));
      // Keep a source failure from surfacing as an unhandled rejection here;
      // it is reported once through `await textPromise` below.
      blob.catch(() => {});
      itemWrite = clipboard.write([new Item({ 'text/plain': blob })]);
      itemWrite.catch(() => {});
    } catch {
      itemWrite = null;
    }
  }

  const text = await textPromise;

  if (itemWrite) {
    try {
      await itemWrite;
      return;
    } catch {
      // Fall through to writeText / execCommand.
    }
  }

  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text);
      return;
    } catch {
      // Fall through to execCommand.
    }
  }

  execCommandCopy(text, doc);
}
