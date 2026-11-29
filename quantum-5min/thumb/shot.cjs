const { chromium } = require('playwright');
(async()=>{ const b=await chromium.launch(); const p=await b.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1});
  p.on('pageerror',e=>console.log('ERR',e.message));
  await p.goto('file://'+__dirname+'/thumbnail.html'); await p.waitForFunction(()=>window.DONE===true,null,{timeout:20000});
  await p.screenshot({path:__dirname+'/thumbnail.png'}); await b.close(); })();
