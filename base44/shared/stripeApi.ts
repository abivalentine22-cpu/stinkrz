export function createStripeApi(key) {
  return async (path, method = 'GET', values = {}, idempotencyKey = null) => {
      const url = new URL('https://api.stripe.com/v1' + path);
      const params = new URLSearchParams();
      for (const [name, value] of Object.entries(values)) params.set(name, String(value));
      if (method === 'GET') url.search = params.toString();
      const requestHeaders = { Authorization: 'Bearer ' + key };
      if (idempotencyKey) requestHeaders['Idempotency-Key'] = idempotencyKey;
      if (method === 'POST') requestHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
      const response = await fetch(url, {
        method, headers: requestHeaders,
        ...(method === 'POST' ? { body: params.toString() } : {}),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        const safeCode = typeof details.error?.code === 'string' && /^[a-z_]{1,80}$/.test(details.error.code) ? details.error.code : 'request_failed';
        const safeType = typeof details.error?.type === 'string' && /^[a-z_]{1,80}$/.test(details.error.type) ? details.error.type : '';
        const safeMessage = typeof details.error?.message === 'string' ? details.error.message
          .replace(/(?:sk|rk|pk)_(?:test|live)_[A-Za-z0-9]+/g, '[redacted key]')
          .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted email]')
          .replace(/https?:\/\/[^\s]+/g, '[Stripe dashboard]')
          .slice(0, 240) : '';
        throw Object.assign(new Error('Stripe request failed'), { providerStatus: response.status, providerCode: safeCode, providerType: safeType, providerMessage: safeMessage });
      }
      return response.json();
  };
}
