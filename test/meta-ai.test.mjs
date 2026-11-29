// Tests for the META_AI provider on three Meta AI pages that the cloro API
// captured on 2026-11-29 (POST /v1/monitor/meta-ai, country US):
//   news.html   web search, 12 citation chips and a "Sources" button
//   plain.html  no web search and no sources, with a table
//   table.html  a table and 1 citation chip
//
// All Meta AI cleanup is CSS, so the HTML body stays the same. These tests
// find the elements that each CSS rule hides with a small element tree, and
// make sure that the answer text stays. Run `npm run build` first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parser, detectProvider } from '../dist/index.esm.js';

const pages = ['news', 'plain', 'table'].map((name) => ({
  name,
  html: readFileSync(new URL(`./fixtures/meta-ai/${name}.html`, import.meta.url), 'utf8'),
}));

// The CSS rule of each option, as the provider writes it.
const RULES = {
  always: '[data-slot="flexbox"]:has(> * > [data-testid="login-button"])',
  removeHeader: 'main [data-scroll-container] > :not(:has([role="feed"]))',
  removeFooter: 'main div:has(composer-render-mark):not(:has([role="feed"]))',
  removeSidebar: 'nav[data-slot="sidebar"]',
  removeSources: '[data-testid="citation-pill"], [data-testid="sources-pill"]',
};

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

