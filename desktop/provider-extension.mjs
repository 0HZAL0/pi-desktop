// Receive credentials once over the private IPC pipe, outside CLI args and tool environments.
export default async function(pi){
  const providers=await new Promise((resolve,reject)=>{
    process.once('message',resolve)
    process.once('disconnect',()=>reject(Error('模型配置连接已断开')))
    process.send('providers')
  })
  process.disconnect()
  for(const {provider,config} of providers)pi.registerProvider(provider,config)
}
