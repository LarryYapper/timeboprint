using System.ComponentModel;
using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace TimeboPrint.Desktop.Services;

public sealed record FirewallStatusDto(
    [property: JsonPropertyName("allowed")] bool Allowed,
    [property: JsonPropertyName("tcpAllowed")] bool TcpAllowed,
    [property: JsonPropertyName("udpAllowed")] bool UdpAllowed,
    [property: JsonPropertyName("allowsPublic")] bool AllowsPublic,
    [property: JsonPropertyName("hasPublicNetwork")] bool HasPublicNetwork,
    [property: JsonPropertyName("httpPort")] int HttpPort,
    [property: JsonPropertyName("udpPort")] int UdpPort,
    [property: JsonPropertyName("error")] string? Error = null,
    [property: JsonPropertyName("cancelled")] bool Cancelled = false);

public sealed class FirewallService
{
    public const int DefaultDiscoveryPort = 5174;

    private static string TcpRuleName(int httpPort) => $"TimeboPrint Server (TCP {httpPort})";
    private static string UdpRuleName(int udpPort) => $"TimeboPrint LAN Discovery (UDP {udpPort})";

    private static string EncodePowerShellCommand(string script) =>
        Convert.ToBase64String(Encoding.Unicode.GetBytes(script));

    public async Task<FirewallStatusDto> CheckStatusAsync(int httpPort, int udpPort = DefaultDiscoveryPort)
    {
        var tcpName = TcpRuleName(httpPort);
        var udpName = UdpRuleName(udpPort);

        var script =
            "$ErrorActionPreference='SilentlyContinue'; $ProgressPreference='SilentlyContinue'; " +
            $"$tcp = @(Get-NetFirewallRule -DisplayName '{tcpName}' | Where-Object {{ $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' -and $_.Action -eq 'Allow' }}); " +
            $"$udp = @(Get-NetFirewallRule -DisplayName '{udpName}' | Where-Object {{ $_.Enabled -eq 'True' -and $_.Direction -eq 'Inbound' -and $_.Action -eq 'Allow' }}); " +
            "$tcpOk = $tcp.Count -gt 0; $udpOk = $udp.Count -gt 0; " +
            "$tcpPub = @($tcp | Where-Object { $_.Profile.ToString() -match 'Public|Any' }).Count -gt 0; " +
            "$udpPub = @($udp | Where-Object { $_.Profile.ToString() -match 'Public|Any' }).Count -gt 0; " +
            "$pubNet = @(Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq 'Public' }).Count -gt 0; " +
            "@{ tcpAllowed=$tcpOk; udpAllowed=$udpOk; allowsPublic=($tcpPub -and $udpPub); hasPublicNetwork=$pubNet } | ConvertTo-Json -Compress";

        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = "powershell.exe",
                Arguments = $"-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand {EncodePowerShellCommand(script)}",
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };

            using var proc = Process.Start(psi);
            if (proc is null)
            {
                return new FirewallStatusDto(false, false, false, false, false, httpPort, udpPort, "Could not run PowerShell.");
            }

            var stdoutTask = proc.StandardOutput.ReadToEndAsync();
            var stderrTask = proc.StandardError.ReadToEndAsync();
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            await proc.WaitForExitAsync(cts.Token);

            var stdout = (await stdoutTask).Trim();
            _ = await stderrTask;

            if (string.IsNullOrWhiteSpace(stdout))
            {
                return new FirewallStatusDto(false, false, false, false, false, httpPort, udpPort);
            }

            using var doc = JsonDocument.Parse(stdout);
            var root = doc.RootElement;
            var tcpAllowed = root.TryGetProperty("tcpAllowed", out var t) && t.GetBoolean();
            var udpAllowed = root.TryGetProperty("udpAllowed", out var u) && u.GetBoolean();
            var allowsPublic = root.TryGetProperty("allowsPublic", out var ap) && ap.GetBoolean();
            var hasPublicNetwork = root.TryGetProperty("hasPublicNetwork", out var hp) && hp.GetBoolean();
            var allowed = tcpAllowed && udpAllowed && (!hasPublicNetwork || allowsPublic);

            return new FirewallStatusDto(
                Allowed: allowed,
                TcpAllowed: tcpAllowed,
                UdpAllowed: udpAllowed,
                AllowsPublic: allowsPublic,
                HasPublicNetwork: hasPublicNetwork,
                HttpPort: httpPort,
                UdpPort: udpPort);
        }
        catch (Exception ex)
        {
            return new FirewallStatusDto(false, false, false, false, false, httpPort, udpPort, ex.Message);
        }
    }

    public async Task<FirewallStatusDto> AllowAsync(int httpPort, int udpPort = DefaultDiscoveryPort)
    {
        var tcpName = TcpRuleName(httpPort);
        var udpName = UdpRuleName(udpPort);

        var script =
            "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; " +
            $"Get-NetFirewallRule -DisplayName '{tcpName}' -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue; " +
            $"Get-NetFirewallRule -DisplayName '{udpName}' -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue; " +
            $"New-NetFirewallRule -DisplayName '{tcpName}' -Direction Inbound -Protocol TCP -LocalPort {httpPort} -Action Allow -Profile Any | Out-Null; " +
            $"New-NetFirewallRule -DisplayName '{udpName}' -Direction Inbound -Protocol UDP -LocalPort {udpPort} -Action Allow -Profile Any | Out-Null";

        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = "powershell.exe",
                Arguments = $"-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand {EncodePowerShellCommand(script)}",
                UseShellExecute = true,
                Verb = "runas",
                WindowStyle = ProcessWindowStyle.Hidden,
            };

            using var proc = Process.Start(psi);
            if (proc is null)
            {
                return new FirewallStatusDto(false, false, false, false, false, httpPort, udpPort, "Could not launch elevated PowerShell.");
            }

            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            await proc.WaitForExitAsync(cts.Token);

            var refreshed = await CheckStatusAsync(httpPort, udpPort);
            if (proc.ExitCode != 0 && !refreshed.Allowed)
            {
                return refreshed with { Error = $"Firewall configuration exited with code {proc.ExitCode}." };
            }
            return refreshed;
        }
        catch (Win32Exception ex) when (ex.NativeErrorCode == 1223)
        {
            // User declined the Windows UAC elevation prompt
            var current = await CheckStatusAsync(httpPort, udpPort);
            return current with { Cancelled = true };
        }
        catch (Exception ex)
        {
            var current = await CheckStatusAsync(httpPort, udpPort);
            return current with { Error = ex.Message };
        }
    }
}
