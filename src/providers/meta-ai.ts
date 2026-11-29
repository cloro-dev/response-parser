import { BaseProvider } from './base-provider';
import { AIProvider, ParsedResponse, ParseOptions, ContentExtraction, ProviderMetadata } from '../core/types';

/**
 * Meta AI (www.meta.ai), as the logged-out web page shows a conversation.
 *
 * The page sets its own `<base href="https://www.meta.ai/">`, and its
 * stylesheets are relative to it. injectStyles adds a base only when the page
 * has none.
 *
 * All cleanup is CSS. The rules use the data attributes, roles and custom
 * elements of the page (data-slot, data-testid, role="feed",
 * composer-render-mark). The class names of the page are Tailwind utilities
 * that change often, so no rule uses them. Do not use the Grok rules on this
 * page: their class-name patterns (for example "absolute" + "bottom-0" +
 * "w-full") also match parts of the Meta AI answer.
 */
export class MetaAiProvider extends BaseProvider {
  readonly name: AIProvider = 'META_AI';
  readonly baseUrl = 'https://www.meta.ai';

  extractContent(response: any): ContentExtraction {
    return this.extractContentCommon(response);
  }

  parse(response: any, options?: ParseOptions): ParsedResponse {
    const { html, text } = this.extractContent(response);

    if (!html) {
      throw new Error('No HTML content found in Meta AI response');
    }

    const removeHeader = options?.removeHeader ?? false;
    const removeFooter = options?.removeFooter ?? false;
    const removeSidebar = options?.removeSidebar ?? false;
    const removeSources = options?.removeSources ?? false;

    let finalHtml = this.sanitizeHtml(html);

    if (options?.removeLinks) {
      finalHtml = this.removeLinks(finalHtml);
    }

    // Always hide the "Log in" and "Sign up" buttons at the top right and in
    // the sidebar. The two buttons are in one flexbox, and only "Log in" has
    // a test id. Also always hide toasts, and dialogs and popovers that were
    // open at capture time (for example a login or cookie dialog). They are
    // Radix and Sonner elements. The three captures of 2026-11-29 have no
    // open dialog, cookie banner or toast, so these rules are not verified
    // on a real banner.
    let customCSS = `
      [data-slot="flexbox"]:has(> * > [data-testid="login-button"]) { display: none !important; }
      [data-sonner-toaster], [data-sonner-toast] { display: none !important; }
      [role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper] { display: none !important; }
    `;

    // The header is the bar at the top of the conversation with the title of
    // the chat. It is the child of the chat scroller that does not hold the
    // messages (role="feed"). Tables stick below the header, so their offset
    // becomes 0.
    if (removeHeader) {
      customCSS += `
        main [data-scroll-container] > :not(:has([role="feed"])) { display: none !important; }
        main [data-scroll-container] { --ur-table-sticky-top: 0px !important; }
      `;
    }

    // The footer is the prompt composer ("Ask a follow up...") below the
    // conversation. The rule hides the largest element that holds the
    // composer-render-mark element and not the messages. The messages keep a
    // space at the bottom for the composer (--composer-overlap), which is
    // removed too.
    if (removeFooter) {
      customCSS += `
        main div:has(composer-render-mark):not(:has([role="feed"])) { display: none !important; }
        main [data-scroll-container], main [data-scroll-container] * { --composer-overlap: 0px !important; }
      `;
    }

    // The sidebar is the left rail (new chat, Vibes, settings). Its width is
    // in the <nav>, so the conversation then uses the full width.
    if (removeSidebar) {
      customCSS += `
        nav[data-slot="sidebar"] { display: none !important; }
      `;
    }

    // The sources are the round citation chips in the text and the
    // "Sources" button below the answer, which opens the source list. The
    // chips have an icon and no text. The entity pills in the text (for
    // example "NASA", data-testid="user-pill") are part of the answer and
    // stay.
    if (removeSources) {
      customCSS += `
        [data-testid="citation-pill"], [data-testid="sources-pill"] { display: none !important; }
      `;
    }

    finalHtml = this.injectStyles(finalHtml, {
      baseUrl: this.baseUrl,
      customCSS,
    });

    return {
      provider: this.name,
      html: finalHtml,
      text,
      metadata: {
        isFullDocument: this.isFullDocument(finalHtml),
        headerRemoved: removeHeader,
        footerRemoved: removeFooter,
        sidebarRemoved: removeSidebar,
        sourcesRemoved: removeSources,
        linksRemoved: options?.removeLinks || false,
        cookieBannerRemoved: true,
      } as ProviderMetadata,
    };
  }
}
