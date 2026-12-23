import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const site = "https://lucypigr.github.io/k-line-boss-6.3/";
const root = "pages/dist/";
const bundle = /^assets\/(index-|lab\.worker-)[\w-]+\.(js|css)$/;
function publicText(path) {
  if (!bundle.test(path) && !["index.html","release.json"].includes(path)) throw Error("Not a public entry");
  return readFileSync(root + path, "utf8");
}

// Copy matching spans by UTF-16 offset. No executable instructions in patches.
function delta(before,after) {
  const lookup = new Map(), ops = [];
  const width = 18;
  for(let i=0;i+width<=before.length;i+=3)lookup.set(before.slice(i,i+width),i);
  let begin=0;
  for(let i=0;i+width<=after.length;){
    const offset = lookup.get(after.slice(i,i+width));
    if(offset===undefined){i++;continue}
    let count=width;
    while(i+count<after.length && before[offset+count]===after[i+count])count++;
    if(begin<i)ops.push(after.slice(begin,i));
    ops.push([offset,count]);
    i+=count;
    begin=i;
  }
  if(begin<after.length)ops.push(after.slice(begin));
  return ops;
}

async function previous(path) {
  const res=await fetch(site+path,{signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error("Public baseline unavailable");
  return res.text();
}
try {
  const index=await previous("index.html");
  const previousAssets=index.match(/assets\/index-[\w-]+\.(?:js|css)/g)??[];
  const oldJs=previousAssets.find(x=>x.endsWith(".js"));
  if(oldJs!=="assets/index-deD9AJ8M.js")throw Error("Missing baseline");
  const js=await previous(oldJs);
  const oldWorker=js.match(/lab\.worker-[\w-]+\.js/)?.[0];
  if(oldWorker)previousAssets.push("assets/"+oldWorker);
  const paths=["index.html","release.json",...readdirSync(root+"assets").map(x=>"assets/"+x).filter(x=>bundle.test(x))];
  for(const path of paths){
    const type=path.match(bundle);
    const from=type?previousAssets.find(x=>x.startsWith("assets/"+type[1])&&x.endsWith(type[2])):path;
    if(!from)continue;
    const before=from===oldJs?js:from==="index.html"?index:await previous(from);
    const after=publicText(path);
    const sha=execFileSync("git",["hash-object","--stdin"],{input:after,encoding:"utf8"}).trim();
    const patch=JSON.stringify({path,from,sha,ops:delta(before,after)});
    if(patch.length>600000)throw Error('Public delta over budget');
    for(let i=0;i<patch.length;i+=1800){
      console.log("QL-PUBLIC",JSON.stringify([path,i,patch.length,patch.slice(i,i+1800)]));
    }
  }
} catch {
  console.log("Public delta unavailable. Use the full Pages artifact.");
}
