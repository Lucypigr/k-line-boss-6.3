const base = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
async function init() {
	importScripts(base + "pyodide.js");
	const py = await loadPyodide({ indexURL: base });
	const [app] = await Promise.all([
		fetch("./runtime.json").then((r) => r.json()),
		py.loadPackage(["pandas", "pydantic"]),
	]);
	for (const [name, src] of Object.entries(app.files)) {
		const path = "/home/pyodide/" + name;
		py.FS.mkdirTree(path.slice(0, path.lastIndexOf("/")));
		py.FS.writeFile(path, src);
	}
	py.runPython(app.code);
	return py;
}
let ready;
onmessage = async ({ data }) => {
	try {
		ready ??= init();
		const py = await ready;
		py.globals.set("payload", JSON.stringify(data));
		postMessage({ result: JSON.parse(py.runPython(data.lab?"lab_features(payload)":data.scan?"screen(payload)":"execute(payload)")) });
	} catch (e) {
		ready = null;
		postMessage({ error: String(e).slice(-230) });
	}
};
