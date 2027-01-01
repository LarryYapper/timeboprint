using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using TimeboPrint.Desktop.Services;

namespace TimeboPrint.Desktop;

public sealed class MainForm : Form
{
    private readonly WebView2 _webView;
    private readonly Label _statusLabel;
    private readonly UpdateService _updateService = new();
    private readonly FirewallService _firewallService = new();
    private readonly string _windowStatePath;
    private Process? _serverProcess;
    private int _serverPort = 5173;
    private bool _exiting;
    private bool _isFullScreen;
    private FormBorderStyle _prevBorderStyle = FormBorderStyle.Sizable;
    private FormWindowState _prevWindowState = FormWindowState.Normal;
    private Rectangle _prevBounds;

    private sealed record WindowStateDto(int Left, int Top, int Width, int Height, bool Maximized);

    public MainForm()
    {
        Text = "TimeboPrint";
        Width = 1280;
        Height = 840;
        MinimumSize = new Size(960, 600);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(20, 19, 17);

        _windowStatePath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "TimeboPrint",
            "window-state.json");
        RestoreWindowBounds();

        var iconPath = Path.Combine(AppContext.BaseDirectory, "Assets", "timeboprint.ico");
        if (File.Exists(iconPath))
        {
            Icon = new Icon(iconPath);
        }

        _statusLabel = new Label
        {
            Text = "Starting TimeboPrint…",
            Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleCenter,
            Font = new Font("Segoe UI", 11f, FontStyle.Regular),
            ForeColor = Color.FromArgb(24, 24, 27),
            BackColor = Color.FromArgb(244, 244, 245),
        };

        _webView = new WebView2
        {
            Dock = DockStyle.Fill,
            Visible = false,
            DefaultBackgroundColor = Color.FromArgb(244, 244, 245),
        };

        Controls.Add(_webView);
        Controls.Add(_statusLabel);

