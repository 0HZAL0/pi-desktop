// Run the same public comparison tasks from a freshly installed package.
// No fixture module is injected into the worker. Use a disposable local store.
import {fileURLToPath} from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import install from './cu-test-store.cjs'
import cases from './cu-cases.cjs'
import {evaluate,models,results,batchId} from './cu-eval.mjs'
const app=fileURLToPath(new URL('../',import.meta.url))
const report=path.join(app,'dist','cu-bench','installed-'+batchId+'.json')
const {store,version,digest,close}=await install()
const matrix=Object.keys(cases.tasks).map(k=>[k,'hybrid'])
const expected=matrix.length*models.length
console.log('Installed',version,digest,expected)
try{
  await evaluate(matrix,1,'installed',store)
}finally{
  await close()
  const summary={batchId,version,digest,expected,ran:results.length,passed:results.filter(r=>r.verified).length,uninstalled:true}
  fs.writeFileSync(report,JSON.stringify(summary,null,2),{flag:'wx'})
  console.log(summary)
}
