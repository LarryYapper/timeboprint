import { useEffect, useState } from 'react';
import { type NetworkInfoResponse } from '../api/client';
import { useT } from '../i18n';
import { QrCodeSvg } from './QrCodeSvg';
import { CheckIcon } from './TaskIcons';

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function CompanionPairingCard({
  networkInfo,
  loading,
  unavailable,
}: {
  networkInfo: NetworkInfoResponse | null;
  loading: boolean;
  unavailable: boolean;
}) {
  const { t } = useT();
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [qrSource, setQrSource] = useState<'lan' | 'tailscale'>('lan');

  useEffect(() => {
    if (!copiedUrl) return;
    const timer = window.setTimeout(() => setCopiedUrl(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedUrl]);

  const lanUrls = networkInfo?.lanUrls ?? [];
  const primaryLanUrl = lanUrls[0] ?? null;
  const tailscaleUrl = networkInfo?.tailscaleUrl ?? null;
  const fallbackUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:5173';

  const hasBothSources = Boolean(primaryLanUrl && tailscaleUrl);
  const activeQrUrl =
    qrSource === 'tailscale' && tailscaleUrl
      ? tailscaleUrl
      : primaryLanUrl ?? tailscaleUrl ?? fallbackUrl;

  const discoveryPort = networkInfo?.discoveryPort ?? 5174;

  async function handleCopy(url: string) {
    const ok = await copyText(url);
    if (ok) setCopiedUrl(url);
  }

  return (
    <div className="settings-card pairing-card">
      <div className="settings-card__head">
        <div className="settings-card__title">{t.companionHeading}</div>
        {networkInfo?.hostname && (
          <span className="badge">{networkInfo.hostname}</span>
        )}
      </div>

      <div className="dialog__hint" style={{ marginTop: 0, marginBottom: 10 }}>
        {t.companionHint}
      </div>

      {loading ? (
        <div className="dialog__hint" style={{ marginTop: 0 }}>{t.companionLoading}</div>
      ) : (
        <div className="pairing-grid">
          <div className="pairing-qr-col">
            <div className="pairing-qr-frame">
              <QrCodeSvg
                value={activeQrUrl}
                size={132}
                label={t.companionQrFor(activeQrUrl)}
                className="pairing-qr-svg"
              />
            </div>
            {hasBothSources && (
              <div className="seg pairing-qr-switch" role="group" aria-label={t.companionHeading}>
                <button
                  type="button"
                  className={`seg__btn btn--sm${qrSource === 'lan' ? ' is-on' : ''}`}
                  aria-pressed={qrSource === 'lan'}
                  onClick={() => setQrSource('lan')}
                >
                  {t.companionQrSourceLan}
                </button>
                <button
                  type="button"
                  className={`seg__btn btn--sm${qrSource === 'tailscale' ? ' is-on' : ''}`}
                  aria-pressed={qrSource === 'tailscale'}
                  onClick={() => setQrSource('tailscale')}
                >
                  {t.companionQrSourceTailscale}
                </button>
              </div>
            )}
            <div className="pairing-qr-hint">{t.companionQrHint}</div>
          </div>

          <div className="pairing-urls-col">
            {networkInfo && !networkInfo.lanAccessEnabled && (
              <div className="pairing-warn" role="status">
                {t.companionLanDisabledWarn}
              </div>
            )}

            {unavailable && (
              <div className="dialog__hint" style={{ marginTop: 0, marginBottom: 6 }}>
                {t.companionUnavailable}
              </div>
            )}

            {lanUrls.length > 0 ? (
              <div className="field" style={{ marginBottom: 8 }}>
                <span className="field__label">{t.companionLanLabel}</span>
                <div className="pairing-url-list">
                  {lanUrls.map((url) => (
                    <div key={url} className="pairing-url-row">
                      <code className="pairing-url-code">{url}</code>
                      <button
                        type="button"
                        className={`btn btn--sm pairing-copy-btn${copiedUrl === url ? ' btn--copied' : ''}`}
                        onClick={() => void handleCopy(url)}
                      >
                        {copiedUrl === url ? <><CheckIcon /> {t.companionCopiedBtn}</> : t.companionCopyBtn}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : !tailscaleUrl ? (
              <div className="field" style={{ marginBottom: 8 }}>
                <span className="field__label">{t.companionFallbackLabel}</span>
                <div className="pairing-url-row">
                  <code className="pairing-url-code">{fallbackUrl}</code>
                  <button
                    type="button"
                    className={`btn btn--sm pairing-copy-btn${copiedUrl === fallbackUrl ? ' btn--copied' : ''}`}
                    onClick={() => void handleCopy(fallbackUrl)}
                  >
                    {copiedUrl === fallbackUrl ? <><CheckIcon /> {t.companionCopiedBtn}</> : t.companionCopyBtn}
                  </button>
                </div>
              </div>
            ) : null}

            {tailscaleUrl && (
              <div className="field" style={{ marginBottom: 8 }}>
                <span className="field__label">{t.companionTailscaleLabel}</span>
                <div className="pairing-url-row">
                  <code className="pairing-url-code">{tailscaleUrl}</code>
                  <button
                    type="button"
                    className={`btn btn--sm pairing-copy-btn${copiedUrl === tailscaleUrl ? ' btn--copied' : ''}`}
                    onClick={() => void handleCopy(tailscaleUrl)}
                  >
                    {copiedUrl === tailscaleUrl ? <><CheckIcon /> {t.companionCopiedBtn}</> : t.companionCopyBtn}
                  </button>
                </div>
              </div>
            )}

            <div className="pairing-tv-note">
              <div className="pairing-tv-note__title">{t.companionTvNoteTitle}</div>
              <div className="pairing-tv-note__desc">{t.companionTvNoteDesc(discoveryPort)}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
