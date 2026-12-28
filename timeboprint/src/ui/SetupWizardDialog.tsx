import { useState } from 'react';
import { DEFAULT_WELLBEING } from '../constants';
import { resolveWellbeingSettings } from '../core/wellbeing';
import { useT } from '../i18n';
import { usePlanner } from '../store/usePlanner';

export function SetupWizardDialog({
  onClose,
  onOpenSettings,
}: {
  onClose: () => void;
  onOpenSettings: () => void;
}) {
  const { lang, t } = useT();
  const doc = usePlanner((s) => s.doc);
  const settings = usePlanner((s) => s.settings);
  const secretsStatus = usePlanner((s) => s.secretsStatus);
  const updateSettings = usePlanner((s) => s.updateSettings);
  const setRange = usePlanner((s) => s.setRange);
  const saveSecrets = usePlanner((s) => s.saveSecrets);
  const connectOnAir = usePlanner((s) => s.connectOnAir);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [startHour, setStartHour] = useState(String(doc?.startHour ?? settings.defaultStartHour));
  const [endHour, setEndHour] = useState(String(doc?.endHour ?? settings.defaultEndHour));
  const [todoistToken, setTodoistToken] = useState('');
  const [savingTodoist, setSavingTodoist] = useState(false);

  const [onAirLocal, setOnAirLocal] = useState(secretsStatus.onAirServerUrl ?? '');
  const [onAirRemote, setOnAirRemote] = useState(secretsStatus.onAirRemoteUrl ?? '');
  const [onAirUser, setOnAirUser] = useState(secretsStatus.onAirUsername ?? '');
  const [onAirPass, setOnAirPass] = useState('');
  const [connectingOnAir, setConnectingOnAir] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const wellbeing = resolveWellbeingSettings(settings.wellbeing ?? DEFAULT_WELLBEING);

  const applyHours = () => {
    const s = Number.parseInt(startHour, 10);
    const e = Number.parseInt(endHour, 10);
    if (Number.isInteger(s) && Number.isInteger(e) && s >= 0 && s <= 23 && e >= s && e <= 23) {
      setRange(s, e);
      void updateSettings({ defaultStartHour: s, defaultEndHour: e });
    }
  };

  const finishWizard = async () => {
    applyHours();
    await updateSettings({ setupCompleted: true });
    onClose();
  };

  const handleSaveTodoist = async () => {
    if (!todoistToken.trim()) return;
    setSavingTodoist(true);
    setFeedback(null);
    await saveSecrets({ todoistToken: todoistToken.trim() });
    setTodoistToken('');
    setSavingTodoist(false);
    setFeedback(t.todoistTokenSaved);
  };

  const handleConnectOnAir = async () => {
    if (!onAirLocal.trim() && !onAirRemote.trim()) return;
    setConnectingOnAir(true);
    setFeedback(null);
    const ok = await connectOnAir({
      serverUrl: onAirLocal.trim(),
      remoteUrl: onAirRemote.trim(),
      username: onAirUser.trim(),
      password: onAirPass,
    });
    setConnectingOnAir(false);
    if (ok) {
      setOnAirPass('');
      setFeedback(t.onAirConnectedToast);
    }
  };

  return (
    <div className="dialog no-print" role="dialog" aria-modal="true" aria-label={t.wizardTitle}>
      <div className="dialog__card wizard-card">
        <div className="wizard__head">
          <div>
            <div className="wizard__step-badge">{t.wizardStepOf(step, 3)}</div>
            <h3 style={{ margin: '2px 0 0' }}>{t.wizardTitle}</h3>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => void finishWizard()}
          >
            {t.wizardSkipBtn}
          </button>
        </div>

        <div className="wizard__stepper" aria-hidden="true">
          {[t.wizardStepBasics, t.wizardStepIntegrations, t.wizardStepRoutines].map((label, i) => (
            <div key={label} className={`wizard__stepper-item${step === i + 1 ? ' is-active' : step > i + 1 ? ' is-done' : ''}`}>
              <span className="wizard__stepper-num">{i + 1}</span>
              <span>{label}</span>
            </div>
          ))}
        </div>

        <div className="wizard__body">
          {step === 1 && (
            <>
              <p className="wizard__lead">{t.wizardWelcomeDesc}</p>

              <div className="settings-card">
                <div className="settings-card__title">{t.languageHeading}</div>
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

              <div className="settings-card" style={{ marginBottom: 0 }}>
                <div className="settings-card__title">{t.sheetDefaultsHeading}</div>
                <div className="settings-grid-2">
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>{t.startHour}</label>
                    <input
                      className="input"
                      aria-label={t.startHour}
                      type="number"
                      min={0}
                      max={23}
                      value={startHour}
                      onChange={(e) => setStartHour(e.target.value)}
                    />
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>{t.endHour}</label>
                    <input
                      className="input"
                      aria-label={t.endHour}
                      type="number"
                      min={0}
                      max={23}
                      value={endHour}
                      onChange={(e) => setEndHour(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              {feedback && (
                <div className="badge badge--ok" style={{ marginBottom: 10 }}>
                  {feedback}
                </div>
              )}

              <div className="settings-card">
                <div className="settings-card__head">
                  <div className="settings-card__title">{t.todoistHeading}</div>
                  <span className={`badge ${secretsStatus.hasTodoistToken ? 'badge--ok' : 'badge--warn'}`}>
                    {secretsStatus.hasTodoistToken ? t.connectedStatus : t.notConnectedStatus}
                  </span>
                </div>
                <div className="field field--row" style={{ marginBottom: 0 }}>
                  <input
                    className="input"
                    style={{ flex: 1 }}
                    type="password"
                    aria-label={t.todoistTokenLabel}
                    value={todoistToken}
                    onChange={(e) => setTodoistToken(e.target.value)}
                    placeholder={secretsStatus.hasTodoistToken ? t.tokenSavedPlaceholder : t.pasteTokenPlaceholder}
                  />
                  <button
                    type="button"
                    className="btn btn--sm"
                    disabled={savingTodoist || !todoistToken.trim()}
                    onClick={() => void handleSaveTodoist()}
                  >
                    {t.saveToken}
                  </button>
                </div>
              </div>

              <div className="settings-card">
                <div className="settings-card__head">
                  <div className="settings-card__title">{t.onAirHeading}</div>
                  <span className={`badge ${secretsStatus.onAirConnected ? 'badge--ok' : 'badge--warn'}`}>
                    {secretsStatus.onAirConnected ? t.connectedStatus : t.notConnectedStatus}
                  </span>
                </div>
                {secretsStatus.onAirConnected ? (
                  <div className="dialog__hint">
                    {t.onAirConnectedAs(
                      secretsStatus.onAirUsername || 'Jellyfin',
                      secretsStatus.onAirServerUrl || secretsStatus.onAirRemoteUrl || '',
                    )}
                  </div>
                ) : (
                  <>
                    <div className="settings-grid-2">
                      <div className="field">
                        <label>{t.onAirServerUrlLabel}</label>
                        <input
                          className="input"
                          aria-label={t.onAirServerUrlLabel}
                          value={onAirLocal}
                          onChange={(e) => setOnAirLocal(e.target.value)}
                          placeholder={t.onAirServerUrlPlaceholder}
                        />
                      </div>
                      <div className="field">
                        <label>{t.onAirRemoteUrlLabel}</label>
                        <input
                          className="input"
                          aria-label={t.onAirRemoteUrlLabel}
                          value={onAirRemote}
                          onChange={(e) => setOnAirRemote(e.target.value)}
                          placeholder={t.onAirRemoteUrlPlaceholder}
                        />
                      </div>
                    </div>
                    <div className="settings-grid-2">
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label>{t.onAirUsernameLabel}</label>
                        <input
                          className="input"
                          aria-label={t.onAirUsernameLabel}
                          value={onAirUser}
                          onChange={(e) => setOnAirUser(e.target.value)}
                        />
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label>{t.onAirPasswordLabel}</label>
                        <input
                          className="input"
                          aria-label={t.onAirPasswordLabel}
                          type="password"
                          value={onAirPass}
                          onChange={(e) => setOnAirPass(e.target.value)}
                        />
                      </div>
                    </div>
                    <div style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="btn btn--sm"
                        disabled={connectingOnAir || (!onAirLocal.trim() && !onAirRemote.trim()) || !onAirUser.trim()}
                        onClick={() => void handleConnectOnAir()}
                      >
                        {connectingOnAir ? t.onAirConnectingBtn : t.onAirConnectBtn}
                      </button>
                    </div>
                  </>
                )}
              </div>

              <div className="settings-card" style={{ marginBottom: 0 }}>
                <div className="settings-card__head">
                  <div className="settings-card__title">{t.gcalHeading}</div>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => {
                      void updateSettings({ setupCompleted: true });
                      onClose();
                      onOpenSettings();
                    }}
                  >
                    {t.settingsTitle}
                  </button>
                </div>
                <div className="dialog__hint">{t.wizardGcalHint}</div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className="settings-card">
                <div className="settings-card__title">{t.wellbeingHeading}</div>
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={wellbeing.enabled}
                    onChange={(e) =>
                      void updateSettings({ wellbeing: { ...wellbeing, enabled: e.target.checked } })
                    }
                  />
                  <span>{t.wellbeingEnabledLabel}</span>
                </label>
                <div className="dialog__hint" style={{ marginTop: 6 }}>{t.wellbeingHint}</div>
              </div>

              <div className="settings-card" style={{ marginBottom: 0 }}>
                <div className="settings-card__title">{t.settingsTabRoutines}</div>
                <div className="dialog__hint">{t.wizardRoutinesDesc(settings.skeleton.length)}</div>
              </div>
            </>
          )}
        </div>

        <div className="wizard__foot">
          {step > 1 ? (
            <button type="button" className="btn" onClick={() => setStep((s) => (s === 3 ? 2 : 1))}>
              {t.wizardBackBtn}
            </button>
          ) : (
            <span />
          )}

          {step < 3 ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                if (step === 1) applyHours();
                setStep((s) => (s === 1 ? 2 : 3));
              }}
            >
              {t.wizardNextBtn}
            </button>
          ) : (
            <button type="button" className="btn btn--primary" onClick={() => void finishWizard()}>
              {t.wizardFinishBtn}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
