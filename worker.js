const cdn="https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
self.progress=p=>postMessage({p})
let boot
async function init(){
 importScripts(cdn+"pyodide.js")
 const py=await loadPyodide({indexURL:cdn})
 const [app]=await Promise.all([fetch("./runtime.json").then(r=>r.json()),py.loadPackage(["pandas","pydantic"])])
 for(const [name,src] of Object.entries(app.files)){
  py.FS.mkdirTree("/home/pyodide/"+name.slice(0,name.lastIndexOf("/")))
  py.FS.writeFile("/home/pyodide/"+name,src)
 }
 py.runPython(app.code)
 return py
}
onmessage=async({data})=>{
 try{
  boot??=init()
  const py=await boot
  py.globals.set("payload",JSON.stringify(data.body))
  const output=JSON.parse(py.runPython("execute(payload)"))
  postMessage({id:data.id,output})
 }catch(e){postMessage({id:data.id,error:String(e).slice(-420)})}
}
