// Run the built Worker in a local HTTP adapter backed by a fresh in-memory SQLite database.
import './build.mjs';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
// Load the built Worker, run migrations in journal order and create a fictional preview administrator.
const {default:worker}=await import('./dist/server/index.js');
const sql=new DatabaseSync(':memory:');
for(const {tag} of JSON.parse(readFileSync('drizzle/meta/_journal.json','utf8')).entries)sql.exec(readFileSync('drizzle/'+tag+'.sql','utf8'));
sql.prepare("INSERT INTO players(email,name,hcp,admin) VALUES(?,?,0,1)").run('preview@example.test','preview');
// Adapt Node SQLite statements to the subset of the D1 API used by the Worker.
function prepare(query,args=[]){
 const stmt=sql.prepare(query);
 return {bind:(...values)=>prepare(query,values),first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>{const r=stmt.run(...args);return {meta:{changes:r.changes,last_row_id:r.lastInsertRowid}};}};
}
// Provide the D1-shaped binding expected by the Worker. Preview batches run each statement in order.
const DB={prepare,batch:stmts=>stmts.map(s=>s.all())};
// Choose the port from --port, then PORT, then 5173.
const args=process.argv.slice(2),index=args.indexOf('--port');
const port=Number(index>=0?args[index+1]:process.env.PORT||5173);
// Buffer the incoming HTTP request, inject the fixed preview identity, and forward it to the Worker.
// This adapter is for local development with synthetic identity and ephemeral data.
createServer(async(req,res)=>{
 try{
 const chunks=[];for await(const part of req)chunks.push(part);
 const headers=new Headers(req.headers);headers.set('oai-authenticated-user-id','preview');headers.set('oai-authenticated-user-email','preview@example.test');
 const url=(headers.get('origin')||'http://'+req.headers.host)+req.url;
 const out=await worker.fetch(new Request(url,{method:req.method,headers,body:chunks.length?Buffer.concat(chunks):undefined}),{DB});
 res.writeHead(out.status,Object.fromEntries(out.headers));res.end(Buffer.from(await out.arrayBuffer()));
 }catch{res.writeHead(500);res.end('Preview error');}
}).listen(port,'0.0.0.0');