function decode(text) {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

/** A small element tree of the body. Enough for these pages, not for any HTML. */
function tree(html) {
  const bodyStart = html.search(/<body\b/i);
  const body = html.slice(bodyStart);
  const root = { tag: '#root', attrs: {}, children: [], parent: null };
  let current = root;
  const token = /<(\/?)([a-zA-Z][\w-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g;
  let match;
  while ((match = token.exec(body)) !== null) {
    const [, closing, rawTag, rawAttrs, text] = match;
    if (text !== undefined) {
      if (current.tag !== 'style' && current.tag !== 'script') current.children.push(decode(text));
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (closing) {
      let node = current;
      while (node && node.tag !== tag) node = node.parent;
      if (node) current = node.parent;
      continue;
    }
    const attrs = {};
    for (const a of rawAttrs.matchAll(/([^\s=/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]+))?/g)) {
      attrs[a[1].toLowerCase()] = a[2] ? decode(a[2].replace(/^["']|["']$/g, '')) : '';
    }
    const node = { tag, attrs, children: [], parent: current };
    current.children.push(node);
    if (!VOID.has(tag) && !rawAttrs.trim().endsWith('/')) current = node;
  }
  return root;
}

function* elements(node) {
  for (const child of node.children) {
    if (typeof child === 'string') continue;
    yield child;
    yield* elements(child);
  }
}

const childElements = (node) => node.children.filter((c) => typeof c !== 'string');
const has = (node, test) => [...elements(node)].some(test);
const inside = (node, test) => {
  for (let p = node.parent; p; p = p.parent) if (test(p)) return true;
  return false;
};
const isFeed = (n) => n.attrs.role === 'feed';
const testId = (id) => (n) => n.attrs['data-testid'] === id;

// The same selection as each CSS rule in RULES.
const MATCHERS = {
  always: (n) =>
    n.attrs['data-slot'] === 'flexbox' &&
    childElements(n).some((c) => childElements(c).some(testId('login-button'))),
  removeHeader: (n) =>
    n.parent?.attrs['data-scroll-container'] !== undefined &&
    inside(n, (p) => p.tag === 'main') &&
    !has(n, isFeed),
  removeFooter: (n) =>
    n.tag === 'div' &&
    inside(n, (p) => p.tag === 'main') &&
    has(n, (c) => c.tag === 'composer-render-mark') &&
    !has(n, isFeed),
  removeSidebar: (n) => n.tag === 'nav' && n.attrs['data-slot'] === 'sidebar',
  removeSources: (n) => ['citation-pill', 'sources-pill'].includes(n.attrs['data-testid']),
};

function hiddenBy(root, rules) {
  return [...elements(root)].filter((n) => rules.some((r) => MATCHERS[r](n)));
}

/** The text of the node, without the text of the hidden elements. */
function visibleText(node, hidden) {
  if (hidden.has(node)) return '';
  return node.children
    .map((c) => (typeof c === 'string' ? c : visibleText(c, hidden)))
    .join('')
    .replace(/\s+/g, ' ');
}

/** The question and the answer: the user message text and each markdown block. */
function answerText(root, hidden = new Set()) {
  const parts = [...elements(root)].filter(
    (n) =>
      (n.attrs['data-slot'] === 'text' && inside(n, (p) => p.attrs['data-message-role'] === 'user')) ||
      (n.attrs.class ?? '').split(/\s+/).includes('markdown-content'),
  );
  return parts.map((n) => visibleText(n, hidden).trim()).join('\n');
}

const parse = (html, options) => parser.parse({ result: { html } }, options);

for (const { name, html } of pages) {
  const original = tree(html);
  const originalAnswer = answerText(original);

  test(`${name}: is detected as META_AI`, () => {
    assert.equal(detectProvider({ result: { html } }), 'META_AI');
    assert.equal(detectProvider({ html }), 'META_AI');
    assert.equal(parse(html).provider, 'META_AI');
  });

  test(`${name}: the page has the question and the answer`, () => {
    assert.ok(originalAnswer.length > 500, `answer text is ${originalAnswer.length} characters`);
  });

  test(`${name}: scripts are removed and the page keeps its own base URL`, () => {
    const out = parse(html).html;
    assert.match(html, /<script\b/i);
    assert.doesNotMatch(out, /<script\b/i);
    assert.equal(out.match(/<base\b/gi).length, 1);
    assert.match(out, /<base href="https:\/\/www\.meta\.ai\/"/);
  });

  test(`${name}: the provider adds a base URL when the page has none`, () => {
    const out = parse(html.replace(/<base\b[^<>]*>/i, '')).html;
    assert.equal(out.match(/<base\b/gi).length, 1);
    assert.match(out, /<base href="https:\/\/www\.meta\.ai">/);
  });

  test(`${name}: the login buttons, toasts and dialogs are always hidden`, () => {
    const out = parse(html).html;
    assert.ok(out.includes(RULES.always));
    assert.ok(out.includes('[data-sonner-toaster], [data-sonner-toast]'));
    assert.ok(out.includes('[role="dialog"], [role="alertdialog"]'));
    const hidden = hiddenBy(tree(out), ['always']);
    // One group at the top right and one in the sidebar footer
    assert.equal(hidden.length, 2);
    for (const node of hidden) {
      assert.ok(has(node, testId('login-button')));
      assert.match(visibleText(node, new Set()), /Log in.*Sign up/);
    }
  });

  test(`${name}: with no options, only the login buttons are hidden`, () => {
    const out = parse(html).html;
    for (const option of ['removeHeader', 'removeFooter', 'removeSidebar', 'removeSources']) {
      assert.ok(!out.includes(RULES[option]), `${option} rule is in the output`);
    }
    assert.equal(parse(html).metadata.sourcesRemoved, false);
  });

  test(`${name}: removeHeader hides the title bar of the conversation`, () => {
    const out = parse(html, { removeHeader: true });
    assert.ok(out.html.includes(RULES.removeHeader));
    assert.equal(out.metadata.headerRemoved, true);
    const hidden = hiddenBy(tree(out.html), ['removeHeader']);
    assert.ok(hidden.some((n) => has(n, (c) => c.tag === 'input' && c.attrs.placeholder === 'Conversation title')));
    assert.ok(hidden.every((n) => !inside(n, isFeed)));
  });

  test(`${name}: removeFooter hides the prompt composer`, () => {
    const out = parse(html, { removeFooter: true });
    assert.ok(out.html.includes(RULES.removeFooter));
    assert.equal(out.metadata.footerRemoved, true);
    const hidden = hiddenBy(tree(out.html), ['removeFooter']);
    assert.ok(hidden.some((n) => has(n, (c) => c.attrs['data-slot'] === 'logged-out-composer-input')));
    assert.ok(hidden.every((n) => !has(n, isFeed) && !inside(n, isFeed)));
  });

  test(`${name}: removeSidebar hides the left rail`, () => {
    const out = parse(html, { removeSidebar: true });
    assert.ok(out.html.includes(RULES.removeSidebar));
    assert.equal(out.metadata.sidebarRemoved, true);
    const hidden = hiddenBy(tree(out.html), ['removeSidebar']);
    assert.equal(hidden.length, 1);
    assert.ok(has(hidden[0], testId('new-chat-button')));
    assert.ok(!inside(hidden[0], (p) => p.tag === 'main'));
  });

  test(`${name}: removeSources hides the citation chips and the Sources button`, () => {
    const out = parse(html, { removeSources: true });
    assert.ok(out.html.includes(RULES.removeSources));
    assert.equal(out.metadata.sourcesRemoved, true);
    const hidden = hiddenBy(tree(out.html), ['removeSources']);
    const chips = (html.match(/data-testid="citation-pill"/g) ?? []).length;
    const buttons = (html.match(/data-testid="sources-pill"/g) ?? []).length;
    assert.equal(hidden.length, chips + buttons);
    assert.equal(hidden.filter(testId('citation-pill')).length, chips);
  });

  test(`${name}: removeSources keeps all of the answer text`, () => {
    const root = tree(parse(html, { removeSources: true }).html);
    const hidden = new Set(hiddenBy(root, ['removeSources']));
    assert.equal(answerText(root, hidden), originalAnswer);
    // The entity pills (for example "NASA") are part of the answer.
    for (const pill of [...elements(root)].filter(testId('user-pill'))) {
      assert.ok(!hidden.has(pill) && ![...hidden].some((h) => inside(pill, (p) => p === h)));
    }
  });

  test(`${name}: all options together keep all of the question and answer text`, () => {
    const all = ['removeHeader', 'removeFooter', 'removeSidebar', 'removeSources'];
    const out = parse(html, Object.fromEntries([...all, 'removeLinks'].map((o) => [o, true]))).html;
    const root = tree(out);
    const hidden = new Set(hiddenBy(root, ['always', ...all]));
    assert.equal(answerText(root, hidden), originalAnswer);
  });

  test(`${name}: removeLinks removes each href and keeps the text`, () => {
    const out = parse(html, { removeLinks: true });
    assert.match(html, /<a\b[^<>]*\shref=/i);
    assert.doesNotMatch(out.html, /<a\b[^<>]*\shref=/i);
    assert.equal(out.metadata.linksRemoved, true);
    assert.equal(answerText(tree(out.html)), originalAnswer);
  });

  test(`${name}: invertColors adds the color filter`, () => {
    const out = parse(html, { invertColors: true });
    assert.equal(out.metadata.colorsInverted, true);
    assert.match(out.html, /filter: invert\(1\) hue-rotate\(180deg\)/);
    assert.equal(answerText(tree(out.html)), originalAnswer);
  });
}

test('the Perplexity pattern does not take a Meta AI page that has no base URL', () => {
  const html = pages[0].html.replace(/<base\b[^<>]*>/i, '');
  assert.equal(detectProvider({ result: { html } }), 'META_AI');
});
