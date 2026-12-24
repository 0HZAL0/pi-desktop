import {runDesktopAgent} from '../desktop-agent/rpc.mjs'
export const runPi=(task,options)=>runDesktopAgent('computer_use',task,options)
