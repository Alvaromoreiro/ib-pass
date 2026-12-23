import type { SessionSync } from '../core/types';

export class WcsSessionSync implements SessionSync {
  subscribe(listener: () => void): () => void {
    const channel =
      typeof BroadcastChannel === 'function' ? new BroadcastChannel('ib-idt-channel') : null;
    const onMessage = (event: MessageEvent<unknown>): void => {
      const data = event.data;
      if (
        data &&
        typeof data === 'object' &&
        'type' in data &&
        (data.type === 'IBPLUS_LOGIN' || data.type === 'LOGOUT')
      )
        listener();
    };
    const onFocus = (): void => {
      listener();
    };
    channel?.addEventListener('message', onMessage);
    window.addEventListener('focus', onFocus);
    return () => {
      channel?.removeEventListener('message', onMessage);
      channel?.close();
      window.removeEventListener('focus', onFocus);
    };
  }
}
