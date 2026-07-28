import { afterEach, describe, expect, it, vi } from 'vitest';
import { ICS_DOWNLOAD_DELAY_MS, waitForIcsDownloadAnimation } from './exportAnimation';

describe('waitForIcsDownloadAnimation', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits 700ms before resolving', async () => {
    vi.useFakeTimers();
    let resolved = false;

    const waitPromise = waitForIcsDownloadAnimation().then(() => {
      resolved = true;
    });

    await vi.advanceTimersByTimeAsync(ICS_DOWNLOAD_DELAY_MS - 1);
    expect(resolved).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await waitPromise;

    expect(resolved).toBe(true);
  });
});
