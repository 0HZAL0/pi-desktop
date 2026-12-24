// A fixed Windows Runtime call, with PNG data only on stdin. No filenames or text in arguments.
const script=`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null=[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$method=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
function AwaitResult($operation,$type) {
  $task=$method.MakeGenericMethod($type).Invoke($null,@($operation))
  $task.GetAwaiter().GetResult()
}
$stream=New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
$writer=New-Object Windows.Storage.Streams.DataWriter($stream)
$writer.WriteBytes([Convert]::FromBase64String([Console]::In.ReadToEnd()))
$null=AwaitResult $writer.StoreAsync() ([uint32])
$stream.Seek(0)
$decoder=AwaitResult ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap=AwaitResult $decoder.GetSoftwareBitmapAsync() ([Windows.Graphics.Imaging.SoftwareBitmap])
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
$result=AwaitResult ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
[Console]::OutputEncoding=[Text.Encoding]::UTF8
`
const words=`
$words = foreach ($line in $result.Lines) {
  foreach ($word in $line.Words) {
    $r = $word.BoundingRect
    @{text=$word.Text;x=$r.X;y=$r.Y;width=$r.Width;height=$r.Height}
  }
}
[Console]::Write((ConvertTo-Json -Compress -InputObject @($words)))
`
let running=false
async function recognize(data,boxes,signal){
  if(running)throw Error('请等待当前识别完成')
  if(typeof data!=='string'||data.length>16000000||!/^[a-zA-Z0-9+/]+={0,2}$/.test(data))throw Error('请缩小图片后重试')
  const image=Buffer.from(data,'base64')
  if(image.length<24||image.readUInt32BE(0)!==0x89504e47||Math.max(image.readUInt32BE(16),image.readUInt32BE(20))>3000)throw Error('图片尺寸超限')
  running=true
  try{
    return await new Promise((resolve,reject)=>{
      const exe=require('node:path').join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
      const cmd=script+(boxes?words:'[Console]::Write($result.Text)')
      const p=require('node:child_process').execFile(exe,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(cmd,'utf16le').toString('base64')],
        {timeout:20000,maxBuffer:1024*1024,windowsHide:true,signal},(err,out)=>{
          if(err)reject(Error('本机 OCR 不可用，请检查 Windows 语言包与 PowerShell 权限'))
          else if(!out.trim())reject(Error('没有识别到文字，请换一页或更清晰的图片'))
          else resolve(out.trim())
        })
      p.stdin.on('error',()=>{})
      p.stdin.end(data)
    })
  }finally{running=false}
}
module.exports=data=>recognize(data,false)
module.exports.words=async(data,signal)=>JSON.parse(await recognize(data,true,signal))
