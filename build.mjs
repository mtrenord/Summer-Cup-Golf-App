import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
const regionalCourses=JSON.parse(await readFile('geelong-courses.json','utf8'));
const assets={};
for(const [path,file,type] of [['/','index.html','text/html; charset=utf-8'],['/app.js','app.js','text/javascript; charset=utf-8'],['/style.css','style.css','text/css; charset=utf-8']])assets[path]=[type,await readFile(file,'utf8')];
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js','const regionalCourses='+JSON.stringify(regionalCourses)+';\nconst assets='+JSON.stringify(assets)+';\n'+await readFile('worker.mjs','utf8'));
await cp('.openai/hosting.json','dist/.openai/hosting.json');await cp('drizzle','dist/.openai/drizzle',{recursive:true});
