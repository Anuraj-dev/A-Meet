import { describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from './register-sw';

describe('registerServiceWorker', () => {
  it('registers /sw.js in production', async () => {
    const register = vi.fn(async () => ({}));
    await registerServiceWorker({ serviceWorker: { register } } as unknown as Navigator, true);
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });

  it('does nothing in development or without support', async () => {
    const register = vi.fn();
    await registerServiceWorker({ serviceWorker: { register } } as unknown as Navigator, false);
    await registerServiceWorker({} as Navigator, true);
    expect(register).not.toHaveBeenCalled();
  });

  it('swallows registration failures', async () => {
    const register = vi.fn(async () => { throw new Error('blocked'); });
    await expect(registerServiceWorker({ serviceWorker: { register } } as unknown as Navigator, true)).resolves.toBeUndefined();
  });
});
