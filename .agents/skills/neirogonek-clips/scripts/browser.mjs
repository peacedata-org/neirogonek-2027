/** Технический тест декодирования в системных Chrome и Firefox. Только для готовой локальной партии. */
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
const dir = resolve(process.argv[2] || ".");
const report = JSON.parse(readFileSync(join(dir,"report.json"),"utf8"));
const ids = Object.keys(report).filter(id => /^[A-Za-z0-9_-]{11}$/.test(id) && report[id].state === "review");
if (!ids.length) throw Error("Нет подготовленных клипов");
const page = `<!DOCTYPE html><body><video muted playsinline></video><script>
async function test(id) {
  const v=document.querySelector("video");
  v.muted=true;
  const event=name=>new Promise((resolve,reject)=>{
    const ac=new AbortController();
    const done=fn=>{clearTimeout(timer);ac.abort();fn()};
    const timer=setTimeout(()=>done(()=>reject(Error("timeout: "+name))),7000);
    v.addEventListener(name,()=>done(resolve),{once:true,signal:ac.signal});
    v.addEventListener("error",()=>done(()=>reject(Error("video error: "+v.error?.code))),{once:true,signal:ac.signal});
  });
  const ready=event("loadeddata");v.src="./"+id;await ready;
  await v.play();
  const next=()=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error("frozen picture")),2500);
    v.requestVideoFrameCallback((_,frame)=>{clearTimeout(timer);resolve(frame.mediaTime)});
  });
  async function moving() {
    const a=await next();
    const until=performance.now()+2200;
    while(performance.now()<until) {
      const b=await next();
      if(b>a+0.12)return [a,b];
    }
    throw Error("frame time: "+a);
  }
  const clips=[await moving()];
  if(clips[0][0]>0.75)throw Error("late first frame");
  for (const fraction of [.5,.9,.1]) {
    const seek=event("seeked");
    const pos=v.duration*fraction;
    v.currentTime=pos;
    await seek;
    const pair=await moving();
    if(Math.abs(pair[0]-pos)>0.75)throw Error("wrong seek position");
    clips.push(pair);
  }
  v.pause();v.removeAttribute("src");v.load();
  return {ok:true,frames:clips};
}
(async()=>{
  for (const id of ${JSON.stringify(ids)}) {
    let result;
    try{result=await test(id)}catch(e){result={ok:false,error:String(e)}}
    await fetch("./status",{method:"POST",body:JSON.stringify({id,result})});
  }
})();
</script>`;
let failed=false;
for (const name of ["chrome","firefox"]) {
  const profile=mkdtempSync(join(tmpdir(),"neiro-video-"));
  const prefix="/"+crypto.randomUUID()+"/";
  const results={};
  let done;
  const finished=new Promise(resolve=>done=resolve);
  const srv=Bun.serve({hostname:"127.0.0.1",port:0,async fetch(req){
    const path=new URL(req.url).pathname;
    if(path.startsWith(prefix)){
      const id=path.slice(prefix.length);
      if(!id)return new Response(page,{headers:{"Content-Type":"text/html"}});
      if(id==="status"&&req.method==="POST"){
        const {id,result}=await req.json();
        if(ids.includes(id)){
          results[id]=result;
          console.log(name,id,result.ok?"ok":result.error);
          if(Object.keys(results).length===ids.length) done();
          return new Response("ok");
        }
      }
      if(ids.includes(id)) {
        const video=Bun.file(join(dir,id,id+".mp4"));
        const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.get("Range")||"");
        const headers={"Content-Type":"video/mp4","Accept-Ranges":"bytes"};
        if(!range)return new Response(video,{headers});
        const start=+range[1], end=Math.min(video.size-1,range[2]?+range[2]:video.size-1);
        if(start>end)return new Response(null,{status:416});
        headers["Content-Range"]="bytes "+start+"-"+end+"/"+video.size;
        return new Response(video.slice(start,end+1),{status:206,headers});
      }
    }
    return new Response("Not found",{status:404});
  }});
  let child,timer;
  try {
    const cmd=name==="chrome" ?
      [Bun.which("google-chrome-stable")||Bun.which("chromium"),"--headless","--disable-background-networking","--no-first-run","--user-data-dir="+profile]:
      [Bun.which("firefox"),"--headless","--no-remote","--profile",profile];
    if(!cmd[0])throw Error("Нет браузера "+name);
    child=Bun.spawn([...cmd,srv.url.origin+prefix],{stdout:"ignore",stderr:"ignore"});
    await Promise.race([finished,child.exited,new Promise(r=>timer=setTimeout(r,15000+ids.length*25000))]);
  } finally {
    clearTimeout(timer);
    if(child){ child.kill(); await child.exited; }
    srv.stop(true);
    rmSync(profile,{recursive:true,force:true,maxRetries:4});
    writeFileSync(join(dir,name+".json"),JSON.stringify(results,null,2));
    if(ids.some(id=>!results[id]?.ok))failed=true;
  }
}
process.exitCode=failed?1:0;
