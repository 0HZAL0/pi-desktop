# Measure the two painted gaps on the PNG, independent of CSS layout reads.
param([Parameter(Mandatory)][string]$Root,[switch]$Baseline)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
foreach($item in @(@('1.9','回答版本独立代码操作'),@('1.12','对比代码折叠与换行'))){
  foreach($scale in '1','1.25','1.5','2'){
    $dpr=[double]::Parse($scale,[Globalization.CultureInfo]::InvariantCulture)
    foreach($theme in '浅色','深色'){
      $dir=Join-Path $Root "$($item[0])/$scale"
      $png=@(Get-ChildItem -LiteralPath $dir -Filter "*-$theme-$($item[1]).png")
      if($png.Count -ne 1){throw "Missing or duplicate image $dir $theme"}
      $code=if($theme -eq '浅色'){0xf0efea}else{0x1f1f1f}
      # At 125% a half-pixel edge is blended across two pixels. Count
      # pixels nearest to the background, including the blended midpoint.
      $light=$theme -eq '浅色'
      $bmp=[Drawing.Bitmap]::new($png[0].FullName)
      $samples=@{}
      try{
        $mid=[int]($bmp.Width/2)
        for($y=0;$y -lt $bmp.Height;$y++){
          # Ignore text and corners. Only sample parallel, solid code surfaces.
          if(($bmp.GetPixel(($mid-[int](22*$dpr)),$y).ToArgb() -band 0xffffff) -ne $code){continue}
          if(($bmp.GetPixel(($mid+[int](22*$dpr)),$y).ToArgb() -band 0xffffff) -ne $code){continue}
          $hex=for($x=$mid-44;$x -le $mid+44;$x++){
            $r=$bmp.GetPixel($x,$y).R
            if([Math]::Abs($x-$mid) -le 3 -and (($light -and $r -lt 245) -or (!$light -and $r -gt 43))){'D'}
            elseif(($light -and $r -ge 248) -or (!$light -and $r -ge 34)){'B'}else{'C'}
          }
          if(($hex -join '') -match 'C{3,}(B{5,})(D{1,2})(B{5,})C{3,}'){
            $key=@($Matches[1].Length,$Matches[3].Length,$Matches[2].Length) -join '/'
            $samples[$key]++
          }
        }
      }finally{$bmp.Dispose()}
      $result=$samples.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 1
      if($result.Value -lt 5){throw "No usable rows $($png[0].Name) at $scale"}
      "$($item[0]) $theme $scale left/right/stroke px $($result.Key) sampled rows $($result.Value)"
      if(!$Baseline -and !$result.Key.StartsWith("$($dpr*12)/$($dpr*12)/")){throw 'Unexpected code gaps'}
    }
  }
}
