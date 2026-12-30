const h = require('./references/PortPilot/tests/e2e-harness');
const {fs,path,until,sleep}=h;
const {spawn}=require('node:child_process');
const load=require('node:module').createRequire(path.join(h.root,'package.json'));
const w=h.makeWorld('pp-check-');
const children=[];
let app,win;
async function open(ports){
  const env={...process.env,APPDATA:w.tmp,PORTPILOT_DETECT_ONLY_PORTS:ports.join(','),PORTPILOT_DETECT_INTERVAL_MS:'1200',PORTPILOT_MCP_PORT:String(await h.freePort())};
  delete env.ELECTRON_RUN_AS_NODE;
  app=await load('playwright')._electron.launch({executablePath:load('electron'),args:[h.root,`--user-data-dir=${w.configDir}`],cwd:h.root,env});
  await until(()=>app.windows().some(x=>x.url().includes('index.html')),20000,'UI');
  win=app.windows().find(x=>x.url().includes('index.html'));
  await win.waitForLoadState('domcontentloaded');
}
async function probe(p){try{return await (await fetch(`http://127.0.0.1:${p}`,{signal:AbortSignal.timeout(800)})).text()}catch{return null}}
function server(dir,p,relative=false){
  const child=spawn(process.execPath,[relative?'server.js':path.join(dir,'server.js'),'--port',String(p)],{cwd:dir,windowsHide:true});
  children.push(child);return child;
}
async function main(){
  const ports=await h.freePorts(3),[a,b,c]=ports;
  console.log(w.tmp,ports);
  const dirs=['商城 A','商城 B'].map((name,i)=>{
    const dir=w.mkdir(name);
    fs.writeFileSync(path.join(dir,'server.js'),`require('http').createServer((q,r)=>r.end(${JSON.stringify(name)})).listen(+process.argv[3],'127.0.0.1');setTimeout(()=>process.exit(),120000)`);
    fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({name:'shop-'+i,scripts:{dev:`node server.js --port ${ports[i]}`}}));
    return dir;
  });
  w.writeConfig({}, {freshSettings:true});
  const first=server(dirs[0],a);server(dirs[1],b);server(dirs[0],c,true);
  await open(ports);
  const history=()=>win.evaluate(()=>window.portpilot.history.list());
  await sleep(8500);
  console.log('http',await Promise.all(ports.map(probe)));
  const data=await history();
  console.log('history',data.runs?.filter(x=>ports.includes(x.port)).map(({id,port,cwd,name,command,startCommand})=>({id,port,cwd,name,command,startCommand})));
  const run=data.runs?.find(x=>x.port===a);
  console.log('UI', (await win.locator('body').innerText()).split('\n').filter(s=>ports.some(p=>s.includes(p))||s.includes('商城')));
  if(first.exitCode!==null||await probe(a)!=='商城 A')throw Error('identity');
  console.log('stop',await win.evaluate(pid=>window.portpilot.process.kill(pid),first.pid));
  await sleep(5000);
  console.log('after stop',await Promise.all(ports.map(probe)));
  await app.close();app=null;
  await open(ports);await sleep(2000);
  const saved=await history();
  console.log('reopen',saved.runs.some(r=>r.id===run?.id),saved.startable);
  if(!run||await probe(a)!==null)return;
  const again=()=>win.evaluate(id=>window.portpilot.history.startAgain(id),run.id);
  const foreign=server(dirs[1],a);
  await until(async()=>await probe(a)==='商城 B',4000,'foreign');
  console.log('conflict',await again(),await probe(a));
  foreign.kill();await sleep(700);
  const result=await again();console.log('restart',result,await probe(a));
  if(result.appId)await win.evaluate(id=>window.portpilot.process.stop(id),result.appId);
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{for(const child of children)if(child.exitCode===null)child.kill();if(app)await app.close()});
