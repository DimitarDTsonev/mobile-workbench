# Offline test builds for Windows PowerShell 5.1 and PowerShell 7.
# Use the VSCE workflow in docs/publishing.md for Marketplace builds.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$root = Split-Path -Parent $PSScriptRoot
# .NET Framework checks for the shared UTF8 instance to set ZIP's UTF-8 filename flag.
$utf8 = [System.Text.Encoding]::UTF8
$package = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json

if ($package.name -notmatch '^[a-z0-9][a-z0-9-]*$' -or
    $package.version -notmatch '^\d+\.\d+\.\d+([+-][a-z0-9.-]+)?$' -or
    !$package.publisher -or !$package.engines.vscode -or !$package.main) {
    throw 'Check name, version, publisher, engines.vscode and main in package.json.'
}

# Keep this allowlist in sync with .vscodeignore. Never include the working tree by default.
[string[]]$files = @(
    'package.json'
    'package.nls.json'
    'package.nls.bg.json'
    'README.md'
    'CHANGELOG.md'
    'LICENSE'
    'THIRD_PARTY_NOTICES.md'
    'docs/getting-started.md'
    'docs/focus.png'
    'docs/publishing.md'
    'docs/workspace.md'
    'docs/privacy.md'
    'docs/verification.md'
    'docs/environment.md'
    'docs/production.md'
    'docs/large-projects.md'
    'docs/setup.md'
    'docs/cloud.md'
    'docs/hardware.md'
    'docs/phone-preview.md'
    'docs/devices.md'
    'docs/next-steps.md'
    'docs/phones.png'
    foreach ($directory in 'src', 'starter', 'media', 'vendor') {
        $path = Join-Path $root $directory
        if (!(Test-Path -LiteralPath $path -PathType Container)) { continue }
        foreach ($item in Get-ChildItem -LiteralPath $path -Recurse -File -Force) {
            $item.FullName.Substring($root.Length + 1).Replace('\', '/')
        }
    }
)
[Array]::Sort($files, [StringComparer]::Ordinal)
if ($files -cnotcontains ($package.main -replace '^\./', '')) {
    throw 'The extension entry point is missing from the package.'
}

function ConvertTo-VsixXmlValue([string]$value) {
    [System.Security.SecurityElement]::Escape($value)
}

# VSCE appends .txt to extensionless license files inside the archive.
function Get-VsixAssetPath([string]$source) {
    if ($source -ceq 'LICENSE') { return 'LICENSE.txt' }
    return $source
}

$name = $package.name
$version = $package.version
$displayName = if ($package.displayName) { $package.displayName } else { $name }
$kind = if ($package.extensionKind) { $package.extensionKind } else { 'workspace' }
$flags = if ($package.preview) { 'Public Preview' } else { 'Public' }
$repository = $package.repository.url
$repositoryLink = if ($repository -match '^https://github\.com/') { 'Links.GitHub' } else { 'Links.Repository' }
$properties = [ordered]@{
    'Links.Source' = $repository
    'Links.Getstarted' = $repository
    $repositoryLink = $repository
    'Links.Support' = $package.bugs.url
    'Links.Learn' = $package.homepage
    'Branding.Color' = $package.galleryBanner.color
    'Branding.Theme' = $package.galleryBanner.theme
    'GitHubFlavoredMarkdown' = ($package.markdown -ne 'standard').ToString().ToLowerInvariant()
    'Content.Pricing' = if ($package.pricing) { $package.pricing } else { 'Free' }
}
$serviceProperties = foreach ($key in $properties.Keys) {
    if ($properties[$key]) {
        "      <Property Id=`"Microsoft.VisualStudio.Services.$key`" Value=`"$(ConvertTo-VsixXmlValue $properties[$key])`" />"
    }
}
$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="$name" Version="$version" Publisher="$(ConvertTo-VsixXmlValue $package.publisher)" />
    <DisplayName>$(ConvertTo-VsixXmlValue $displayName)</DisplayName>
    <Description xml:space="preserve">$(ConvertTo-VsixXmlValue $package.description)</Description>
    <Tags>$(ConvertTo-VsixXmlValue ($package.keywords -join ','))</Tags>
    <Categories>$(ConvertTo-VsixXmlValue ($package.categories -join ','))</Categories>
    <GalleryFlags>$flags</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="$(ConvertTo-VsixXmlValue $package.engines.vscode)" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="$(ConvertTo-VsixXmlValue ($package.extensionDependencies -join ','))" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="$(ConvertTo-VsixXmlValue ($package.extensionPack -join ','))" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="$(ConvertTo-VsixXmlValue ($kind -join ','))" />
      <Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true" />
$($serviceProperties -join "`n")
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/media/icon.png</Icon>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/media/icon.png" Addressable="true" />
  </Assets>
</PackageManifest>
"@

$mimeTypes = @{
    js = 'application/javascript'
    json = 'application/json'
    md = 'text/markdown'
    html = 'text/html'
    css = 'text/css'
    svg = 'image/svg+xml'
    png = 'image/png'
    txt = 'text/plain'
}
$parts = foreach ($file in $files) {
    $target = Get-VsixAssetPath $file
    $extension = [IO.Path]::GetExtension($target).TrimStart('.').ToLowerInvariant()
    $mime = $mimeTypes[$extension]
    if (!$mime) { $mime = 'application/octet-stream' }
    $uri = ($target.Split('/') | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/'
    "  <Override PartName=`"/extension/$uri`" ContentType=`"$mime`" />"
}
$contentTypes = @"
<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="vsixmanifest" ContentType="text/xml" />
$($parts -join "`n")
</Types>
"@

function Add-VsixEntry([string]$path, [byte[]]$bytes) {
    $entry = $archive.CreateEntry($path, [IO.Compression.CompressionLevel]::Optimal)
    $entry.LastWriteTime = [DateTimeOffset]::new(2000, 1, 1, 0, 0, 0, [TimeSpan]::Zero)
    $stream = $entry.Open()
    try { $stream.Write($bytes, 0, $bytes.Length) }
    finally { $stream.Dispose() }
}

# Complete the archive in memory before replacing a previous build.
$buffer = [IO.MemoryStream]::new()
try {
    $archive = [IO.Compression.ZipArchive]::new($buffer, [IO.Compression.ZipArchiveMode]::Create, $true, $utf8)
    try {
        Add-VsixEntry '[Content_Types].xml' $utf8.GetBytes($contentTypes.Replace("`r`n", "`n"))
        Add-VsixEntry 'extension.vsixmanifest' $utf8.GetBytes($manifest.Replace("`r`n", "`n"))
        foreach ($file in $files) {
            $bytes = [IO.File]::ReadAllBytes((Join-Path $root $file))
            if ($file -in 'README.md', 'docs/getting-started.md') {
                # Offline links resolve against the files inside the VSIX.
                $text = $utf8.GetString($bytes).Replace('](LICENSE)', '](LICENSE.txt)').Replace('](../LICENSE)', '](../LICENSE.txt)')
                $bytes = $utf8.GetBytes($text)
            }
            Add-VsixEntry "extension/$(Get-VsixAssetPath $file)" $bytes
        }
    }
    finally { $archive.Dispose() }
    $dist = [IO.Directory]::CreateDirectory((Join-Path $root 'dist'))
    if ($dist.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Expected a regular dist folder.' }
    $local = $dist.CreateSubdirectory('local')
    if ($local.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Expected a regular dist/local folder.' }
    $outputPath = Join-Path $local.FullName "$name-$version.vsix"
    if ((Test-Path -LiteralPath $outputPath) -and ((Get-Item -LiteralPath $outputPath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Expected a regular VSIX file.'
    }
    [IO.File]::WriteAllBytes($outputPath, $buffer.ToArray())
    Write-Output $outputPath
}
finally { $buffer.Dispose() }
