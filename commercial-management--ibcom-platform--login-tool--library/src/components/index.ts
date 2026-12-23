import { getLoginURL } from '../api/login';
import type { LoginLayout } from '../core/types';

/** Same-origin login iframe using the WCS entry route. */
export class IbLoginFrame extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['variant', 'context'];
  }

  private readonly root = this.attachShadow({ mode: 'open' });
  private readonly iframe = document.createElement('iframe');
  private flowId = '';
  private loadGeneration = 0;

  constructor() {
    super();
    const style = document.createElement('style');
    style.textContent = ':host{display:block}iframe{display:block;width:100%;height:100%;border:0}';
    this.iframe.setAttribute('part', 'iframe');
    this.iframe.setAttribute('title', 'Iniciar sesión en Iberia Club');
    this.root.append(style, this.iframe);
  }

  connectedCallback(): void {
    window.addEventListener('IDENTITY_LOGIN_FAILURE', this.onFailure);
    void this.load();
  }

  disconnectedCallback(): void {
    window.removeEventListener('IDENTITY_LOGIN_FAILURE', this.onFailure);
    this.loadGeneration += 1;
  }

  attributeChangedCallback(): void {
    if (this.isConnected) void this.load();
  }

  private readonly onFailure = (event: Event): void => {
    const detail: unknown = event instanceof CustomEvent ? event.detail : undefined;
    if (
      !detail ||
      typeof detail !== 'object' ||
      !('flowId' in detail) ||
      detail.flowId !== this.flowId
    )
      return;
    const reason =
      'payload' in detail && detail.payload === 'parental-control' ? 'parental-control' : 'general';
    this.dispatchEvent(
      new CustomEvent('ib-login-error', {
        detail: { reason },
        bubbles: true,
        composed: true,
      }),
    );
    if (this.isConnected) void this.load();
  };

  private async load(): Promise<void> {
    const generation = ++this.loadGeneration;
    const variant = this.getAttribute('variant');
    const context = this.getAttribute('context');
    let layout: LoginLayout;
    if (variant === 'header') layout = 'header';
    else if (variant === 'embedded' && context === 'BKI') layout = 'bki';
    else if (variant === 'embedded' && context === 'MMB_CKI') layout = 'mmb';
    else {
      this.dispatchEvent(
        new CustomEvent('ib-login-error', {
          detail: { reason: 'invalid-config' },
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }
    this.flowId = crypto.randomUUID();
    // TODO(WCS): define iframe return navigation separately; returnUrl currently belongs to full-page login.
    const address = new URL(await getLoginURL({ layout }));
    if (!this.isConnected || generation !== this.loadGeneration) return;
    address.searchParams.set('flowId', this.flowId);
    this.iframe.src = address.href;
    // TODO(WCS): the callback must echo flowId before failures can be associated with an iframe.
  }
}

if (!customElements.get('ib-login-frame')) customElements.define('ib-login-frame', IbLoginFrame);
