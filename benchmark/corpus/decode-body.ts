// Decodes a fetched HTML body with the encoding a browser would pick for it: a byte-order mark first, then the
// Content-Type charset, then a <meta> in the first kilobyte, then UTF-8.

function bomCharset(bytes: Uint8Array): string | undefined {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  return undefined;
}

/** The charset label a response carries or declares, or undefined when it has none. */
export function declaredCharset(contentType: string | null, bytes: Uint8Array): string | undefined {
  // A byte-order mark overrides both the header and the markup.
  const fromBom = bomCharset(bytes);
  if (fromBom) return fromBom;
  const fromHeader = contentType?.match(/charset\s*=\s*"?([^";\s]+)/i)?.[1];
  if (fromHeader) return fromHeader;
  // latin1 maps every byte to one character, so the markup around the label survives any encoding. A <meta>
  // inside an HTML comment declares nothing, so comments are dropped before the search.
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).replace(/<!--[\s\S]*?(?:-->|$)/g, '');
  return head.match(/<meta[^>]+charset\s*=\s*["']?([^"'\s/>;]+)/i)?.[1];
}

export function decodeBody(bytes: Uint8Array, contentType: string | null): string {
  const label = declaredCharset(contentType, bytes);
  if (label) {
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      // Not an encoding label this runtime knows; fall back to UTF-8.
    }
  }
  return new TextDecoder().decode(bytes);
}
