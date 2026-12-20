const fs=require('fs'); const n=+process.argv[2]; const out=fs.createWriteStream(process.argv[3]);
out.write('{"version":3,"players":[\n');
for(let i=0;i<n;i++){ out.write((i?',\n':'')+JSON.stringify({id:i,name:'Player_'+i,level:i%100,pos:{x:i*0.5,y:1.25,z:-i},inventory:[{item:'sword',qty:1},{item:'potion',qty:i%7}],alive:i%3!==0,guild:i%5?null:'Knights'},null,2)); }
out.end('\n]}\n');
