import { useState } from 'react';

interface ParsedServerUrl {
  protocol: 'http' | 'https';
  host: string;
  port: string;
}

function parseServerUrlParts(
  raw: string | undefined,
  defaults: { protocol: 'http' | 'https'; port: string },
): ParsedServerUrl {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return { protocol: defaults.protocol, host: '', port: defaults.port };
  }
  try {
    const u = new URL(trimmed.includes('://') ? trimmed : `${defaults.protocol}://${trimmed}`);
    const protocol: 'http' | 'https' = u.protocol === 'https:' ? 'https' : 'http';
    const pathSuffix = u.pathname && u.pathname !== '/' ? u.pathname.replace(/\/+$/, '') : '';
    return {
      protocol,
      host: `${u.hostname}${pathSuffix}`,
      port: u.port || '',
    };
  } catch {
    return { protocol: defaults.protocol, host: trimmed, port: defaults.port };
  }
}

function composeServerUrl(parts: ParsedServerUrl): string {
  const host = parts.host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (!host) return '';
  const port = parts.port.trim().replace(/[^0-9]/g, '');
  const omitPort =
    !port
    || (parts.protocol === 'http' && port === '80')
    || (parts.protocol === 'https' && port === '443');
  if (omitPort) return `${parts.protocol}://${host}`;
  // Insert port before any subpath
  const slashIdx = host.indexOf('/');
  if (slashIdx >= 0) {
    return `${parts.protocol}://${host.slice(0, slashIdx)}:${port}${host.slice(slashIdx)}`;
  }
  return `${parts.protocol}://${host}:${port}`;
}

export function ServerUrlInput({
  label,
  value,
  onChange,
  defaultProtocol = 'http',
  defaultPort = '8096',
  hostPlaceholder = '192.168.1.10',
  portPlaceholder = '8096',
}: {
  label: string;
  value: string;
  onChange: (nextUrl: string) => void;
  defaultProtocol?: 'http' | 'https';
  defaultPort?: string;
  hostPlaceholder?: string;
  portPlaceholder?: string;
}) {
  const initial = parseServerUrlParts(value, { protocol: defaultProtocol, port: defaultPort });
  const [protocol, setProtocol] = useState<'http' | 'https'>(initial.protocol);
  const [host, setHost] = useState<string>(initial.host);
  const [port, setPort] = useState<string>(initial.port);

  const emit = (next: ParsedServerUrl) => {
    setProtocol(next.protocol);
    setHost(next.host);
    setPort(next.port);
    onChange(composeServerUrl(next));
  };

  const handleHostChange = (rawInput: string) => {
    // If user pastes a full URL like "https://jellyfin.my.domain:8920", auto-split it!
    if (/^https?:\/\//i.test(rawInput.trim())) {
      const parsed = parseServerUrlParts(rawInput, { protocol, port });
      emit(parsed);
      return;
    }
    emit({ protocol, host: rawInput, port });
  };

  return (
    <div className="field">
      <label>{label}</label>
      <div className="url-picker">
        <div className="seg url-picker__proto" role="group" aria-label={`${label} protocol`}>
          <button
            type="button"
            className={`seg__btn btn--sm${protocol === 'http' ? ' is-on' : ''}`}
            aria-pressed={protocol === 'http'}
            onClick={() => emit({ protocol: 'http', host, port })}
          >
            http
          </button>
          <button
            type="button"
            className={`seg__btn btn--sm${protocol === 'https' ? ' is-on' : ''}`}
            aria-pressed={protocol === 'https'}
            onClick={() => emit({ protocol: 'https', host, port: port === '8096' && !host ? '' : port })}
          >
            https
          </button>
        </div>
        <input
          className="input url-picker__host"
          aria-label={label}
          value={host}
          onChange={(e) => handleHostChange(e.target.value)}
          placeholder={hostPlaceholder}
        />
        <span className="url-picker__colon" aria-hidden="true">:</span>
        <input
          className="input url-picker__port"
          aria-label={`${label} port`}
          inputMode="numeric"
          value={port}
          onChange={(e) => emit({ protocol, host, port: e.target.value.replace(/[^0-9]/g, '').slice(0, 5) })}
          placeholder={portPlaceholder}
        />
      </div>
    </div>
  );
}
