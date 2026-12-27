const {app}=require('electron')
// Windows considers our off-screen browser surface occluded and may drop input.
// Keep timer and renderer throttling enabled for idle pages.
if(process.platform==='win32')app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
