export function release(text){
  const badge=/\bLatest\b|最新/i.exec(text)
  return badge?[...text.slice(Math.max(0,badge.index-180),badge.index).matchAll(/\bv\d+\.\d+\.\d+\b/g)].at(-1)?.[0]:undefined
}
