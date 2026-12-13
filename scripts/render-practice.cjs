// Re-create both original practice tracks, without network access or other packages.
const fs=require('node:fs'),path=require('node:path'),rhythm=require('./rhythm.js'),spec=require('../viewer/assets/asuna/stage/score.json');
const dest=path.join(__dirname,'../viewer/assets/asuna/stage/audio');
fs.mkdirSync(dest,{recursive:true});
fs.writeFileSync(path.join(dest,'../score.js'),'window.AsunaScore='+JSON.stringify(spec)+';\n');
if(process.argv.includes('--score-only'))process.exit(0);
for(const track of spec.tracks)for(const rate of [1,.5]){
 const sr=24000,arr=rhythm(track.id,track.bpm*rate,sr),bytes=arr.length*2;
 const out=Buffer.alloc(44+bytes);
 out.write('RIFF');out.writeUInt32LE(bytes+36,4);out.write('WAVEfmt ',8);
 out.writeUInt32LE(16,16);out.writeUInt16LE(1,20);out.writeUInt16LE(1,22);
 out.writeUInt32LE(sr,24);out.writeUInt32LE(sr*2,28);out.writeUInt16LE(2,32);
 out.writeUInt16LE(16,34);out.write('data',36);out.writeUInt32LE(bytes,40);
 for(let n=0;n<arr.length;n++)out.writeInt16LE(Math.round(arr[n]*32767),44+n*2);
 fs.writeFileSync(path.join(dest,track.id+(rate===1?'-practice.wav':'-slow.wav')),out);
}
