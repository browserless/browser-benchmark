// Decodes a fetched HTML body with the encoding it declares, the way a browser picks one: the Content-Type
// charset first, then a <meta> in the first kilobyte, then UTF-8.

/** The charset label a response declares, or undefined when it declares none. */
export function declaredCharset(contentType: string | null, bytes: Uint8Array): string | undefined {
  const fromHeader = contentType?.match(/charset\s*=\s*"?([^";\s]+)/i)?.[1];
  if (fromHeader) return fromHeader;
  // latin1 maps every byte to one character, so the markup around the label survives any encoding.
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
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
