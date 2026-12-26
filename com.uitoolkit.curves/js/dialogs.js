// The modern Windows file dialog (the one of Explorer) in place of the old CEP / ExtendScript one, everywhere a file or a folder is chosen.
// Same calls as before: cep.fs.showOpenDialog / showOpenDialogEx / showSaveDialogEx are replaced, and window.__uiDlg serves the two
// ExtendScript pickers (nt_pickFolder, nt_pickImage). If PowerShell cannot be started, the old dialog is used as before.
(function () {
  'use strict';
  if (!window.cep || !window.cep.fs || typeof require !== 'function') return;
  let cp; try { cp = require('child_process'); } catch (e) { return; }
  if (process.platform !== 'win32') return;
  const fs = window.cep.fs, old = { open: fs.showOpenDialog, openEx: fs.showOpenDialogEx, save: fs.showSaveDialogEx };

  // the folder picker is the COM dialog of Windows (FOS_PICKFOLDERS); files use the .NET dialogs, which are the modern ones too
  const CS = [
    'using System; using System.Runtime.InteropServices;',
    'public static class FolderPick {',
    '  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
    '  interface IShellItem { void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv); void GetParent(out IShellItem ppsi); void GetDisplayName(uint sigdn, out IntPtr name); void GetAttributes(uint mask, out uint attr); void Compare(IShellItem psi, uint hint, out int order); }',
    '  [ComImport, Guid("d57c7288-d4ad-4768-be02-9d969532d960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
    '  interface IFileOpenDialog { [PreserveSig] int Show(IntPtr hwnd); void SetFileTypes(uint c, IntPtr f); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint i); void Advise(IntPtr p, out uint c); void Unadvise(uint c); void SetOptions(uint o); void GetOptions(out uint o); void SetDefaultFolder(IShellItem s); void SetFolder(IShellItem s); void GetFolder(out IShellItem s); void GetCurrentSelection(out IShellItem s); void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string n); void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string n); void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string t); void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string t); void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string t); void GetResult(out IShellItem s); }',
    '  [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")] class FileOpenDialog { }',
    '  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHCreateItemFromParsingName(string p, IntPtr pbc, ref Guid riid, out IShellItem ppv);',
    '  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();',
    '  public static string Pick(string title, string start) {',
    '    var d = (IFileOpenDialog)new FileOpenDialog();',
    '    uint o; d.GetOptions(out o); d.SetOptions(o | 0x20 | 0x40);',
    '    if (!string.IsNullOrEmpty(title)) d.SetTitle(title);',
    '    if (!string.IsNullOrEmpty(start) && System.IO.Directory.Exists(start)) { IShellItem si; Guid g = new Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"); if (SHCreateItemFromParsingName(start, IntPtr.Zero, ref g, out si) == 0) d.SetFolder(si); }',
    '    if (d.Show(GetForegroundWindow()) != 0) return "";',
    '    IShellItem r; d.GetResult(out r); IntPtr p; r.GetDisplayName(0x80058000, out p);',
    '    string s = Marshal.PtrToStringUni(p); Marshal.FreeCoTaskMem(p); return s;',
    '  }',
    '}'
  ].join('\n');

  const PS = [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)',
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '$mode = $env:DLG_MODE; $title = $env:DLG_TITLE; $init = $env:DLG_INIT; $filter = $env:DLG_FILTER',
    "if ($mode -eq 'folder' -or $mode -eq 'warm') {",
    "  $dll = Join-Path $env:APPDATA 'uitoolkit\\folderpick.dll'",
    '  if (-not (Test-Path -LiteralPath $dll)) {',
    "    $src = @'",
    CS,
    "'@",
    '    try { New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dll) | Out-Null; Add-Type -TypeDefinition $src -OutputAssembly $dll } catch { }',
    '  }',
    '  if (Test-Path -LiteralPath $dll) { Add-Type -Path $dll } else { Add-Type -TypeDefinition $src }',
    '}',
    "if ($mode -eq 'warm') { exit 0 }",
    // an invisible window on top, so the dialog opens in front of After Effects and not behind it
    '$own = New-Object System.Windows.Forms.Form',
    "$own.TopMost = $true; $own.ShowInTaskbar = $false; $own.FormBorderStyle = 'None'; $own.Opacity = 0; $own.StartPosition = 'CenterScreen'; $own.Size = New-Object System.Drawing.Size(1, 1)",
    '$own.Show(); $own.Activate()',
    '$res = @()',
    "if ($mode -eq 'folder') {",
    '  $p = [FolderPick]::Pick($title, $init)',
    '  if ($p) { $res = @($p) }',
    '} else {',
    "  if ($mode -eq 'save') { $d = New-Object System.Windows.Forms.SaveFileDialog; $d.OverwritePrompt = $true; if ($env:DLG_NAME) { $d.FileName = $env:DLG_NAME } }",
    "  else { $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Multiselect = ($env:DLG_MULTI -eq '1'); $d.CheckFileExists = $true }",
    '  $d.Title = $title; if ($filter) { $d.Filter = $filter }',
    '  if ($init -and (Test-Path -LiteralPath $init)) { if ((Get-Item -LiteralPath $init).PSIsContainer) { $d.InitialDirectory = $init } else { $d.InitialDirectory = Split-Path -Parent $init } }',
    "  if ($d.ShowDialog($own) -eq 'OK') { $res = @($d.FileNames) }",
    '}',
    '$own.Close()',
    'ConvertTo-Json -InputObject @($res) -Compress'
  ].join('\n');
  const B64 = Buffer.from(PS, 'utf16le').toString('base64');

  // bin/win/dlg.exe (source: bin/src/dlg.cpp) is the same dialog as a tiny program: no PowerShell to start, so it opens at once
  const EXE = (() => { try { return decodeURIComponent(location.pathname).replace(/^\/([A-Za-z]:)/, '$1').replace(/\/[^/]*$/, '') + '/bin/win/dlg.exe'; } catch (e) { return ''; } })();
  const HAVE = (() => { try { return !!EXE && require('fs').existsSync(EXE); } catch (e) { return false; } })();
  const viaExe = (mode, title, init, filter, name, multi) => {
    if (!HAVE) return null;
    try {
      const out = cp.execFileSync(EXE, [mode, title || '', init || '', filter || '', name || '', multi ? '1' : '0'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const a = JSON.parse(String(out).replace(/^\uFEFF/, '').trim() || '[]');
      return Array.isArray(a) ? a.map((p) => String(p).replace(/\\/g, '/')) : null;
    } catch (e) { return null; }
  };

  // warm-up: loads Windows Forms and builds the folder picker once, in the background, so the first dialog opens quicker
  if (!HAVE) setTimeout(() => { try { cp.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', B64], { env: Object.assign({}, process.env, { DLG_MODE: 'warm' }), windowsHide: true, stdio: 'ignore' }).on('error', () => {}); } catch (e) { /* not needed */ } }, 4000);

  const filt = (types) => {
    const t = (types || []).filter(Boolean).map((x) => String(x).replace(/^[*.]+/, ''));
    if (!t.length) return 'All files (*.*)|*.*';
    const g = t.map((x) => '*.' + x).join(';');
    return `Supported files (${g})|${g}|All files (*.*)|*.*`;
  };
  // null = could not be shown (use the old dialog), [] = cancelled, [paths] = chosen
  const run = (env) => {
    try {
      const out = cp.execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', B64],
        { env: Object.assign({}, process.env, env), encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const a = JSON.parse(String(out).replace(/^\uFEFF/, '').trim() || '[]');
      return Array.isArray(a) ? a.map((p) => String(p).replace(/\\/g, '/')) : null;
    } catch (e) { return null; }
  };
  const pickOpen = (multi, dir, title, init, types) => { const bs = String(init || '').replace(/\//g, '\\'), x = viaExe(dir ? 'folder' : 'open', title, bs, dir ? '' : filt(types), '', multi); return x !== null ? x : pickPs(multi, dir, title, init, types); };
  const pickPs = (multi, dir, title, init, types) => run({ DLG_MODE: dir ? 'folder' : 'open', DLG_MULTI: multi ? '1' : '0', DLG_TITLE: title || '', DLG_INIT: String(init || '').replace(/\//g, '\\'), DLG_FILTER: dir ? '' : filt(types) });

  fs.showOpenDialog = function (multi, dir, title, init, types) {
    const r = pickOpen(multi, dir, title, init, types);
    if (r === null) return old.open ? old.open.apply(fs, arguments) : { err: 1, data: [] };
    return { err: 0, data: r };
  };
  fs.showOpenDialogEx = function (multi, dir, title, init, types) {
    const r = pickOpen(multi, dir, title, init, types);
    if (r === null) return (old.openEx || old.open).apply(fs, arguments);
    return { err: 0, data: r };
  };
  fs.showSaveDialogEx = function (title, init, types, name) {
    const bs = String(init || '').replace(/\//g, '\\'), x = viaExe('save', title, bs, filt(types), name, false);
    const r = x !== null ? x : run({ DLG_MODE: 'save', DLG_TITLE: title || '', DLG_INIT: String(init || '').replace(/\//g, '\\'), DLG_NAME: name || '', DLG_FILTER: filt(types) });
    if (r === null) return old.save ? old.save.apply(fs, arguments) : { err: 1, data: '' };
    return { err: 0, data: r[0] || '' };
  };

  // the two pickers that used to be opened by ExtendScript (the answer has the shape of nt_ok / nt_err)
  window.__uiDlg = {
    nt_pickFolder: (start) => { const r = pickOpen(false, true, 'uitoolkit · Where to save the renders', start, null); if (r === null) return null; return r[0] ? { ok: true, path: r[0].replace(/\//g, '\\') } : { ok: false, error: 'CANCELLED' }; },
    nt_pickImage: () => { const r = pickOpen(false, false, 'uitoolkit · Choose an image', '', ['png', 'jpg', 'jpeg', 'webp', 'gif', 'tif', 'tiff', 'psd']); if (r === null) return null; return r[0] ? { ok: true, path: r[0].replace(/\//g, '\\') } : { ok: false, error: 'CANCELLED' }; }
  };
}());
