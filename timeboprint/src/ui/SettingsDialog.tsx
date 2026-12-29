import { useEffect, useMemo, useState } from 'react';
import { normalizeName } from '../../shared/date.ts';
import type { TodoistProjectRule } from '../../shared/types.ts';
import { api, type NetworkInfoResponse } from '../api/client';
import {
  DEFAULT_SETTINGS,
  DEFAULT_WATCH_TIMES,
  DEFAULT_WELLBEING,
  TASK_PALETTE_PRESETS,
} from '../constants';
import { createBlock, type Block } from '../core/model';
import { resolveWellbeingSettings } from '../core/wellbeing';
import { inspectLegacyLocalStorage } from '../persistence/legacyImport';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';
import { CompanionPairingCard } from './CompanionPairingCard';
import { ServerUrlInput } from './ServerUrlInput';

export type SettingsTab = 'general' | 'routines' | 'wellbeing' | 'media' | 'integrations' | 'backup';

const minToHHMM = (m: number) =>
  `${String(Math.floor(Math.min(m, 1439) / 60)).padStart(2, '0')}:${String(Math.min(m, 1439) % 60).padStart(2, '0')}`;

const hhmmToMin = (s: string) => {
  const [h, mm] = s.split(':').map(Number);
  return (h || 0) * 60 + (mm || 0);
};

