import { parse, type DefaultTreeAdapterTypes } from 'parse5';

const INERT_ELEMENTS = new Set(['script', 'style', 'template', 'noscript']);
const TEXT_BOUNDARIES = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'dd',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'td',
  'th',
  'title',
  'tr',
  'ul',
]);

/** Runs in the browser, so linked stylesheets and inherited visibility are resolved by its CSS engine. */
export function renderedDocumentHtml(): string {
  const text: string[] = [];
  // Self-contained: this function is serialized for both Puppeteer and BrowserQL.
  const inert = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT']);
  const stack: Array<Node | string> = document.body ? [document.body] : [];
  while (stack.length) {
    const node = stack.pop()!;
    if (typeof node === 'string') {
      text.push(node);
    } else if (node.nodeType === 3) {
      const parent = node.parentElement;
      if (parent) {
        const style = getComputedStyle(parent);
        if (style.visibility !== 'hidden' && style.visibility !== 'collapse') text.push(node.textContent ?? '');
      }
    } else if (node.nodeType === 1) {
      const element = node as Element;
      const style = getComputedStyle(element);
      if (
        inert.has(element.tagName) ||
        element.hasAttribute('hidden') ||
        style.display === 'none' ||
        style.contentVisibility === 'hidden' ||
        style.opacity === '0'
      )
        continue;
      // A hidden parent's children may explicitly restore visibility, so inspect them individually.
      if (element.tagName === 'BR' || (style.display !== 'inline' && style.display !== 'contents')) {
        text.push(' ');
        stack.push(' ');
      }
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
    }
  }
  // Titles are valid corpus assertions even though <title> is not rendered in the body.
  return `<title>${document.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</title><body>${text.join('').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</body>`;
}

export const RENDERED_DOCUMENT_SCRIPT = `(${renderedDocumentHtml.toString()})()`;

/** Match decoded document text (including title), not scripts, attributes or HTML serialization. */
export function hasDocumentContent(html: string, expected: string): boolean {
  const normalize = (text: string) => text.replace(/\s+/gu, ' ').trim().toLowerCase();
  const needle = normalize(expected);
  if (!needle) return false;
  const text: string[] = [];
  // Iterative traversal also handles deeply nested documents without a recursive stack overflow.
  const stack: Array<DefaultTreeAdapterTypes.Node | string> = [parse(html)];
  while (stack.length) {
    const node = stack.pop()!;
    if (typeof node === 'string') {
      text.push(node);
      continue;
    }
    if ('value' in node) {
      text.push(node.value);
      continue;
    }
    if ('tagName' in node) {
      const inlineStyle = node.attrs.find((attr) => attr.name === 'style')?.value ?? '';
      if (
        INERT_ELEMENTS.has(node.tagName) ||
        node.attrs.some((attr) => attr.name === 'hidden') ||
        /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|content-visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)/i.test(
          inlineStyle,
        )
      )
        continue;
      if (TEXT_BOUNDARIES.has(node.tagName)) {
        text.push(' ');
        stack.push(' ');
      }
    }
    if ('childNodes' in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
    }
  }
  return normalize(text.join('')).includes(needle);
}