        Shown += async (_, _) => await InitializeAsync();
        FormClosing += (_, _) =>
        {
            SaveWindowBounds();
            StopServer();
        };
    }

    private void RestoreWindowBounds()
    {
        try
        {
            if (!File.Exists(_windowStatePath)) return;
            var state = JsonSerializer.Deserialize<WindowStateDto>(File.ReadAllText(_windowStatePath));
            if (state is null || state.Width < MinimumSize.Width || state.Height < MinimumSize.Height) return;

            var bounds = new Rectangle(state.Left, state.Top, state.Width, state.Height);
            var onAnyScreen = Screen.AllScreens.Any(s => s.WorkingArea.IntersectsWith(bounds));
            if (onAnyScreen)
            {
                StartPosition = FormStartPosition.Manual;
                Bounds = bounds;
            }
            if (state.Maximized)
            {
                WindowState = FormWindowState.Maximized;
            }
        }
        catch
        {
            // Ignore corrupt/unreadable window-state.json
        }
    }

    private void SaveWindowBounds()
    {
        try
        {
            var isMax = _isFullScreen
                ? _prevWindowState == FormWindowState.Maximized
                : WindowState == FormWindowState.Maximized;
            var rect = _isFullScreen
                ? _prevBounds
                : (isMax ? RestoreBounds : Bounds);
            if (rect.Width < MinimumSize.Width || rect.Height < MinimumSize.Height) return;
            var dir = Path.GetDirectoryName(_windowStatePath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            var dto = new WindowStateDto(rect.Left, rect.Top, rect.Width, rect.Height, isMax);
            File.WriteAllText(_windowStatePath, JsonSerializer.Serialize(dto));
        }
        catch
        {
            // Best-effort persistence
        }
    }

    private void SetFullScreen(bool enable)
    {
        if (InvokeRequired)
        {
            BeginInvoke(() => SetFullScreen(enable));
            return;
        }
        if (_isFullScreen == enable)
        {
            PostToWeb("fullscreen-change", new { isFullscreen = _isFullScreen });
            return;
        }
        if (enable)
        {
            _prevBorderStyle = FormBorderStyle;
            _prevWindowState = WindowState;
            _prevBounds = WindowState == FormWindowState.Maximized ? RestoreBounds : Bounds;
            _isFullScreen = true;
            SuspendLayout();
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            WindowState = FormWindowState.Maximized;
            ResumeLayout(true);
        }
        else
        {
            _isFullScreen = false;
            SuspendLayout();
            FormBorderStyle = _prevBorderStyle;
            WindowState = _prevWindowState;
            if (_prevWindowState == FormWindowState.Normal && _prevBounds.Width >= MinimumSize.Width)
            {
                Bounds = _prevBounds;
            }
            ResumeLayout(true);
        }
        PostToWeb("fullscreen-change", new { isFullscreen = _isFullScreen });
    }

    private void OnContainsFullScreenElementChanged(object? sender, object e)
    {
        if (_webView.CoreWebView2 is null) return;
        SetFullScreen(_webView.CoreWebView2.ContainsFullScreenElement);
    }

    private async Task InitializeAsync()
    {
        try
        {
            var baseUrl = await EnsureServerAsync();
            var userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "TimeboPrint",
                "WebView2");
            Directory.CreateDirectory(userDataDir);

            var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
            await _webView.EnsureCoreWebView2Async(env);

            _webView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
            _webView.CoreWebView2.Settings.AreDevToolsEnabled = true;
            _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;

            _webView.CoreWebView2.NewWindowRequested += OnNewWindowRequested;
            _webView.CoreWebView2.NavigationStarting += OnNavigationStarting;
            _webView.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
            _webView.CoreWebView2.ContainsFullScreenElementChanged += OnContainsFullScreenElementChanged;

            var bridgeScript = $$"""
                window.timeboDesktop = {
                  platform: 'windows',
                  version: '{{UpdateService.GetCurrentAppVersion()}}',
                  installUpdate: function(payload) {
                    window.chrome.webview.postMessage({ type: 'install-update', payload: payload });
                  },
                  checkFirewall: function() {
                    window.chrome.webview.postMessage({ type: 'check-firewall' });
                  },
                  allowFirewall: function() {
                    window.chrome.webview.postMessage({ type: 'allow-firewall' });
                  },
                  setFullscreen: function(enable) {
                    window.chrome.webview.postMessage({ type: 'set-fullscreen', payload: { enable: Boolean(enable) } });
                  },
                  toggleFullscreen: function() {
                    window.chrome.webview.postMessage({ type: 'toggle-fullscreen' });
                  }
                };
                """;
            await _webView.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(bridgeScript);

            _webView.Source = new Uri(baseUrl);
            _webView.Visible = true;
            _statusLabel.Visible = false;
        }
        catch (Exception ex)
        {
            _statusLabel.Text = $"Could not start TimeboPrint:\n{ex.Message}";
        }
    }

    private void OnNewWindowRequested(object? sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        if (ShouldOpenExternally(e.Uri))
        {
            e.Handled = true;
            OpenExternal(e.Uri);
        }
    }

    private void OnNavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (ShouldOpenExternally(e.Uri))
        {
            e.Cancel = true;
            OpenExternal(e.Uri);
        }
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var root = doc.RootElement;
            if (!root.TryGetProperty("type", out var typeProp))
            {
                return;
            }
            var msgType = typeProp.GetString();

            if (msgType == "set-fullscreen")
            {
                var enable = root.TryGetProperty("payload", out var fsPayload)
                    && fsPayload.TryGetProperty("enable", out var enableProp)
                    && enableProp.ValueKind == JsonValueKind.True;
                SetFullScreen(enable);
                return;
            }

            if (msgType == "toggle-fullscreen")
            {
                SetFullScreen(!_isFullScreen);
                return;
            }

            if (msgType == "check-firewall")
            {
                _ = Task.Run(async () =>
                {
                    var status = await _firewallService.CheckStatusAsync(_serverPort);
                    PostToWeb("firewall-status", status);
                });
                return;
            }

            if (msgType == "allow-firewall")
            {
                _ = Task.Run(async () =>
                {
                    var status = await _firewallService.AllowAsync(_serverPort);
                    PostToWeb("firewall-status", status);
                });
                return;
            }

            if (msgType != "install-update")
            {
                return;
            }
            if (!root.TryGetProperty("payload", out var payloadEl)) return;
            var req = JsonSerializer.Deserialize<UpdateDownloadRequestDto>(payloadEl.GetRawText());
            if (req is null) return;

            _ = Task.Run(async () =>
            {
                var (result, shouldClose) = await _updateService.DownloadAndLaunchAsync(
                    req,
                    progress => PostToWeb("update-progress", progress));
                PostToWeb("update-result", result);
                if (shouldClose)
                {
                    await Task.Delay(350);
                    BeginInvoke(() =>
                    {
                        StopServer();
                        Application.Exit();
                    });
                }
            });
        }
        catch
        {
            // Ignore malformed bridge messages
        }
    }

    private void PostToWeb(string type, object payload)
    {
        if (IsDisposed || _webView.IsDisposed) return;
        var json = JsonSerializer.Serialize(new { type, payload });
        BeginInvoke(() =>
        {
            if (!IsDisposed && _webView.CoreWebView2 is not null)
            {
                _webView.CoreWebView2.PostWebMessageAsJson(json);
            }
        });
    }

    private bool ShouldOpenExternally(string? rawUri)
    {
        if (string.IsNullOrWhiteSpace(rawUri)) return false;
        if (!Uri.TryCreate(rawUri, UriKind.Absolute, out var uri)) return false;

        // Allow local companion server & Google OAuth flow inside WebView2
        if (uri.Scheme is "http" or "https")
        {
            if (uri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase)
                || uri.Host.Equals("127.0.0.1", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
            if (uri.Host.EndsWith("accounts.google.com", StringComparison.OrdinalIgnoreCase)
                || uri.Host.EndsWith("google.com", StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }
            return true;
        }

        // Custom protocol handlers such as todoist://
        return uri.Scheme is not ("about" or "blob" or "data");
    }

    private static void OpenExternal(string uri)
    {
        try
        {
            Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true });
        }
        catch
        {
            // Ignore shell launch errors for unregistered custom schemes
        }
    }

    private async Task<string> EnsureServerAsync()
    {
        // Always start and own our bundled companion server (prefer 5173 for Google OAuth redirect parity)
        _serverPort = IsPortAvailable(5173) ? 5173 : GetFreeTcpPort();
        var baseDir = AppContext.BaseDirectory;
        var bundledNode = Path.Combine(baseDir, "runtime", "node.exe");
        var nodeExe = File.Exists(bundledNode) ? bundledNode : "node";

        var appDir = Path.Combine(baseDir, "app");
        if (!Directory.Exists(appDir))
        {
            // Dev fallback when launched directly from bin/
            var devCandidate = Path.GetFullPath(Path.Combine(baseDir, "..", "..", "..", "..", "..", "..", "timeboprint"));
            if (Directory.Exists(devCandidate))
            {
                appDir = devCandidate;
            }
        }

        var serverEntry = Path.Combine(appDir, "server", "index.ts");
        if (!File.Exists(serverEntry))
        {
            throw new FileNotFoundException($"TimeboPrint server entry not found at {serverEntry}");
        }

        var dataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "TimeboPrint",
            "data");
        Directory.CreateDirectory(dataDir);

        var psi = new ProcessStartInfo
        {
            FileName = nodeExe,
            Arguments = $"\"{serverEntry}\"",
            WorkingDirectory = appDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        psi.Environment["PORT"] = _serverPort.ToString();
        psi.Environment["HOST"] = "0.0.0.0";
        psi.Environment["TIMEBOPRINT_LAN_ACCESS"] = "1";
        psi.Environment["TIMEBOPRINT_DATA_DIR"] = dataDir;
        psi.Environment["TIMEBOPRINT_APP_VERSION"] = UpdateService.GetCurrentAppVersion();

        _serverProcess = Process.Start(psi)
            ?? throw new InvalidOperationException("Failed to start TimeboPrint local server process.");

        // Keep WebView2 on http://localhost:{port} so Google OAuth redirect URIs continue
        // matching http://localhost:5173/api/auth/google/callback while Phone & TV connect over LAN/Tailscale.
        var baseUrl = $"http://localhost:{_serverPort}";
        var healthUrl = $"http://127.0.0.1:{_serverPort}/api/health";
        var deadline = DateTime.UtcNow.AddSeconds(15);

        while (DateTime.UtcNow < deadline)
        {
            if (_serverProcess.HasExited)
            {
                var err = await _serverProcess.StandardError.ReadToEndAsync();
                throw new InvalidOperationException(
                    $"Server exited early (code {_serverProcess.ExitCode}): {err}");
            }
            if (await IsHealthyAsync(healthUrl))
            {
                return baseUrl;
            }
            await Task.Delay(150);
        }

        throw new TimeoutException("Timed out waiting for TimeboPrint local server to become ready.");
    }

    private static async Task<bool> IsHealthyAsync(string url)
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromMilliseconds(500) };
            using var res = await client.GetAsync(url);
            return res.IsSuccessStatusCode;
        }
        catch
        {
            return false;
        }
    }

    private static bool IsPortAvailable(int port)
    {
        try
        {
            using var listener = new TcpListener(IPAddress.Any, port);
            listener.Start();
            listener.Stop();
            return true;
        }
        catch
        {
            return false;
        }
    }

    private static int GetFreeTcpPort()
    {
        using var listener = new TcpListener(IPAddress.Any, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }

    private void StopServer()
    {
        if (_exiting) return;
        _exiting = true;
        try
        {
            if (_serverProcess is { HasExited: false })
            {
                _serverProcess.Kill(entireProcessTree: true);
                _serverProcess.WaitForExit(3000);
            }
        }
        catch
        {
            // Best-effort cleanup
        }
        finally
        {
            _serverProcess?.Dispose();
            _serverProcess = null;
            _updateService.Dispose();
        }
    }
}
