import assert from 'node:assert/strict';
import { test } from 'node:test';
import { declaredCharset, decodeBody } from '../../corpus/decode-body.js';

// '公式通販サイト' in Shift_JIS. Read as UTF-8 these bytes become '\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\u0294\u0303T\uFFFDC\uFFFDg'.
const TITLE = '公式通販サイト';
const TITLE_SHIFT_JIS = [0x8c, 0xf6, 0x8e, 0xae, 0x92, 0xca, 0x94, 0xcc, 0x83, 0x54, 0x83, 0x43, 0x83, 0x67];
const page = (head: string) =>
  Buffer.concat([
    Buffer.from(`<html><head>${head}<title>`, 'latin1'),
    Buffer.from(TITLE_SHIFT_JIS),
    Buffer.from('</title></head></html>', 'latin1'),
  ]);

test('a body is decoded with the charset its Content-Type declares', () => {
  const body = decodeBody(page(''), 'text/html; charset=Shift_JIS');
  assert.ok(body.includes(`<title>${TITLE}</title>`));
  assert.equal(body.includes('\uFFFD'), false);
  assert.equal(declaredCharset('text/html; charset="windows-1252"', new Uint8Array()), 'windows-1252');
});

test('a meta charset is used when the header declares none, and the header wins when both are set', () => {
  assert.ok(decodeBody(page('<meta charset="Shift_JIS">'), 'text/html').includes(TITLE));
  assert.ok(
    decodeBody(page('<meta http-equiv="Content-Type" content="text/html; charset=shift_jis">'), null).includes(TITLE),
  );
  assert.ok(decodeBody(page('<meta charset="utf-8">'), 'text/html; charset=Shift_JIS').includes(TITLE));
});

test('an undeclared or unknown charset still decodes as UTF-8', () => {
  const utf8 = Buffer.from('<title>café</title>', 'utf8');
  assert.equal(decodeBody(utf8, null), '<title>café</title>');
  assert.equal(decodeBody(utf8, 'text/html; charset=not-a-charset'), '<title>café</title>');
  assert.ok(decodeBody(page(''), 'text/html').includes('\uFFFD'));
});
