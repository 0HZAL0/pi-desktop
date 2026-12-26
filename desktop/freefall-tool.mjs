export function freefallTool(Type){
  return {
    description:'单窗口只提供 text。跨窗口先用 action=read 获取授权摘录，按用户要求合并。需写入时再用 action=fill 和 values 数组按顺序提供每个目标的完整单行文字。用户逐一核对后才执行。禁止凭据、保存、提交和重试。',
    parameters:Type.Object({
      action:Type.Optional(Type.String({enum:['read','fill']})),
      text:Type.Optional(Type.String({minLength:1,maxLength:180})),
      values:Type.Optional(Type.Array(Type.String({minLength:1,maxLength:180}),{minItems:1,maxItems:3}))
    },{additionalProperties:false})
  }
}
