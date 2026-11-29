import { AIProvider, DetectedProvider } from './types';

export class ProviderDetector {
  private static readonly PROVIDER_PATTERNS = {
    CHATGPT: [
      // Check for token-based CSS classes
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('bg-token-bg-primary') || html.includes('text-token-text-secondary');
      },
      // Check for OpenAI-specific patterns
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('chatgpt.com') || html.includes('openai.com');
      },
    ],
    GEMINI: [
      // Check for Material Design components
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('bard-sidenav') || html.includes('mat-sidenav');
      },
      // Check for Gemini-specific markup. The domain name alone also occurs in
      // Google result pages that link to Gemini.
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('<chat-app') || html.includes('gem-sys-color');
      },
    ],
    PERPLEXITY: [
      // Check for Perplexity domain
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('perplexity.ai');
      },
      // Check for Perplexity-specific structure
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('prose') && !html.includes('grok.com') && !html.includes('chatgpt.com');
      },
    ],
    COPILOT: [
      // Check for Copilot-specific elements
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('copilot.microsoft.com') || html.includes('data-testid="sidebar-container"');
      },
    ],
    AIOVERVIEW: [
      // Check for AI Overview specific structure
      (response: any) => {
        if (response?.result?.aioverview?.text) return true;
        if (response?.aioverview?.text) return true;
        return false;
      },
      // Check for a Google result page without AI Mode markers.
      // WIZ_global_data alone also occurs in Gemini pages.
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('id="gsr"') && !html.includes('aim-mars') && !html.includes('ho072b');
      },
    ],
    AIMODE: [
      // Check for the AI Mode input and turn containers. The DZ13He header
      // class also occurs in every Google result page.
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('aim-mars');
      },
      // Check for the AI Mode history panel
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('ho072b');
      },
    ],
    BING_AIMODE: [
      // Check for the Bing AI Mode chat canvas
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('b_cs_canvas');
      },
      // Check for the answer container, in the shell's srcdoc or in the
      // answer document itself
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('gs_temp_content');
      },
    ],
    GROK: [
      // Check for Grok domain
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('grok.com') || html.includes('x.ai');
      },
      // Check for Grok CDN or app-specific patterns
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('cdn.grok.com') || html.includes('vaul-drawer');
      },
    ],
    META_AI: [
      // Check for the base URL that the Meta AI page sets
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('<base href="https://www.meta.ai');
      },
      // The answer also has the "prose" class, which one Perplexity pattern
      // reads. The logo and the composer are separate patterns, so that a page
      // without the base URL still scores higher as Meta AI.
      // Check for the Meta AI logo
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('meta-ai-orbit-logo');
      },
      // Check for the logged-out prompt composer
      (response: any) => {
        const html = response?.result?.html || response?.html || '';
        return html.includes('data-slot="logged-out-composer-input"');
      },
    ],
  };

  /**
   * Detect the AI provider from the response
   */
  static detect(response: any): DetectedProvider | null {
    const scores: Record<AIProvider, number> = {
      CHATGPT: 0,
      GEMINI: 0,
      PERPLEXITY: 0,
      COPILOT: 0,
      AIOVERVIEW: 0,
      AIMODE: 0,
      BING_AIMODE: 0,
      GROK: 0,
      META_AI: 0,
    };

    // Score each provider based on pattern matches
    for (const [provider, patterns] of Object.entries(this.PROVIDER_PATTERNS)) {
      for (const pattern of patterns) {
        try {
          if (pattern(response)) {
            scores[provider as AIProvider]++;
          }
        } catch {
          // Ignore pattern errors
        }
      }
    }

    // Find the provider with the highest score
    let maxScore = 0;
    let detectedProvider: AIProvider | null = null;

    for (const [provider, score] of Object.entries(scores)) {
      if (score > maxScore) {
        maxScore = score;
        detectedProvider = provider as AIProvider;
      }
    }

    // Return null if no patterns matched
    if (maxScore === 0) return null;

    return {
      provider: detectedProvider!,
      confidence: maxScore / Object.values(scores).reduce((a, b) => Math.max(a, b), 1),
    };
  }

  /**
   * Get all possible providers with their confidence scores
   */
  static getAllProviders(response: any): DetectedProvider[] {
    const providers: DetectedProvider[] = [];

    for (const [provider, patterns] of Object.entries(this.PROVIDER_PATTERNS)) {
      let matches = 0;
      for (const pattern of patterns) {
        try {
          if (pattern(response)) {
            matches++;
          }
        } catch {
          // Ignore pattern errors
        }
      }

      if (matches > 0) {
        providers.push({
          provider: provider as AIProvider,
          confidence: matches / patterns.length,
        });
      }
    }

    // Sort by confidence (highest first)
    return providers.sort((a, b) => b.confidence - a.confidence);
  }

  /**
   * Validate if a detected provider is likely correct
   */
  static validate(response: any, provider: AIProvider): boolean {
    const detected = this.detect(response);
    return detected?.provider === provider && detected.confidence > 0.5;
  }
}