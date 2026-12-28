param([Parameter(Mandatory=$true)][string]$Path)
$ErrorActionPreference = 'Stop'
$expected = $env:PI_SIGN_THUMBPRINT
if ($expected -notmatch '^[0-9a-f]{40}$') { throw 'Set PI_SIGN_THUMBPRINT to a Windows code signing certificate thumbprint.' }
$sig = Get-AuthenticodeSignature -LiteralPath $Path
if ($sig.Status -ne 'Valid' -or $sig.SignatureType -ne 'Authenticode' -or
    $sig.SignerCertificate.Thumbprint -ne $expected -or !$sig.TimeStamperCertificate) {
    throw "Missing or invalid timestamped publisher signature on $Path ($($sig.Status))"
}
