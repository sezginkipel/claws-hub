# Claws Hub launcher using native MSVC toolchain (required for WebView2 on Windows)
$vcvars = "C:\Program Files (x86)\Microsoft Visual Studio\2019\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if (Test-Path $vcvars) {
    cmd /c "`"$vcvars`" && set `"RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-msvc`" && pnpm tauri dev"
} else {
    pnpm tauri dev
}
