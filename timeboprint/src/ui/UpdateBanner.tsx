import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';

interface DesktopBridge {
  platform: string;
  version: string;
  installUpdate: (payload: { downloadUrl: string; fileName: string; version: string }) => void;
}

declare global {
  interface Window {
    timeboDesktop?: DesktopBridge;
    chrome?: {
      webview?: {
        addEventListener: (event: string, listener: (e: { data: unknown }) => void) => void;
        removeEventListener: (event: string, listener: (e: { data: unknown }) => void) => void;
      };
    };
  }
}

export function UpdateBanner() {
  const { t } = useT();
  const updateInfo = usePlanner((s) => s.updateInfo);
  const updateDismissed = usePlanner((s) => s.updateDismissed);
  const dismissUpdateBanner = usePlanner((s) => s.dismissUpdateBanner);
  const [progress, setProgress] = useState<{ percent: number; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const webview = window.chrome?.webview;
    if (!webview) return;
    const onMessage = (e: { data: unknown }) => {
      const msg = e.data as { type?: string; payload?: Record<string, unknown> } | null;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'update-progress' && msg.payload) {
        setProgress({
          percent: Number(msg.payload.percent ?? 0),
          status: String(msg.payload.status ?? ''),
        });
      } else if (msg.type === 'update-result' && msg.payload) {
        if (!msg.payload.started && typeof msg.payload.error === 'string') {
          setError(msg.payload.error);
          setProgress(null);
        }
      }
    };
    webview.addEventListener('message', onMessage);
    return () => webview.removeEventListener('message', onMessage);
  }, []);

  if (!updateInfo?.updateAvailable || !updateInfo.latestVersion || updateDismissed) {
    return null;
  }

  const hasDesktopInstaller = Boolean(window.timeboDesktop && updateInfo.downloadUrl);

  const handleInstall = () => {
    if (!window.timeboDesktop || !updateInfo.downloadUrl || !updateInfo.latestVersion) return;
    setError(null);
    setProgress({ percent: 0, status: 'Downloading…' });
    window.timeboDesktop.installUpdate({
      downloadUrl: updateInfo.downloadUrl,
      fileName: updateInfo.fileName ?? 'TimeboPrint-Setup-x64.exe',
      version: updateInfo.latestVersion,
    });
  };

  return (
    <div className="update-banner no-print" role="status">
      <div className="update-banner__inner">
        <span className="update-banner__text">
          {progress
            ? progress.percent >= 100
              ? t.updateInstalling
              : t.updateDownloading(progress.percent)
            : t.updateAvailableBanner(updateInfo.latestVersion)}
          {error && <span className="update-banner__err"> — {error}</span>}
        </span>

        <div className="update-banner__actions">
          {hasDesktopInstaller ? (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              disabled={Boolean(progress)}
              onClick={handleInstall}
            >
              {t.updateInstallBtn}
            </button>
          ) : (
            updateInfo.releaseUrl && (
              <a
                className="btn btn--primary btn--sm"
                href={updateInfo.releaseUrl}
                target="_blank"
                rel="noreferrer"
              >
                {t.updateDownloadBtn}
              </a>
            )
          )}
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            aria-label={t.updateDismissAria}
            onClick={dismissUpdateBanner}
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
}