export function SettingsDialog({
  onClose,
  onOpenTvShows,
  onOpenWizard,
  initialTab = 'general',
}: {
  onClose: () => void;
  onOpenTvShows?: () => void;
  onOpenWizard?: () => void;
  initialTab?: SettingsTab;
}) {
  const { lang, t } = useT();
  const doc = usePlanner((s) => s.doc);
  const setRange = usePlanner((s) => s.setRange);
  const setText = usePlanner((s) => s.setText);
  const openDate = usePlanner((s) => s.openDate);
  const settings = usePlanner((s) => s.settings);
  const secretsStatus = usePlanner((s) => s.secretsStatus);
  const calendars = usePlanner((s) => s.calendars);
  const todoistProjects = usePlanner((s) => s.todoistProjects);
  const updateSettings = usePlanner((s) => s.updateSettings);
  const saveSecrets = usePlanner((s) => s.saveSecrets);
  const disconnectGoogle = usePlanner((s) => s.disconnectGoogle);
  const loadCalendarsList = usePlanner((s) => s.loadCalendarsList);
  const syncCalendar = usePlanner((s) => s.syncCalendar);
  const syncTodoist = usePlanner((s) => s.syncTodoist);
  const connectOnAir = usePlanner((s) => s.connectOnAir);
  const updateOnAirUrls = usePlanner((s) => s.updateOnAirUrls);
  const disconnectOnAir = usePlanner((s) => s.disconnectOnAir);
  const syncOnAir = usePlanner((s) => s.syncOnAir);
  const onAirSyncing = usePlanner((s) => s.onAirSyncing);
  const updateInfo = usePlanner((s) => s.updateInfo);
  const checkingUpdate = usePlanner((s) => s.checkingUpdate);
  const checkForUpdate = usePlanner((s) => s.checkForUpdate);
  const saveSkeletonAndRollForward = usePlanner((s) => s.saveSkeletonAndRollForward);
  const applyBootstrapData = usePlanner((s) => s.applyBootstrapData);

  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [googleClientIdDraft, setGoogleClientIdDraft] = useState<string | null>(null);
  const [googleClientSecret, setGoogleClientSecret] = useState('');
  const [todoistTokenInput, setTodoistTokenInput] = useState('');
  const [tmdbKeyInput, setTmdbKeyInput] = useState('');
  const [onAirUrlDraft, setOnAirUrlDraft] = useState<string | null>(null);
  const [onAirRemoteDraft, setOnAirRemoteDraft] = useState<string | null>(null);
  const [onAirUsername, setOnAirUsername] = useState('');
  const [onAirPassword, setOnAirPassword] = useState('');
  const [connectingOnAir, setConnectingOnAir] = useState(false);
  const [savingOnAirUrls, setSavingOnAirUrls] = useState(false);
  const [startHourDraft, setStartHourDraft] = useState<string | null>(null);
  const [endHourDraft, setEndHourDraft] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [savingCreds, setSavingCreds] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<{ percent: number; status: string } | null>(null);
  const [updateInstallErr, setUpdateInstallErr] = useState<string | null>(null);
  const [networkInfo, setNetworkInfo] = useState<NetworkInfoResponse | null>(null);
  const [networkLoading, setNetworkLoading] = useState(true);
  const [networkUnavailable, setNetworkUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getNetworkInfo()
      .then((info) => {
        if (cancelled) return;
        setNetworkInfo(info);
        setNetworkUnavailable(false);
        setNetworkLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setNetworkInfo(null);
        setNetworkUnavailable(true);
        setNetworkLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const webview = window.chrome?.webview;
    if (!webview) return;
    const onMessage = (e: { data: unknown }) => {
      const msg = e.data as { type?: string; payload?: Record<string, unknown> } | null;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'update-progress' && msg.payload) {
        setUpdateProgress({
          percent: Number(msg.payload.percent ?? 0),
          status: String(msg.payload.status ?? ''),
        });
      } else if (msg.type === 'update-result' && msg.payload) {
        if (!msg.payload.started && typeof msg.payload.error === 'string') {
          setUpdateInstallErr(msg.payload.error);
          setUpdateProgress(null);
        }
      }
    };
    webview.addEventListener('message', onMessage);
    return () => webview.removeEventListener('message', onMessage);
  }, []);

  const googleClientId = googleClientIdDraft ?? secretsStatus.googleClientId;
  const onAirServerUrl = onAirUrlDraft ?? secretsStatus.onAirServerUrl ?? '';
  const onAirRemoteUrl = onAirRemoteDraft ?? secretsStatus.onAirRemoteUrl ?? '';
  const startHourVal = startHourDraft ?? (doc ? String(doc.startHour) : '6');
  const endHourVal = endHourDraft ?? (doc ? String(doc.endHour) : '23');

  const legacySnapshot = useMemo(() => inspectLegacyLocalStorage(), []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (secretsStatus.googleConnected && calendars.length === 0) {
      void loadCalendarsList();
    }
  }, [secretsStatus.googleConnected, calendars.length, loadCalendarsList]);

  if (!doc) return null;

  const wellbeing = resolveWellbeingSettings(settings.wellbeing ?? DEFAULT_WELLBEING);
  const patchWellbeing = (patch: Partial<typeof wellbeing>) =>
    void updateSettings({ wellbeing: { ...wellbeing, ...patch } });

  const watchTimes = {
    ...DEFAULT_WATCH_TIMES,
    ...(settings.tvDefaultTimes ?? {}),
  };
  const patchWatchTime = (key: 'morning' | 'afternoon' | 'evening', rawHHMM: string) => {
    const mins = Math.max(0, Math.min(23 * 60 + 45, Math.round(hhmmToMin(rawHHMM) / 15) * 15));
    void updateSettings({
      tvDefaultTimes: { ...watchTimes, [key]: mins },
    });
  };

  const patchRoutine = (i: number, patch: Partial<Block>) =>
    void updateSettings({
      skeleton: settings.skeleton.map((b, j) => (j === i ? { ...b, ...patch } : b)),
    });

  const removeRoutine = (i: number) =>
    void updateSettings({
      skeleton: settings.skeleton.filter((_, j) => j !== i),
    });

  const addRoutine = () =>
    void updateSettings({
      skeleton: [
        ...settings.skeleton,
        createBlock({
          label: 'New routine',
          startMin: doc.startHour * 60,
          endMin: doc.startHour * 60 + 60,
          color: '#f5c443',
          source: 'skeleton',
        }),
      ],
    });

  function commitHourRange(nextStartStr: string, nextEndStr: string) {
    const s = Number(nextStartStr);
    const e = Number(nextEndStr);
    if (!Number.isFinite(s) || !Number.isFinite(e)) return;
    if (nextStartStr.trim() === '' || nextEndStr.trim() === '') return;
    setRange(s, e);
  }

  async function handleSaveGoogleCreds() {
    setSavingCreds(true);
    setStatusMessage(null);
    await saveSecrets({
      googleClientId,
      ...(googleClientSecret.trim() ? { googleClientSecret } : {}),
    });
    setGoogleClientIdDraft(null);
    setGoogleClientSecret('');
    setSavingCreds(false);
    setStatusMessage(t.googleCredsSaved);
  }

  async function handleSaveTodoistToken() {
    if (!todoistTokenInput.trim()) return;
    setSavingCreds(true);
    setStatusMessage(null);
    await saveSecrets({ todoistToken: todoistTokenInput });
    setTodoistTokenInput('');
    setSavingCreds(false);
    setStatusMessage(t.todoistTokenSaved);
  }

  async function handleSaveTmdbKey() {
    if (!tmdbKeyInput.trim()) return;
    setSavingCreds(true);
    setStatusMessage(null);
    await saveSecrets({ tmdbApiKey: tmdbKeyInput });
    setTmdbKeyInput('');
    setSavingCreds(false);
    setStatusMessage(t.tmdbKeySavedMsg);
  }

  function isCalendarHidden(calId: string, summary: string): boolean {
    if (settings.hiddenCalendarIds.includes(calId)) return true;
    const legacy = settings.legacyDeselectedCalendarNames ?? [];
    return legacy.some((n) => normalizeName(n) === normalizeName(summary));
  }

  async function toggleCalendar(calId: string, summary: string, visible: boolean) {
    const next = new Set(settings.hiddenCalendarIds);
    for (const c of calendars) {
      if ((settings.legacyDeselectedCalendarNames ?? []).some((n) => normalizeName(n) === normalizeName(c.summary))) {
        next.add(c.id);
      }
    }
    if (visible) next.delete(calId);
    else next.add(calId);

    await updateSettings({
      hiddenCalendarIds: [...next],
      legacyDeselectedCalendarNames: [],
    });
    if (secretsStatus.googleConnected) {
      void syncCalendar();
    }
    void summary;
  }

  function effectiveProjectRule(projectId: string, projectName: string): TodoistProjectRule {
    const explicit = settings.todoistProjectRules[projectId];
    if (explicit) return explicit;
    const pNorm = normalizeName(projectName);
    if ((settings.legacyExcludedProjectNames ?? []).some((n) => pNorm.includes(normalizeName(n)))) return 'excluded';
    if ((settings.legacyAssignedOnlyProjectNames ?? []).some((n) => pNorm.includes(normalizeName(n)))) return 'assigned_only';
    return 'all';
  }

  async function setProjectRule(projectId: string, rule: TodoistProjectRule) {
    const nextRules: Record<string, TodoistProjectRule> = { ...settings.todoistProjectRules };
    for (const p of todoistProjects) {
      if (!nextRules[p.id]) {
        const eff = effectiveProjectRule(p.id, p.name);
        if (eff !== 'all') nextRules[p.id] = eff;
      }
    }
    if (rule === 'all') delete nextRules[projectId];
    else nextRules[projectId] = rule;

    await updateSettings({
      todoistProjectRules: nextRules,
      legacyExcludedProjectNames: [],
      legacyAssignedOnlyProjectNames: [],
    });
    if (secretsStatus.hasTodoistToken) {
      void syncTodoist();
    }
  }

  async function handleExportBackup() {
    const data = await api.exportBackup();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'timeboprint-backup.json';
    a.click();
  }

  async function handleImportBackup(file: File) {
    const parsed = JSON.parse(await file.text()) as unknown;
    const res = await api.importBackup(parsed);
    applyBootstrapData({ settings: res.settings, secretsStatus });
    await openDate(doc!.date);
    setStatusMessage(t.restoredBackup(res.importedDays));
  }

  async function handleLegacyMigrate() {
    const res = await api.migrateLegacy({
      settings: legacySnapshot.settings,
      days: legacySnapshot.days,
    });
    applyBootstrapData({ settings: res.settings, secretsStatus: res.secretsStatus });
    await openDate(doc!.date);
    if (res.secretsStatus.hasTodoistToken) void syncTodoist();
    if (res.secretsStatus.googleConnected) void syncCalendar();
    setStatusMessage(t.migratedDays(res.importedDays));
  }

  const tabs: Array<{ id: SettingsTab; label: string; dot?: 'ok' | 'warn' }> = [
    { id: 'general', label: t.settingsTabGeneral },
    { id: 'routines', label: t.settingsTabRoutines },
    { id: 'wellbeing', label: t.settingsTabWellbeing },
    ...(!secretsStatus.onAirConnected ? [{ id: 'media' as const, label: t.settingsTabMedia }] : []),
    {
      id: 'integrations',
      label: t.settingsTabIntegrations,
      dot: secretsStatus.googleConnected && secretsStatus.hasTodoistToken ? 'ok' : undefined,
    },
    { id: 'backup', label: t.settingsTabBackup },
  ];
  const effectiveTab: SettingsTab =
    activeTab === 'media' && secretsStatus.onAirConnected ? 'integrations' : activeTab;

  const oauthFields = (
    <>
      <div className="field">
        <label>OAuth Client ID</label>
        <input
          className="input"
          aria-label="Google OAuth client ID"
          value={googleClientId}
          onChange={(e) => setGoogleClientIdDraft(e.target.value)}
          placeholder="xxxx.apps.googleusercontent.com"
        />
      </div>
      <div className="field">
        <label>OAuth Client Secret</label>
        <input
          className="input"
          aria-label="Google OAuth client secret"
          type="password"
          value={googleClientSecret}
          onChange={(e) => setGoogleClientSecret(e.target.value)}
          placeholder={secretsStatus.hasGoogleCredentials ? t.savedReplaceSecret : 'GOCSPX-...'}
        />
        <div className="dialog__hint">
          {t.oauthHintBefore}<code>{secretsStatus.googleRedirectUri}</code>{t.oauthHintAfter}
        </div>
      </div>
      <div className="field field--row">
        <button className="btn btn--sm" disabled={savingCreds} onClick={() => void handleSaveGoogleCreds()}>
          {t.saveCreds}
        </button>
        {secretsStatus.hasGoogleCredentials && (
          <a className="btn btn--primary btn--sm" href="/api/auth/google/start">
            {secretsStatus.googleConnected ? t.reconnectGcalBtn : t.connectGcalBtn}
          </a>
        )}
      </div>
    </>
  );

  return (
    <div
      className="dialog no-print"
      role="dialog"
      aria-modal="true"
      aria-label={t.settingsTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog__card dialog__card--settings">
        <div className="settings-shell__head">
          <h3>{t.settingsTitle}</h3>
          <div className="settings-shell__head-right">
            {statusMessage && <span className="badge badge--ok">{statusMessage}</span>}
            <button
              type="button"
              className="btn btn--icon btn--ghost btn--sm"
              aria-label={t.close}
              onClick={onClose}
            >
              ✕
            </button>
          </div>
        </div>

        <div className="settings-shell__body">
          <nav className="settings-nav" role="tablist" aria-label={t.settingsTitle}>
            {tabs.map((tab) => {
              const on = effectiveTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  className={`settings-nav__item${on ? ' is-on' : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <span>{tab.label}</span>
                  {tab.dot && <span className={`dot dot--${tab.dot}`} aria-hidden="true" />}
                </button>
              );
            })}
          </nav>

          <div className="settings-pane" role="tabpanel">
            {effectiveTab === 'general' && (
              <>
                <div className="settings-card">
                  <div className="settings-card__head">
                    <div className="settings-card__title">{t.updatesHeading}</div>
                    <div className="field--row">
                      {onOpenWizard && (
                        <button type="button" className="btn btn--sm" onClick={onOpenWizard}>
                          {t.wizardRunAgainBtn}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn--sm"
                        disabled={checkingUpdate}
                        onClick={() => void checkForUpdate(true)}
                      >
                        {checkingUpdate ? t.updateCheckingBtn : t.updateCheckBtn}
                      </button>
                    </div>
                  </div>
                  <div className="dialog__hint" style={{ marginTop: 0 }}>
                    {t.updateCurrentVersion(updateInfo?.currentVersion ?? '1.7.0')}
                    {updateInfo && !updateInfo.error && (
                      <>
                        {' · '}
                        {updateInfo.updateAvailable && updateInfo.latestVersion
                          ? t.updateAvailableBanner(updateInfo.latestVersion)
                          : t.updateUpToDate}
                      </>
                    )}
                    {updateInfo?.error && <> · {updateInfo.error}</>}
                  </div>
                  {updateInfo?.updateAvailable && updateInfo.latestVersion && (
                    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {updateProgress && (
                        <div className="update-modal__progress">
                          <div className="update-modal__progress-label">
                            {updateProgress.percent >= 100
                              ? t.updateInstalling
                              : t.updateDownloading(updateProgress.percent)}
                          </div>
                          <div className="update-modal__progress-track">
                            <div
                              className="update-modal__progress-fill"
                              style={{ width: `${Math.min(100, Math.max(4, updateProgress.percent))}%` }}
                            />
                          </div>
                        </div>
                      )}
                      {updateInstallErr && (
                        <div className="dialog__hint" style={{ color: '#b91c1c', marginTop: 0 }}>
                          {updateInstallErr}
                        </div>
                      )}
                      <div className="field--row">
                        {window.timeboDesktop && updateInfo.downloadUrl ? (
                          <button
                            type="button"
                            className="btn btn--primary btn--sm"
                            disabled={Boolean(updateProgress)}
                            onClick={() => {
                              setUpdateInstallErr(null);
                              setUpdateProgress({ percent: 0, status: 'Downloading…' });
                              window.timeboDesktop!.installUpdate({
                                downloadUrl: updateInfo.downloadUrl!,
                                fileName: updateInfo.fileName ?? 'TimeboPrint-Setup-x64.exe',
                                version: updateInfo.latestVersion!,
                              });
                            }}
                          >
                            {t.updateInstallBtn} (v{updateInfo.latestVersion})
                          </button>
                        ) : window.timeboAndroid ? (
                          <button
                            type="button"
                            className="btn btn--primary btn--sm"
                            onClick={() => window.timeboAndroid?.installUpdate()}
                          >
                            {t.updateInstallBtn} (v{updateInfo.latestVersion})
                          </button>
                        ) : (
                          updateInfo.releaseUrl && (
                            <a
                              className="btn btn--primary btn--sm"
                              href={updateInfo.releaseUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {t.updateDownloadBtn} (v{updateInfo.latestVersion})
                            </a>
                          )
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="settings-card">
                  <div className="settings-grid-2">
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>{t.languageHeading}</label>
                      <div className="seg" role="group" aria-label={t.languageLabel}>
                        <button
                          type="button"
                          className={`seg__btn${lang === 'cs' ? ' is-on' : ''}`}
                          aria-pressed={lang === 'cs'}
                          onClick={() => void updateSettings({ language: 'cs' })}
                        >
                          {t.langCzech}
                        </button>
                        <button
                          type="button"
                          className={`seg__btn${lang === 'en' ? ' is-on' : ''}`}
                          aria-pressed={lang === 'en'}
                          onClick={() => void updateSettings({ language: 'en' })}
                        >
                          {t.langEnglish}
                        </button>
                      </div>
                    </div>

                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>{t.themeHeading}</label>
                      <div className="seg" role="group" aria-label={t.themeHeading}>
                        {(['light', 'dark', 'system'] as const).map((mode) => {
                          const currentTheme = settings.theme ?? 'light';
                          const label =
                            mode === 'light' ? t.themeLight : mode === 'dark' ? t.themeDark : t.themeSystem;
                          return (
                            <button
                              key={mode}
                              type="button"
                              className={`seg__btn${currentTheme === mode ? ' is-on' : ''}`}
                              aria-pressed={currentTheme === mode}
                              onClick={() => void updateSettings({ theme: mode })}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <div className="dialog__hint" style={{ marginTop: 6 }}>{t.themePrintWhiteNote}</div>
                </div>

                <div className="settings-card">
                  <div className="settings-card__title">{t.sheetDefaultsHeading}</div>
                  <div className="settings-grid-2">
                    <div className="field">
                      <label>{t.startHour}</label>
                      <input
                        className="input"
                        aria-label={t.startHour}
                        type="number"
                        min={0}
                        max={23}
                        value={startHourVal}
                        onChange={(e) => {
                          setStartHourDraft(e.target.value);
                          commitHourRange(e.target.value, endHourVal);
                        }}
                        onBlur={() => setStartHourDraft(null)}
                      />
                    </div>
                    <div className="field">
                      <label>{t.endHour}</label>
                      <input
                        className="input"
                        aria-label={t.endHour}
                        type="number"
                        min={0}
                        max={23}
                        value={endHourVal}
                        onChange={(e) => {
                          setEndHourDraft(e.target.value);
                          commitHourRange(startHourVal, e.target.value);
                        }}
                        onBlur={() => setEndHourDraft(null)}
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label>{t.sheetTitleLabel}</label>
                    <input
                      className="input"
                      value={doc.title}
                      onChange={(e) => setText({ title: e.target.value })}
                    />
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>{t.quoteLabel}</label>
                    <textarea
                      className="input"
                      rows={2}
                      value={doc.quote}
                      onChange={(e) => setText({ quote: e.target.value })}
                    />
                  </div>
                </div>

                <div className="settings-card">
                  <div className="settings-card__head">
                    <div className="settings-card__title">{t.palettePresetsHeading}</div>
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => void updateSettings({ taskPalette: DEFAULT_SETTINGS.taskPalette })}
                    >
                      {t.restoreDefaultPalette}
                    </button>
                  </div>
                  <div className="palette-grid" aria-label={t.taskAccentPalette}>
                    {TASK_PALETTE_PRESETS.map((preset) => {
                      const active =
                        settings.taskPalette.length === preset.colors.length
                        && settings.taskPalette.every((c, i) => c.toLowerCase() === preset.colors[i].toLowerCase());
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={`palette-card${active ? ' is-on' : ''}`}
                          aria-pressed={active}
                          onClick={() => void updateSettings({ taskPalette: [...preset.colors] })}
                        >
                          <span className="palette-card__name">
                            {lang === 'cs' ? preset.nameCs : preset.nameEn}
                          </span>
                          <span className="palette-card__swatches">
                            {preset.colors.slice(0, 6).map((hex, i) => (
                              <span
                                key={`${preset.id}-${i}`}
                                className="palette-card__dot"
                                style={{ background: hex }}
                              />
                            ))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {effectiveTab === 'routines' && (
              <div className="settings-card">
                <div className="settings-card__title">{t.settingsTabRoutines}</div>
                <div className="dialog__hint" style={{ marginTop: 0, marginBottom: 8 }}>
                  {t.routinesHint}
                </div>
                <div className="routines">
                  {settings.skeleton.map((b, i) => (
                    <div className="routine" key={b.id}>
                      <input
                        className="input routine__label"
                        aria-label={t.routineLabelAria}
                        value={b.label}
                        onChange={(e) => patchRoutine(i, { label: e.target.value })}
                      />
                      <input
                        className="input routine__time"
                        aria-label={t.startOfAria(b.label)}
                        type="time"
                        value={minToHHMM(b.startMin)}
                        onChange={(e) => patchRoutine(i, { startMin: hhmmToMin(e.target.value) })}
                      />
                      <input
                        className="input routine__time"
                        aria-label={t.endOfAria(b.label)}
                        type="time"
                        value={minToHHMM(b.endMin)}
                        onChange={(e) => patchRoutine(i, { endMin: hhmmToMin(e.target.value) })}
                      />
                      <input
                        className="routine__color"
                        aria-label={t.colorOfAria(b.label)}
                        type="color"
                        value={b.color}
                        onChange={(e) => patchRoutine(i, { color: e.target.value })}
                      />
                      <button
                        type="button"
                        className="btn btn--icon btn--ghost"
                        aria-label={t.deleteRoutineAria(b.label)}
                        onClick={() => removeRoutine(i)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
                <div className="field field--row" style={{ marginBottom: 0 }}>
                  <button type="button" className="btn btn--sm" onClick={addRoutine}>
                    {t.addRoutine}
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => void saveSkeletonAndRollForward()}
                  >
                    {t.saveRollForward}
                  </button>
                </div>
              </div>
            )}

            {effectiveTab === 'wellbeing' && (
              <div className="settings-card">
                <div className="settings-card__title">{t.wellbeingHeading}</div>
                <div className="field">
                  <label className="settings-row" style={{ cursor: 'pointer' }}>
                    <span className="settings-row__name">
                      <input
                        type="checkbox"
                        checked={wellbeing.enabled}
                        onChange={(e) => patchWellbeing({ enabled: e.target.checked })}
                      />
                      <span>{t.wellbeingEnabledLabel}</span>
                    </span>
                  </label>
                </div>
                {wellbeing.enabled && (
                  <>
                    <div className="settings-grid-3">
                      <div className="field">
                        <label>{t.wellbeingMaxWorkLabel}</label>
                        <input
                          className="input"
                          aria-label={t.wellbeingMaxWorkLabel}
                          type="number"
                          min={30}
                          max={480}
                          step={15}
                          value={wellbeing.maxWorkStreakMin}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v) && v >= 30) patchWellbeing({ maxWorkStreakMin: v });
                          }}
                        />
                      </div>
                      <div className="field">
                        <label>{t.wellbeingMinBreakLabel}</label>
                        <input
                          className="input"
                          aria-label={t.wellbeingMinBreakLabel}
                          type="number"
                          min={7.5}
                          max={120}
                          step={7.5}
                          value={wellbeing.minBreakMin}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v) && v >= 7.5) patchWellbeing({ minBreakMin: v });
                          }}
                        />
                      </div>
                      <div className="field">
                        <label>{t.wellbeingMaxHungerLabel}</label>
                        <input
                          className="input"
                          aria-label={t.wellbeingMaxHungerLabel}
                          type="number"
                          min={60}
                          max={600}
                          step={15}
                          value={wellbeing.maxHungerGapMin}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v) && v >= 60) patchWellbeing({ maxHungerGapMin: v });
                          }}
                        />
                      </div>
                    </div>
                    <div className="settings-check-stack">
                      <label className="settings-row" style={{ cursor: 'pointer' }}>
                        <span className="settings-row__name">
                          <input
                            type="checkbox"
                            checked={wellbeing.requireAfternoonSnack}
                            onChange={(e) => patchWellbeing({ requireAfternoonSnack: e.target.checked })}
                          />
                          <span>{t.wellbeingAfternoonSnackLabel}</span>
                        </span>
                      </label>
                      <label className="settings-row" style={{ cursor: 'pointer' }}>
                        <span className="settings-row__name">
                          <input
                            type="checkbox"
                            checked={wellbeing.requireEveningSnack}
                            onChange={(e) => patchWellbeing({ requireEveningSnack: e.target.checked })}
                          />
                          <span>{t.wellbeingEveningSnackLabel}</span>
                        </span>
                      </label>
                      <label className="settings-row" style={{ cursor: 'pointer' }}>
                        <span className="settings-row__name">
                          <input
                            type="checkbox"
                            checked={wellbeing.prePrintCheck}
                            onChange={(e) => patchWellbeing({ prePrintCheck: e.target.checked })}
                          />
                          <span>{t.wellbeingPrePrintLabel}</span>
                        </span>
                      </label>
                    </div>
                    <div className="dialog__hint">{t.wellbeingHint}</div>
                  </>
                )}
              </div>
            )}

            {effectiveTab === 'media' && (
              <>
                <div className="settings-card">
                  <div className="settings-card__title">{t.tvDefaultTimesLabel}</div>
                  <div className="dialog__hint" style={{ marginTop: 0, marginBottom: 8 }}>
                    {t.tvDefaultTimesHint}
                  </div>
                  <div className="settings-grid-3">
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>{t.tvTimeMorning}</label>
                      <input
                        className="input"
                        aria-label={`${t.tvDefaultTimesLabel} — ${t.tvTimeMorning}`}
                        type="time"
                        step={900}
                        value={minToHHMM(watchTimes.morning)}
                        onChange={(e) => patchWatchTime('morning', e.target.value)}
                      />
                    </div>
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>{t.tvTimeAfternoon}</label>
                      <input
                        className="input"
                        aria-label={`${t.tvDefaultTimesLabel} — ${t.tvTimeAfternoon}`}
                        type="time"
                        step={900}
                        value={minToHHMM(watchTimes.afternoon)}
                        onChange={(e) => patchWatchTime('afternoon', e.target.value)}
                      />
                    </div>
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>{t.tvTimeEvening}</label>
                      <input
                        className="input"
                        aria-label={`${t.tvDefaultTimesLabel} — ${t.tvTimeEvening}`}
                        type="time"
                        step={900}
                        value={minToHHMM(watchTimes.evening)}
                        onChange={(e) => patchWatchTime('evening', e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className="settings-card">
                  <div className="settings-card__title">{t.tvTitleLangLabel}</div>
                  <div className="seg" role="group" aria-label={t.tvTitleLangLabel}>
                    <button
                      type="button"
                      className={`seg__btn${settings.tvTitleLanguage !== 'cs' ? ' is-on' : ''}`}
                      aria-pressed={settings.tvTitleLanguage !== 'cs'}
                      onClick={() => void updateSettings({ tvTitleLanguage: 'en' })}
                    >
                      {t.tvTitleLangEn}
                    </button>
                    <button
                      type="button"
                      className={`seg__btn${settings.tvTitleLanguage === 'cs' ? ' is-on' : ''}`}
                      aria-pressed={settings.tvTitleLanguage === 'cs'}
                      onClick={() => void updateSettings({ tvTitleLanguage: 'cs' })}
                    >
                      {t.tvTitleLangCs}
                    </button>
                  </div>
                </div>

                <div className="settings-card">
                  <div className="settings-card__head">
                    <div className="settings-card__title">{t.tmdbHeading}</div>
                    {onOpenTvShows && (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          onClose();
                          onOpenTvShows();
                        }}
                      >
                        {t.tvManageFromSettings}
                      </button>
                    )}
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>{t.tmdbKeyLabel}</label>
                    <div className="field field--row" style={{ marginBottom: 0 }}>
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        aria-label={t.tmdbKeyLabel}
                        type="password"
                        value={tmdbKeyInput}
                        onChange={(e) => setTmdbKeyInput(e.target.value)}
                        placeholder={secretsStatus.hasTmdbKey ? t.tmdbKeySavedPlaceholder : t.tmdbKeyPlaceholder}
                      />
                      <button
                        type="button"
                        className="btn btn--sm"
                        disabled={savingCreds || !tmdbKeyInput.trim()}
                        onClick={() => void handleSaveTmdbKey()}
                      >
                        {t.tmdbSaveKey}
                      </button>
                    </div>
                    <div className="dialog__hint">{t.tmdbKeyHint}</div>
                  </div>
                </div>
              </>
            )}

            {effectiveTab === 'integrations' && (
              <>
                <CompanionPairingCard
                  networkInfo={networkInfo}
                  loading={networkLoading}
                  unavailable={networkUnavailable}
                />

                <div className="settings-card">
                  <div className="settings-card__head">
                    <div className="settings-card__title">{t.gcalHeading}</div>
                    <div className="field--row">
                      <span className={`badge ${secretsStatus.googleConnected ? 'badge--ok' : 'badge--warn'}`}>
                        {secretsStatus.googleConnected ? t.connectedStatus : t.notConnectedStatus}
                      </span>
                      {secretsStatus.googleConnected && (
                        <button type="button" className="btn btn--sm" onClick={() => void disconnectGoogle()}>
                          {t.disconnect}
                        </button>
                      )}
                    </div>
                  </div>

                  {secretsStatus.googleConnected ? (
                    <>
                      <div className="field">
                        <label>{t.birthdayCalLabel}</label>
                        <select
                          className="input"
                          aria-label={t.birthdayCalLabel}
                          value={settings.birthdayCalendarId ?? ''}
                          onChange={(e) => {
                            const cal = calendars.find((c) => c.id === e.target.value);
                            void updateSettings({
                              birthdayCalendarId: e.target.value || undefined,
                              ...(cal ? { birthdayCalendarName: cal.summary } : {}),
                            });
                            void syncCalendar();
                          }}
                        >
                          <option value="">{t.autoMatch(settings.birthdayCalendarName)}</option>
                          {calendars.map((c) => (
                            <option key={c.id} value={c.id}>{c.summary}</option>
                          ))}
                        </select>
                      </div>

                      <div className="field">
                        <div className="field field--row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                          <label>{t.visibleCalendars}</label>
                          <button type="button" className="btn btn--sm" onClick={() => void loadCalendarsList()}>
                            {t.refreshList}
                          </button>
                        </div>
                        {calendars.length > 0 && (
                          <div className="settings-list">
                            {calendars.map((cal) => {
                              const visible = !isCalendarHidden(cal.id, cal.summary);
                              return (
                                <label key={cal.id} className="settings-row" style={{ cursor: 'pointer' }}>
                                  <span className="settings-row__name">
                                    <input
                                      type="checkbox"
                                      checked={visible}
                                      onChange={(e) => void toggleCalendar(cal.id, cal.summary, e.target.checked)}
                                    />
                                    <span className="dot" style={{ background: cal.backgroundColor || '#18181b' }} />
                                    <span>{cal.summary}</span>
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <details className="settings-details">
                        <summary>{t.settingsOAuthDetails}</summary>
                        <div className="settings-details__body">{oauthFields}</div>
                      </details>
                    </>
                  ) : (
                    oauthFields
                  )}
                </div>

                <div className="settings-card">
                  <div className="settings-card__head">
                    <div className="settings-card__title">{t.todoistHeading}</div>
                    <span className={`badge ${secretsStatus.hasTodoistToken ? 'badge--ok' : 'badge--warn'}`}>
                      {secretsStatus.hasTodoistToken ? t.connectedStatus : t.notConnectedStatus}
                    </span>
                  </div>

                  <div className="field">
                    <label>{t.todoistTokenLabel}</label>
                    <div className="field field--row" style={{ marginBottom: 0 }}>
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        aria-label={t.todoistTokenLabel}
                        type="password"
                        value={todoistTokenInput}
                        onChange={(e) => setTodoistTokenInput(e.target.value)}
                        placeholder={secretsStatus.hasTodoistToken ? t.tokenSavedPlaceholder : t.pasteTokenPlaceholder}
                      />
                      <button
                        type="button"
                        className="btn btn--sm"
                        disabled={savingCreds || !todoistTokenInput.trim()}
                        onClick={() => void handleSaveTodoistToken()}
                      >
                        {t.saveToken}
                      </button>
                    </div>
                    <div className="dialog__hint">{t.todoistTokenHint}</div>
                  </div>

                  <div className="settings-grid-2">
                    <div className="field">
                      <label>{t.openDoubleClickLabel}</label>
                      <div className="seg" role="group" aria-label={t.openDoubleClickLabel}>
                        <button
                          type="button"
                          className={`seg__btn btn--sm${settings.todoistOpenTarget !== 'web' ? ' is-on' : ''}`}
                          aria-pressed={settings.todoistOpenTarget !== 'web'}
                          onClick={() => void updateSettings({ todoistOpenTarget: 'desktop' })}
                        >
                          {t.desktopApp}
                        </button>
                        <button
                          type="button"
                          className={`seg__btn btn--sm${settings.todoistOpenTarget === 'web' ? ' is-on' : ''}`}
                          aria-pressed={settings.todoistOpenTarget === 'web'}
                          onClick={() => void updateSettings({ todoistOpenTarget: 'web' })}
                        >
                          {t.webBrowser}
                        </button>
                      </div>
                      <div className="dialog__hint">{t.openDoubleClickHint}</div>
                    </div>

                    <div className="field">
                      <label>{t.myTodoistUserId}</label>
                      <input
                        className="input"
                        aria-label={t.myTodoistUserId}
                        value={settings.todoistUserId ?? ''}
                        onChange={(e) => void updateSettings({ todoistUserId: e.target.value })}
                        placeholder={t.autoDetected}
                      />
                      <div className="dialog__hint">
                        {secretsStatus.todoistUserIdDetected
                          ? t.autoDetectedIdNote(secretsStatus.todoistUserIdDetected)
                          : t.autoDetectedOnSyncNote}
                      </div>
                    </div>
                  </div>

                  {todoistProjects.length > 0 && (
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label>{t.projectImportRules}</label>
                      <div className="settings-list">
                        {todoistProjects.map((p) => {
                          const rule = effectiveProjectRule(p.id, p.name);
                          return (
                            <div key={p.id} className="settings-row">
                              <span className="settings-row__name">
                                <span className="dot" style={{ background: p.color }} />
                                <span>{p.name}</span>
                              </span>
                              <select
                                className="input"
                                aria-label={t.ruleForAria(p.name)}
                                value={rule}
                                onChange={(e) => void setProjectRule(p.id, e.target.value as TodoistProjectRule)}
                              >
                                <option value="all">{t.ruleAll}</option>
                                <option value="assigned_only">{t.ruleAssignedOnly}</option>
                                <option value="excluded">{t.ruleExcluded}</option>
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="settings-card">
                  <div className="settings-card__head">
                    <div className="settings-card__title">{t.onAirHeading}</div>
                    <div className="field--row">
                      <span className={`badge ${secretsStatus.onAirConnected ? 'badge--ok' : 'badge--warn'}`}>
                        {secretsStatus.onAirConnected ? t.connectedStatus : t.notConnectedStatus}
                      </span>
                      {secretsStatus.onAirConnected && (
                        <>
                          <button
                            type="button"
                            className="btn btn--sm"
                            disabled={onAirSyncing}
                            onClick={() => void syncOnAir()}
                          >
                            {t.onAirSyncNowBtn}
                          </button>
                          <button
                            type="button"
                            className="btn btn--sm"
                            onClick={async () => {
                              await disconnectOnAir();
                              setStatusMessage(t.onAirDisconnectedToast);
                            }}
                          >
                            {t.disconnect}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="dialog__hint" style={{ marginBottom: 10 }}>
                    {t.onAirHint}
                  </div>

                  {secretsStatus.onAirConnected ? (
                    <>
                      <div className="field">
                        <div style={{ fontSize: '12px', color: 'var(--ink-2)' }}>
                          {t.onAirConnectedAs(
                            secretsStatus.onAirUsername || 'Jellyfin',
                            secretsStatus.onAirServerUrl || secretsStatus.onAirRemoteUrl || '',
                          )}
                        </div>
                      </div>
                      <ServerUrlInput
                        key={`local-${secretsStatus.onAirServerUrl ?? ''}`}
                        label={t.onAirServerUrlLabel}
                        value={onAirServerUrl}
                        onChange={(v) => setOnAirUrlDraft(v)}
                        defaultProtocol="http"
                        defaultPort="8096"
                        hostPlaceholder="192.168.1.10"
                        portPlaceholder="8096"
                      />
                      <ServerUrlInput
                        key={`remote-${secretsStatus.onAirRemoteUrl ?? ''}`}
                        label={t.onAirRemoteUrlLabel}
                        value={onAirRemoteUrl}
                        onChange={(v) => setOnAirRemoteDraft(v)}
                        defaultProtocol="https"
                        defaultPort=""
                        hostPlaceholder="jellyfin.example.ts.net"
                        portPlaceholder="443"
                      />
                      <div className="field field--row">
                        <button
                          type="button"
                          className="btn btn--sm"
                          disabled={savingOnAirUrls || (!onAirServerUrl.trim() && !onAirRemoteUrl.trim())}
                          onClick={async () => {
                            setSavingOnAirUrls(true);
                            const ok = await updateOnAirUrls({
                              serverUrl: onAirServerUrl.trim(),
                              remoteUrl: onAirRemoteUrl.trim(),
                            });
                            setSavingOnAirUrls(false);
                            if (ok) {
                              setOnAirUrlDraft(null);
                              setOnAirRemoteDraft(null);
                              setStatusMessage(t.onAirUrlsSavedToast);
                            }
                          }}
                        >
                          {t.onAirSaveUrlsBtn}
                        </button>
                        <span className="dialog__hint" style={{ marginTop: 0 }}>{t.onAirRemoteHint}</span>
                      </div>
                      <div className="field" style={{ marginBottom: 0, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
                        <label>{t.tvDefaultTimesLabel}</label>
                        <div className="settings-grid-3">
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label>{t.tvTimeMorning}</label>
                            <input
                              className="input"
                              type="time"
                              step={900}
                              aria-label={`${t.tvDefaultTimesLabel} — ${t.tvTimeMorning}`}
                              value={minToHHMM(watchTimes.morning)}
                              onChange={(e) => patchWatchTime('morning', e.target.value)}
                            />
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label>{t.tvTimeAfternoon}</label>
                            <input
                              className="input"
                              type="time"
                              step={900}
                              aria-label={`${t.tvDefaultTimesLabel} — ${t.tvTimeAfternoon}`}
                              value={minToHHMM(watchTimes.afternoon)}
                              onChange={(e) => patchWatchTime('afternoon', e.target.value)}
                            />
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label>{t.tvTimeEvening}</label>
                            <input
                              className="input"
                              type="time"
                              step={900}
                              aria-label={`${t.tvDefaultTimesLabel} — ${t.tvTimeEvening}`}
                              value={minToHHMM(watchTimes.evening)}
                              onChange={(e) => patchWatchTime('evening', e.target.value)}
                            />
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <ServerUrlInput
                        label={t.onAirServerUrlLabel}
                        value={onAirServerUrl}
                        onChange={(v) => setOnAirUrlDraft(v)}
                        defaultProtocol="http"
                        defaultPort="8096"
                        hostPlaceholder="192.168.1.10"
                        portPlaceholder="8096"
                      />
                      <ServerUrlInput
                        label={t.onAirRemoteUrlLabel}
                        value={onAirRemoteUrl}
                        onChange={(v) => setOnAirRemoteDraft(v)}
                        defaultProtocol="https"
                        defaultPort=""
                        hostPlaceholder="jellyfin.example.ts.net"
                        portPlaceholder="443"
                      />
                      <div className="dialog__hint" style={{ marginTop: -4, marginBottom: 8 }}>
                        {t.onAirRemoteHint}
                      </div>
                      <div className="settings-grid-2">
                        <div className="field">
                          <label>{t.onAirUsernameLabel}</label>
                          <input
                            className="input"
                            aria-label={t.onAirUsernameLabel}
                            value={onAirUsername}
                            onChange={(e) => setOnAirUsername(e.target.value)}
                          />
                        </div>
                        <div className="field">
                          <label>{t.onAirPasswordLabel}</label>
                          <input
                            className="input"
                            aria-label={t.onAirPasswordLabel}
                            type="password"
                            value={onAirPassword}
                            onChange={(e) => setOnAirPassword(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="field field--row" style={{ marginBottom: 0 }}>
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          disabled={
                            connectingOnAir
                            || (!onAirServerUrl.trim() && !onAirRemoteUrl.trim())
                            || !onAirUsername.trim()
                          }
                          onClick={async () => {
                            setConnectingOnAir(true);
                            const ok = await connectOnAir({
                              serverUrl: onAirServerUrl.trim(),
                              remoteUrl: onAirRemoteUrl.trim(),
                              username: onAirUsername.trim(),
                              password: onAirPassword,
                            });
                            setConnectingOnAir(false);
                            if (ok) {
                              setOnAirPassword('');
                              setOnAirUrlDraft(null);
                              setOnAirRemoteDraft(null);
                              setStatusMessage(t.onAirConnectedToast);
                            }
                          }}
                        >
                          {connectingOnAir ? t.onAirConnectingBtn : t.onAirConnectBtn}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}

            {effectiveTab === 'backup' && (
              <div className="settings-card">
                <div className="settings-card__title">{t.migrationBackupHeading}</div>
                {(legacySnapshot.hasSettings || legacySnapshot.dayCount > 0) && (
                  <div className="field" style={{ marginBottom: 12 }}>
                    <div className="dialog__hint" style={{ marginBottom: 6 }}>
                      {t.legacyFound(legacySnapshot.dayCount, legacySnapshot.hasSettings)}
                    </div>
                    <div>
                      <button type="button" className="btn btn--primary btn--sm" onClick={() => void handleLegacyMigrate()}>
                        {t.migrateLegacyBtn}
                      </button>
                    </div>
                  </div>
                )}
                <div className="field field--row" style={{ marginBottom: 0 }}>
                  <button type="button" className="btn btn--sm" onClick={() => void handleExportBackup()}>
                    {t.exportBackup}
                  </button>
                  <input
                    aria-label={t.importBackupAria}
                    type="file"
                    accept="application/json"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImportBackup(f);
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="settings-shell__foot">
          <button type="button" className="btn btn--primary btn--sm" onClick={onClose}>
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
}
