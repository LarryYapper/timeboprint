using System.Diagnostics;
using System.Reflection;
using System.Text.Json.Serialization;

namespace TimeboPrint.Desktop.Services;

public sealed record UpdateDownloadRequestDto(
    [property: JsonPropertyName("downloadUrl")] string DownloadUrl,
    [property: JsonPropertyName("fileName")] string FileName,
    [property: JsonPropertyName("version")] string Version);

public sealed record UpdateDownloadProgressDto(
    [property: JsonPropertyName("percent")] int Percent,
    [property: JsonPropertyName("status")] string Status);

public sealed record UpdateDownloadResultDto(
    [property: JsonPropertyName("started")] bool Started,
    [property: JsonPropertyName("error")] string? Error = null);

/// <summary>
/// Secure in-app GitHub Release update downloader &amp; silent Inno Setup installer,
/// modeled on On Air's UpdateService.
/// </summary>
public sealed class UpdateService : IDisposable
{
    public const string SilentInstallerArguments = "/SILENT /CLOSEAPPLICATIONS /RESTARTAPPLICATIONS";

    private static readonly HashSet<string> AllowedHosts = new(StringComparer.OrdinalIgnoreCase)
    {
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
    };

    private readonly HttpClient _httpClient;
    private readonly string _updatesDir;
    private int _inProgress;

    public UpdateService()
    {
        _httpClient = new HttpClient { Timeout = TimeSpan.FromMinutes(15) };
        _httpClient.DefaultRequestHeaders.UserAgent.ParseAdd($"TimeboPrint-Desktop/{GetCurrentAppVersion()}");
        _updatesDir = Path.Combine(Path.GetTempPath(), "TimeboPrint-Updates");
    }

    public static string GetCurrentAppVersion()
    {
        var asm = typeof(UpdateService).Assembly;
        var raw = asm.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion
            ?? asm.GetCustomAttribute<AssemblyFileVersionAttribute>()?.Version
            ?? asm.GetName().Version?.ToString()
            ?? "1.0.0";
        var plus = raw.IndexOf('+');
        if (plus >= 0) raw = raw[..plus];
        raw = raw.TrimStart('v', 'V').Trim();
        var parts = raw.Split('.');
        if (parts.Length == 4 && parts[3] == "0") return $"{parts[0]}.{parts[1]}.{parts[2]}";
        return string.IsNullOrWhiteSpace(raw) ? "1.0.0" : raw;
    }

    public static bool IsAllowedDownloadUrl(string? rawUrl)
    {
        if (string.IsNullOrWhiteSpace(rawUrl)) return false;
        if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out var uri)) return false;
        if (!uri.Scheme.Equals("https", StringComparison.OrdinalIgnoreCase)) return false;
        return AllowedHosts.Contains(uri.Host);
    }

    public async Task<(UpdateDownloadResultDto Result, bool ShouldCloseApp)> DownloadAndLaunchAsync(
        UpdateDownloadRequestDto request,
        Action<UpdateDownloadProgressDto> onProgress,
        CancellationToken cancellationToken = default)
    {
        if (Interlocked.CompareExchange(ref _inProgress, 1, 0) != 0)
        {
            return (new UpdateDownloadResultDto(false, "An update download is already in progress."), false);
        }

        try
        {
            if (!IsAllowedDownloadUrl(request.DownloadUrl))
            {
                return (new UpdateDownloadResultDto(false, "Update URL is not from an allowed GitHub release host."), false);
            }

            var safeName = Path.GetFileName(string.IsNullOrWhiteSpace(request.FileName)
                ? "TimeboPrint-Setup-x64.exe"
                : request.FileName);
            var ext = Path.GetExtension(safeName);
            if (!ext.Equals(".exe", StringComparison.OrdinalIgnoreCase) && !ext.Equals(".zip", StringComparison.OrdinalIgnoreCase))
            {
                return (new UpdateDownloadResultDto(false, "Unsupported installer file type."), false);
            }

            Directory.CreateDirectory(_updatesDir);
            var destPath = Path.Combine(_updatesDir, safeName);
            var tempPath = destPath + ".part";

            onProgress(new UpdateDownloadProgressDto(0, "Downloading…"));

            using var response = await _httpClient.GetAsync(
                request.DownloadUrl,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken).ConfigureAwait(false);
            response.EnsureSuccessStatusCode();

            var totalBytes = response.Content.Headers.ContentLength ?? -1L;
            await using (var src = await response.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false))
            await using (var dst = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None, 81920, true))
            {
                var buffer = new byte[81920];
                long readTotal = 0;
                int lastPercent = -1;
                int bytesRead;
                while ((bytesRead = await src.ReadAsync(buffer, cancellationToken).ConfigureAwait(false)) > 0)
                {
                    await dst.WriteAsync(buffer.AsMemory(0, bytesRead), cancellationToken).ConfigureAwait(false);
                    readTotal += bytesRead;
                    if (totalBytes > 0)
                    {
                        var pct = (int)Math.Clamp((readTotal * 100) / totalBytes, 0, 100);
                        if (pct != lastPercent)
                        {
                            lastPercent = pct;
                            onProgress(new UpdateDownloadProgressDto(pct, "Downloading…"));
                        }
                    }
                }
            }

            File.Move(tempPath, destPath, overwrite: true);
            onProgress(new UpdateDownloadProgressDto(100, "Installing…"));

            if (ext.Equals(".exe", StringComparison.OrdinalIgnoreCase))
            {
                Process.Start(new ProcessStartInfo
                {
                    FileName = destPath,
                    Arguments = SilentInstallerArguments,
                    UseShellExecute = true,
                });
                return (new UpdateDownloadResultDto(true), true);
            }

            Process.Start(new ProcessStartInfo
            {
                FileName = "explorer.exe",
                Arguments = $"/select,\"{destPath}\"",
                UseShellExecute = true,
            });
            return (new UpdateDownloadResultDto(true), false);
        }
        catch (Exception ex)
        {
            return (new UpdateDownloadResultDto(false, ex.Message), false);
        }
        finally
        {
            Interlocked.Exchange(ref _inProgress, 0);
        }
    }

    public void Dispose()
    {
        _httpClient.Dispose();
    }
}
