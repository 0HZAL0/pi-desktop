import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {validateExisting,bindExisting} from './existing.mjs'
import {buildMatrix,score,flash} from './suite.mjs'
import {selectedTask} from './selected.mjs'
import {responseTimeout} from './runtime.mjs'

test('仅延长新 Excel 实例首次就绪等待，后续读写不延时',()=>{
  const args=['-NoProfile','-File','sheet.ps1','-Ledger']
  assert.equal(responseTimeout(args),60000)
  for(const op of ['read','fill'])assert.equal(responseTimeout(args,{op}),15000)
  assert.equal(responseTimeout(['-File','document.ps1']),15000)
  assert.equal(responseTimeout([]),15000)
})

test('单模型对照保留全部题目、四次重复和两套执行器，禁止混用历史模型',()=>{
  const rows=buildMatrix([flash]).map(r=>({...r,verified:true}))
  assert.equal(rows.length,200)
  assert.equal(rows.filter(r=>r.holdout).length,40)
  assert.ok(score(rows,[flash]).eligible)
  assert.throws(()=>score(rows))
  assert.throws(()=>score([...rows,rows[0]],[flash]))
  rows[3].review='未知'
  assert.ok(!score(rows,[flash]).eligible)
})

test('限制 Excel 形状，禁止公式、超长、空值和控制字符',()=>{
  const info={kind:'excel',rows:2,cols:2}
  const validate=text=>validateExisting(info,0,'background',text)
  validate('北京|25;杭州|28')
  for(const s of ['a|b','a|b;c|d;e|f','a|b;c|','a|b;c|=A1','a|b;c|+A1','a|b;c|-1',
    'a|b;c|@SUM','a|b;\nfoo|2','a|b;c|'+'x'.repeat(81)])assert.throws(()=>validate(s))
})

test('网页必须明确选中合法字段，拒绝前台动作和混入文字',async()=>{
  const info={browser:true,fields:['Text input','Textarea']}
  validateExisting(info,1,'inspect','')
  validateExisting(info,0,'background','中文 123')
  for(const index of [-1,0.1,2,'0',null,undefined])assert.throws(()=>validateExisting(info,index,'inspect',''))
  for(const action of ['type','drag','click','inspect'])assert.throws(()=>validateExisting(info,0,action,'foo'))
  await assert.rejects(bindExisting({kind:'unknown'},new AbortController().signal))
})

test('网页授权固定展示时的字段名和 RuntimeId，拒绝复用、替换及重名字段',{skip:process.platform!=='win32'},()=>{
  // Run only the picker helpers against simulated live UIA elements.
  const script=`
    $ErrorActionPreference='Stop'
    $errors=$null
    $ast=[System.Management.Automation.Language.Parser]::ParseFile($env:FF_SCRIPT,[ref]$null,[ref]$errors)
    if($errors){throw $errors[0]}
    foreach($fn in $ast.FindAll({param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -in 'BoundField','FieldChoices'},$false)){
      . ([scriptblock]::Create($fn.Extent.Text))
    }
    function Id($el){$el.key}
    function Field($doc){$doc}
    $el=@{Current=@{Name='City'};key='1.2'}
    $choice=@(FieldChoices $el)[0]
    if((BoundField $el $choice).key -ne '1.2'){throw 'unchanged field rejected'}
    function Reject($doc){
      try{$null=BoundField $doc $choice;throw 'changed field allowed'}catch{if($_.Exception.Message -ne 'Field changed'){throw}}
    }
    $el.Current.Name='Amount'
    Reject $el
    $el.Current.Name='City'
    $el.key='2.1'
    Reject $el
    $el.key='1.2'
    Reject @($el,$el)
  `
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,env:{...process.env,FF_SCRIPT:fileURLToPath(new URL('./existing.ps1',import.meta.url))}})
})

test('记事本仅对暂时不可用的读取重试，文档替换或多标签立即拒绝',{skip:process.platform!=='win32'},()=>{
  const script=String.raw`
    $ErrorActionPreference='Stop'
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    $errors=$null
    $ast=[System.Management.Automation.Language.Parser]::ParseFile($env:FF_SCRIPT,[ref]$null,[ref]$errors)
    if($errors){throw $errors[0]}
    $fn=$ast.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'ReadNotepad'},$true)
    . ([scriptblock]::Create($fn.Extent.Text))
    function Guard {}
    function Start-Sleep($Milliseconds) {}
    function Id($el){$el.key}
    $docId=1
    $el=[pscustomobject]@{key=1}
    $el|Add-Member ScriptMethod GetCurrentPattern {return @{DocumentRange=$this}}
    $el|Add-Member ScriptMethod GetText {param($limit) return ''}
    function Document {
      $script:count++
      if($script:scenario -eq 'tabs'){throw 'Multiple Notepad tabs'}
      if($script:scenario -eq 'busy' -or ($script:scenario -eq 'retry' -and $script:count -eq 1)){throw 'No unique visible document'}
      return $el
    }
    $scenario='retry';$count=0
    if((ReadNotepad 1) -cne '' -or $count -ne 2){throw 'retry failed'}
    foreach($scenario in 'busy','tabs','changed'){
      $count=0;$el.key=2
      try{$null=ReadNotepad 1;throw 'unsafe read'}catch{
        if($_.Exception.Message -notin 'Document changed','Multiple Notepad tabs','No unique visible document'){throw}
      }
      if($count -ne $(if($scenario -eq 'busy'){4}else{1})){throw 'retry count'}
    }
  `
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,env:{...process.env,FF_SCRIPT:fileURLToPath(new URL('./existing.ps1',import.meta.url))}})
})

test('既有窗口只暴露指定工具，原文不可替换，已核实的写入不可重复',async()=>{
  for(const target of ['web','excel','editor']){
    const calls=[]
    const task=selectedTask({title:'private'},'background','确认的文字',new AbortController().signal,()=>{},async(_,op)=>{
      calls.push(op)
      return op==='inspect'?{empty:true}:{verified:true,released:true}
    },target)
    assert.deepEqual([...task.targets.keys()],[target])
    const observe={target,action:'observe'}
    await assert.rejects(task.run({...observe,target:'other'}))
    const state=await task.run(observe)
    assert.doesNotMatch(JSON.stringify(state),/private/)
    const input={target,ref:state.items[0].ref,action:'fill',text:'确认的文字'}
    // Replacement errors revoke the entire task (covered in selected.test).
    await task.run(input)
    assert.deepEqual((await task.run(observe)).items,[])
    await assert.rejects(task.run(input))
    assert.deepEqual(calls,['inspect','background'])
  }
})
