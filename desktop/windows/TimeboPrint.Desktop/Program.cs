using System.Runtime.InteropServices;

namespace TimeboPrint.Desktop;

internal static class Program
{
    private const string MutexName = "TimeboPrintDesktopAppMutex";

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string? lpClassName, string lpWindowName);

    private const int SwRestore = 9;

    [STAThread]
    private static void Main()
    {
        using var mutex = new Mutex(initiallyOwned: true, name: MutexName, out var createdNew);
        if (!createdNew)
        {
            var existing = FindWindow(null, "TimeboPrint");
            if (existing != IntPtr.Zero)
            {
                ShowWindow(existing, SwRestore);
                SetForegroundWindow(existing);
            }
            return;
        }

        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }
}
