; Inno Setup Script for TimeboPrint (Windows x64 Desktop App)
; Compile with: iscc /DMyAppVersion=1.0.0 scripts\windows\TimeboPrint.iss

#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif

#define MyAppName "TimeboPrint"
#define MyAppPublisher "LarryYapper"
#define MyAppURL "https://github.com/LarryYapper/timeboprint"
#define MyAppExeName "TimeboPrint.exe"
#define MyAppMutex "TimeboPrintDesktopAppMutex"

[Setup]
AppId={{8D6E2A14-3C7B-4F91-B5E2-91A4C8D03F21}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}/issues
AppUpdatesURL={#MyAppURL}/releases
DefaultDirName={localappdata}\Programs\TimeboPrint
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
; Per-user install — zero UAC prompt
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\..\dist
OutputBaseFilename=TimeboPrint-Setup-x64
SetupIconFile=..\..\desktop\windows\TimeboPrint.Desktop\Assets\timeboprint.ico
UninstallDisplayName={#MyAppName}
UninstallDisplayIcon={app}\{#MyAppExeName}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
AppMutex={#MyAppMutex}
CloseApplications=force
CloseApplicationsFilter=*.exe,*.dll
RestartApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "czech"; MessagesFile: "compiler:Languages\Czech.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\..\dist\TimeboPrint-Windows-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; IconFilename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent
Filename: "{app}\{#MyAppExeName}"; Flags: nowait postinstall skipifnotsilent; Check: ShouldRelaunchAfterSilentUpdate

[Code]
function ShouldRelaunchAfterSilentUpdate(): Boolean;
begin
  Result := (Pos('/RESTARTAPPLICATIONS', Uppercase(GetCmdTail)) > 0) and (not CheckForMutexes('{#MyAppMutex}'));
end;
