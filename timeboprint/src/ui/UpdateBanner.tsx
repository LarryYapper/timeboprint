import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';

interface DesktopBridge {
  platform: string;
  version: string;
  installUpdate: (payload: { downloadUrl: string; fileName: string; version: string }) => void;
  checkFirewall?: () => void;
  allowFirewall?: () => void;
}

declare global {
  interface Window {
    timeboDesktop?: DesktopBridge;
    timeboAndroid?: {
      checkForUpdates: () => void;
      installUpdate: () => void;
    };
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

  useEffect(() => {
    if (!updateInfo?.updateAvailable || updateDismissed || progress) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissUpdateBanner();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [updateInfo?.updateAvailable, updateDismissed, progress, dismissUpdateBanner]);

  if (
    typeof navigator !== 'undefined' &&
    navigator.userAgent.includes('TimeboPrintAndroid')
  ) {
    return null;
  }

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
    <div
      className="dialog no-print"
      role="dialog"
      aria-modal="true"
      aria-label={t.updateAvailableBanner(updateInfo.latestVersion)}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !progress) dismissUpdateBanner();
      }}
    >
      <div className="dialog__card dialog__card--slim update-modal">
        <div className="update-modal__head">
          <div>
            <div className="update-modal__eyebrow">{t.updatesHeading}</div>
            <h3 className="update-modal__title">
              {t.updateAvailableBanner(updateInfo.latestVersion)}
            </h3>
          </div>
          {!progress && (
            <button
              type="button"
              className="btn btn--icon btn--ghost btn--sm"
              aria-label={t.updateDismissAria}
              onClick={dismissUpdateBanner}
            >
              ✕
            </button>
          )}
        </div>

        <div className="update-modal__versions">
          <span className="badge">v{updateInfo.currentVersion}</span>
          <span className="update-modal__arrow" aria-hidden="true">→</span>
          <span className="badge badge--ok">v{updateInfo.latestVersion}</span>
        </div>

        {updateInfo.releaseNotes && (
          <div className="update-modal__notes">{updateInfo.releaseNotes}</div>
        )}

        {progress && (
          <div className="update-modal__progress">
            <div className="update-modal__progress-label">
              {progress.percent >= 100
                ? t.updateInstalling
                : t.updateDownloading(progress.percent)}
            </div>
            <div className="update-modal__progress-track">
              <div
                className="update-modal__progress-fill"
                style={{ width: `${Math.min(100, Math.max(4, progress.percent))}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="toolbar__banner toolbar__banner--error" role="alert" style={{ borderRadius: 4 }}>
            <span>{error}</span>
          </div>
        )}

        <div className="update-modal__foot">
          <button
            type="button"
            className="btn"
            disabled={Boolean(progress)}
            onClick={dismissUpdateBanner}
          >
            {t.updateLaterBtn}
          </button>

          {hasDesktopInstaller ? (
            <button
              type="button"
              className="btn btn--primary"
              disabled={Boolean(progress)}
              onClick={handleInstall}
            >
              {t.updateInstallBtn}
            </button>
          ) : (
            updateInfo.releaseUrl && (
              <a
                className="btn btn--primary"
                href={updateInfo.releaseUrl}
                target="_blank"
                rel="noreferrer"
              >
                {t.updateDownloadBtn}
              </a>
            )
          )}
        </div>
      </div>
    </div>
  );
}
