import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { hasDocumentContent, RENDERED_DOCUMENT_SCRIPT } from '../../providers/content.js';

// Browser-computed styles are supplied independently of HTML attributes: this covers linked/class CSS
// and inherited visibility, not just a parser recognizing style="display:none".
function element(text: string, style: Record<string, string | undefined> = {}, tagName = 'P', hidden = false) {
  const node = {
    nodeType: 1,
    tagName,
    style,
    hasAttribute: (name: string) => hidden && name === 'hidden',
    childNodes: [] as unknown[],
  };
  node.childNodes.push({ nodeType: 3, textContent: text, parentElement: node });
  return node;
}

function rendered(children: ReturnType<typeof element>[], title = ''): string {
  const body = element('');
  body.childNodes = children;
  return runInNewContext(RENDERED_DOCUMENT_SCRIPT, {
    document: { body, title },
    getComputedStyle: (node: ReturnType<typeof element>) => ({
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      contentVisibility: 'visible',
      ...node.style,
    }),
  });
}

test('serialized browser content collector excludes CSS-hidden and inert content', () => {
  for (const style of [
    { display: 'none' },
    { visibility: 'hidden' },
    { visibility: 'collapse' },
    { opacity: '0' },
    { contentVisibility: 'hidden' },
  ]) {
    assert.equal(
      hasDocumentContent(rendered([element('Expected content', style), element('Access denied')]), 'Expected content'),
      false,
    );
  }
  for (const tag of ['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT']) {
    assert.equal(hasDocumentContent(rendered([element('Expected content', {}, tag)]), 'Expected content'), false);
  }
  assert.equal(hasDocumentContent(rendered([element('Expected content', {}, 'P', true)]), 'Expected content'), false);
});

test('hidden subtrees are excluded, but a visibility override may make a descendant visible', () => {
  const hidden = element('Expected content', { display: 'none' });
  hidden.childNodes.push(element('Nested content'));
  assert.equal(hasDocumentContent(rendered([hidden]), 'Nested content'), false);
  const parent = element('Hidden parent', { visibility: 'hidden' });
  parent.childNodes.push(element('Visible child', { visibility: 'visible' }));
  const html = rendered([parent]);
  assert.equal(hasDocumentContent(html, 'Hidden parent'), false);
  assert.equal(hasDocumentContent(html, 'Visible child'), true);
});

test('rendered assertions retain decoded titles, inline word joins and block boundaries', () => {
  const inline = [element('World & ', { display: 'inline' }, 'SPAN'), element('Politics', { display: 'inline' }, 'B')];
  assert.equal(hasDocumentContent(rendered(inline), 'World & Politics'), true);
  assert.equal(
    hasDocumentContent(
      rendered([
        element('Example', { display: 'inline' }),
        element('', { display: 'inline' }, 'BR'),
        element('content', { display: 'inline' }),
      ]),
      'Example content',
    ),
    true,
  );
  assert.equal(hasDocumentContent(rendered([element('Example'), element('content')]), 'Examplecontent'), false);
  assert.equal(hasDocumentContent(rendered([], 'News & Politics'), 'News & Politics'), true);
  assert.equal(
    hasDocumentContent(rendered([element('<script>Expected content</script>')]), '<script>Expected content</script>'),
    true,
  );
});

test('HTML-only helper rejects explicit inline hidden styles', () => {
  for (const style of [
    'display:none',
    'color:red; DISPLAY : none !important;',
    'visibility:hidden',
    'content-visibility:hidden',
  ]) {
    assert.equal(
      hasDocumentContent(`<p style="${style}">Expected content</p><p>Access denied</p>`, 'Expected content'),
      false,
    );
  }
});
