# Sample the interior of each control on the original, unscaled PNG.
param([Parameter(Mandatory)][string]$Root)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
foreach($scale in '1','1.25','1.5','2'){
  foreach($theme in '浅色','深色'){
    $color=if($theme -eq '浅色'){'b65030'}else{'de805e'}
    foreach($item in @(@('1.6','检查更新',766,278),@('1.7','模型价格',493,221),@('1.7','模型价格',630,221))){
      $png=@(Get-ChildItem -LiteralPath (Join-Path $Root "$($item[0])/$scale") -Filter "*-$theme-$($item[1]).png")
      if($png.Count -ne 1){throw "Missing or duplicate image $item $theme"}
      $bmp=[Drawing.Bitmap]::new($png[0].FullName)
      try{
        $x=[int]($bmp.Width/1240*$item[2])
        $y=[int]($bmp.Height/820*$item[3])
        $pixel=$bmp.GetPixel($x,$y).Name.Substring(2)
        if($pixel -ne $color){throw "Unexpected $pixel at $x $y in $($png[0].FullName)"}
        "PASS $theme $scale $($item[1]) ($x,$y) #$color"
      }finally{$bmp.Dispose()}
    }
  }
}
