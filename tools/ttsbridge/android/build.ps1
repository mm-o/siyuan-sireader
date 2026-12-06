param(
    [switch]$Install,
    [string]$Adb = "D:\Android\sdk\platform-tools\adb.exe"
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $here

$sdk        = "D:\Android\sdk"
$buildTools = Join-Path $sdk "build-tools\35.0.0"
$androidJar = Join-Path $sdk "platforms\android-35\android.jar"
$javaHome   = "D:\Android\jdk\jdk-17.0.20.1+1"
$javaBin    = Join-Path $javaHome "bin"

foreach ($p in @($buildTools, $androidJar, $javaBin)) {
    if (-not (Test-Path $p)) { throw "缺少依赖：$p" }
}
$env:JAVA_HOME = $javaHome
$env:PATH = "$javaBin;$buildTools;$env:PATH"

$out      = Join-Path $here "build"
$classesD = Join-Path $out "classes"
$dexD     = Join-Path $out "dex"
$baseApk  = Join-Path $out "base-unsigned.apk"
$dexed    = Join-Path $out "dexed.apk"
$aligned  = Join-Path $out "aligned.apk"
$finalApk = Join-Path $here "sireader-ttsbridge.apk"
$ks       = Join-Path $here "debug.keystore"

New-Item -ItemType Directory -Force -Path $out | Out-Null
New-Item -ItemType Directory -Force -Path $classesD | Out-Null
New-Item -ItemType Directory -Force -Path $dexD | Out-Null
Remove-Item -Recurse -Force (Join-Path $out "*") -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $classesD | Out-Null
New-Item -ItemType Directory -Force -Path $dexD | Out-Null

Write-Host "== aapt2 link" -ForegroundColor Cyan
& (Join-Path $buildTools "aapt2.exe") link `
    -o $baseApk `
    -I $androidJar `
    --manifest (Join-Path $here "AndroidManifest.xml") `
    --min-sdk-version 26 `
    --target-sdk-version 34 `
    --version-code 1 `
    --version-name "0.1.0" `
    --auto-add-overlay
if ($LASTEXITCODE -ne 0) { throw "aapt2 link 失败" }

Write-Host "== javac" -ForegroundColor Cyan
$sources = Get-ChildItem -Path (Join-Path $here "src") -Recurse -Filter *.java | ForEach-Object { $_.FullName }
& (Join-Path $javaBin "javac.exe") "-J-Duser.language=en" "-J-Duser.country=US" --release 11 -encoding UTF-8 -nowarn -cp $androidJar -d $classesD @sources
if ($LASTEXITCODE -ne 0) { throw "javac 失败" }

Write-Host "== d8" -ForegroundColor Cyan
$classFiles = Get-ChildItem -Path $classesD -Recurse -Filter *.class | ForEach-Object { $_.FullName }
& (Join-Path $buildTools "d8.bat") --release --min-api 26 --lib $androidJar --output $dexD @classFiles
if ($LASTEXITCODE -ne 0) { throw "d8 失败" }
$dex = Join-Path $dexD "classes.dex"
if (-not (Test-Path $dex)) { throw "d8 没有产出 classes.dex" }

Write-Host "== 打包 classes.dex" -ForegroundColor Cyan
Add-Type -AssemblyName System.IO.Compression.FileSystem
Copy-Item $baseApk $dexed -Force
$zip = [System.IO.Compression.ZipFile]::Open($dexed, 'Update')
try {
    $old = $zip.GetEntry("classes.dex")
    if ($old) { $old.Delete() }
    $entry = $zip.CreateEntry("classes.dex", [System.IO.Compression.CompressionLevel]::NoCompression)
    $es = $entry.Open()
    $bytes = [System.IO.File]::ReadAllBytes($dex)
    $es.Write($bytes, 0, $bytes.Length)
    $es.Close()
} finally {
    $zip.Dispose()
}

Write-Host "== zipalign" -ForegroundColor Cyan
& (Join-Path $buildTools "zipalign.exe") -p -f 4 $dexed $aligned
if ($LASTEXITCODE -ne 0) { throw "zipalign 失败" }

if (-not (Test-Path $ks)) {
    Write-Host "== 生成 debug keystore" -ForegroundColor Cyan
    & (Join-Path $javaBin "keytool.exe") -genkeypair -v `
        -keystore $ks -storepass android -keypass android `
        -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 `
        -dname "CN=Android Debug,O=Android,C=US"
    if ($LASTEXITCODE -ne 0) { throw "keytool 失败" }
}

Write-Host "== apksigner" -ForegroundColor Cyan
& (Join-Path $buildTools "apksigner.bat") sign `
    --ks $ks --ks-pass pass:android --key-pass pass:android `
    --ks-key-alias androiddebugkey `
    --out $finalApk $aligned
if ($LASTEXITCODE -ne 0) { throw "apksigner 失败" }

& (Join-Path $buildTools "apksigner.bat") verify --print-certs $finalApk
$size = (Get-Item $finalApk).Length
Write-Host "== 产物：$finalApk ($([math]::Round($size/1024,1)) KB)" -ForegroundColor Green

if ($Install) {
    if (-not (Test-Path $Adb)) { throw "找不到 adb：$Adb" }
    Write-Host "== adb install" -ForegroundColor Cyan
    & $Adb install -r -g $finalApk
    if ($LASTEXITCODE -ne 0) { throw "adb install 失败" }
}
