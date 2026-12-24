const {test}=require('node:test')
const assert=require('node:assert/strict')
const pkg=require('../package.json')
const {stagedManifest}=require('../scripts/build-arm64.cjs')

test('ARM64 临时配置不加载 x64 管理员构建钩子，也不修改原配置',()=>{
  const staged=stagedManifest()
  assert.equal(staged.build.beforePack,undefined)
  assert.equal(staged.build.electronDist,undefined)
  assert.equal(staged.build.electronVersion,pkg.devDependencies.electron)
  assert.equal(pkg.build.beforePack,'./scripts/build-cu-admin.cjs')
  assert.equal(pkg.build.electronDist,'node_modules/electron/dist')
})
