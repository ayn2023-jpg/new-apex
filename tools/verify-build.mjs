import {readdirSync,statSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join,extname} from 'node:path';

const roots=['dist','tools'];
const skipDirs=new Set(['vendor','assets','node_modules','.git']);
const files=[];

function walk(dir){
  for(const entry of readdirSync(dir)){
    if(skipDirs.has(entry))continue;
    const full=join(dir,entry);
    const info=statSync(full);
    if(info.isDirectory())walk(full);
    else if(extname(entry)==='.js'||extname(entry)==='.mjs')files.push(full);
  }
}

for(const root of roots)walk(root);

const required=[
  'dist/index.html',
  'dist/vendor/three.module.js',
  'dist/app.js',
  'dist/sim.js',
  'dist/manhattan.js',
  'dist/worldStreamer.js',
  'dist/world-vector.js',
];
for(const req of required){
  if(!statSync(req,{throwIfNoEntry:false})?.isFile()){
    console.error(`Missing required file: ${req}`);
    process.exit(1);
  }
}

let checked=0;
for(const file of files){
  try{
    execFileSync(process.execPath,['--check',file],{stdio:'pipe'});
    checked++;
  }catch(error){
    console.error(`Syntax error in ${file}:`);
    console.error(error.stderr?.toString()||error.message);
    process.exit(1);
  }
}
console.log(`Apex Motorworld build verification passed (${checked} JS/MJS modules checked).`);
