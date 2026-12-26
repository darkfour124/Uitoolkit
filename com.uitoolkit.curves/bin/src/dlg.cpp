// uitoolkit file dialog: the modern Windows (Explorer) open / save / folder dialog as a tiny program, so it opens at once
// (starting PowerShell for it took long). Usage: dlg.exe <open|save|folder> <title> <start folder or file> <filter> <file name> <1 = several files>
// filter: "Name|*.a;*.b|Name 2|*.*" (pairs). Prints the chosen paths as a JSON array of UTF-8 strings, [] when cancelled.
// Build: x86_64-w64-mingw32-g++ -O2 -s -static -municode -mwindows dlg.cpp -o ../win/dlg.exe -lole32 -luuid -lshell32
#include <windows.h>
#include <shobjidl.h>
#include <shellapi.h>
#include <string>
#include <vector>

static std::string Utf8(const std::wstring& w) {
  if (w.empty()) return std::string();
  int n = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), NULL, 0, NULL, NULL);
  std::string s(n, 0);
  WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), &s[0], n, NULL, NULL);
  return s;
}
static std::string Json(const std::wstring& w) {
  std::string u = Utf8(w), o = "\"";
  for (size_t i = 0; i < u.size(); i++) {
    unsigned char c = (unsigned char)u[i];
    if (c == '"' || c == '\\') { o += '\\'; o += (char)c; }
    else if (c < 0x20) { char b[8]; wsprintfA(b, "\\u%04x", c); o += b; }
    else o += (char)c;
  }
  return o + "\"";
}
static std::vector<std::wstring> Split(const std::wstring& s, wchar_t c) {
  std::vector<std::wstring> r; size_t a = 0;
  for (size_t i = 0; i <= s.size(); i++) if (i == s.size() || s[i] == c) { r.push_back(s.substr(a, i - a)); a = i + 1; }
  return r;
}
static void Out(const std::string& s) {
  HANDLE h = GetStdHandle(STD_OUTPUT_HANDLE); DWORD w = 0;
  if (h && h != INVALID_HANDLE_VALUE) WriteFile(h, s.data(), (DWORD)s.size(), &w, NULL);
}
static bool Path(IShellItem* it, std::wstring& out) {
  PWSTR p = NULL;
  if (FAILED(it->GetDisplayName(SIGDN_FILESYSPATH, &p)) || !p) return false;
  out = p; CoTaskMemFree(p); return true;
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
  int argc = 0; LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  auto A = [&](int i) { return (argv && i < argc) ? std::wstring(argv[i]) : std::wstring(); };
  std::wstring mode = A(1), title = A(2), init = A(3), filter = A(4), name = A(5);
  bool multi = A(6) == L"1", save = mode == L"save", folder = mode == L"folder";
  if (FAILED(CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE))) return 1;
  IFileDialog* d = NULL;
  if (FAILED(CoCreateInstance(save ? CLSID_FileSaveDialog : CLSID_FileOpenDialog, NULL, CLSCTX_INPROC_SERVER, IID_IFileDialog, (void**)&d)) || !d) return 1;

  DWORD o = 0; d->GetOptions(&o); o |= FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST;
  if (folder) o |= FOS_PICKFOLDERS; else if (!save) o |= FOS_FILEMUSTEXIST;
  if (multi && !save && !folder) o |= FOS_ALLOWMULTISELECT;
  if (save) o |= FOS_OVERWRITEPROMPT;
  d->SetOptions(o);
  if (!title.empty()) d->SetTitle(title.c_str());

  std::vector<std::wstring> parts; std::vector<COMDLG_FILTERSPEC> specs;
  if (!folder && !filter.empty()) {
    parts = Split(filter, L'|');
    for (size_t i = 0; i + 1 < parts.size(); i += 2) { COMDLG_FILTERSPEC f; f.pszName = parts[i].c_str(); f.pszSpec = parts[i + 1].c_str(); specs.push_back(f); }
    if (!specs.empty()) {
      d->SetFileTypes((UINT)specs.size(), &specs[0]); d->SetFileTypeIndex(1);
      if (save) { // the first extension is added when none is typed
        std::wstring s = specs[0].pszSpec; size_t a = s.find(L"*."); if (a != std::wstring::npos) { size_t b = s.find(L';', a); std::wstring e = s.substr(a + 2, b == std::wstring::npos ? b : b - a - 2); if (!e.empty() && e != L"*") d->SetDefaultExtension(e.c_str()); }
      }
    }
  }
  if (!init.empty()) {
    DWORD at = GetFileAttributesW(init.c_str());
    std::wstring dir = init, leaf;
    if (at != INVALID_FILE_ATTRIBUTES && !(at & FILE_ATTRIBUTE_DIRECTORY)) { size_t k = init.find_last_of(L"\\/"); if (k != std::wstring::npos) { dir = init.substr(0, k); leaf = init.substr(k + 1); } }
    IShellItem* si = NULL;
    if (SUCCEEDED(SHCreateItemFromParsingName(dir.c_str(), NULL, IID_IShellItem, (void**)&si)) && si) { d->SetFolder(si); si->Release(); }
    if (!leaf.empty() && name.empty()) name = leaf;
  }
  if (!name.empty() && !folder) d->SetFileName(name.c_str());

  std::string res = "[";
  if (SUCCEEDED(d->Show(GetForegroundWindow()))) {
    bool first = true;
    if (multi && !save && !folder) {
      IFileOpenDialog* od = NULL; IShellItemArray* arr = NULL; DWORD n = 0;
      if (SUCCEEDED(d->QueryInterface(IID_IFileOpenDialog, (void**)&od)) && SUCCEEDED(od->GetResults(&arr)) && SUCCEEDED(arr->GetCount(&n))) {
        for (DWORD i = 0; i < n; i++) { IShellItem* it = NULL; std::wstring p; if (SUCCEEDED(arr->GetItemAt(i, &it)) && it) { if (Path(it, p)) { if (!first) res += ","; res += Json(p); first = false; } it->Release(); } }
      }
      if (arr) arr->Release(); if (od) od->Release();
    } else {
      IShellItem* it = NULL; std::wstring p;
      if (SUCCEEDED(d->GetResult(&it)) && it) { if (Path(it, p)) res += Json(p); it->Release(); }
    }
  }
  res += "]";
  Out(res);
  d->Release(); CoUninitialize();
  return 0;
}
