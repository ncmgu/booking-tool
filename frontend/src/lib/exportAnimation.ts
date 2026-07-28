export const ICS_DOWNLOAD_DELAY_MS = 700;

export function waitForIcsDownloadAnimation(delayMs = ICS_DOWNLOAD_DELAY_MS): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, delayMs);
  });
}
