// Package the browser source, bundled course seed, Worker and Sites metadata for a deployment.
import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
// Parse the bundled seed once at build time so the Worker can insert it without a filesystem.
const regionalCourses=JSON.parse(await readFile('geelong-courses.json','utf8'));
// Associate public paths with their content types and source bytes for the Worker’s asset route.
const assets={};
for(const [path,file,type] of [['/','index.html','text/html; charset=utf-8'],['/app.js','app.js','text/javascript; charset=utf-8'],['/ambrose-ui.js','ambrose-ui.js','text/javascript; charset=utf-8'],['/course-tools.js','course-tools.js','text/javascript; charset=utf-8'],['/style.css','style.css','text/css; charset=utf-8']])assets[path]=[type,await readFile(file,'utf8')];
// Write the server entry point and copy the binding declarations and migration journal into the deployment tree.
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js','const regionalCourses='+JSON.stringify(regionalCourses)+';\nconst assets='+JSON.stringify(assets)+';\n'+await readFile('golf-courses.mjs','utf8')+'\n'+await readFile('ambrose.mjs','utf8')+'\n'+await readFile('worker.mjs','utf8'));
await cp('.openai/hosting.json','dist/.openai/hosting.json');await cp('drizzle','dist/.openai/drizzle',{recursive:true});
