$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$dist = New-Item -ItemType Directory -Path (Join-Path $PSScriptRoot 'dist') -Force
$destination = Join-Path $dist.FullName 'LanCam-Signal-Docker.zip'
$tempFile = Join-Path $dist.FullName ([guid]::NewGuid().ToString('N') + '.zip')
$files = @('.dockerignore', '.env.example', 'README.md', 'README.en.md', 'Dockerfile', 'compose.yaml', 'compose.image.yaml', 'package.json', 'package-lock.json', 'server.mjs', 'protocol.mjs')

try {
    $archive = [IO.Compression.ZipFile]::Open($tempFile, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($file in $files) {
            $source = Join-Path $PSScriptRoot $file
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $source, $file) | Out-Null
        }
    } finally {
        $archive.Dispose()
    }
    Move-Item -LiteralPath $tempFile -Destination $destination -Force
    Write-Host $destination
} finally {
    if (Test-Path -LiteralPath $tempFile) { Remove-Item -LiteralPath $tempFile -Force }
}
