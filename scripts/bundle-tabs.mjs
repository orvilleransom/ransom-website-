// A deterministic, uncompressed ZIP of only the files needed by Load unpacked.
// Keep extension source reviewable. Never publish the repository or test fixtures.
import {readFileSync} from 'node:fs';
import {crc32} from 'node:zlib';

export function bundleTabs(){
  const files=['manifest.json','popup.html','popup.js','bridge.js','worker.js','picker.html','picker.js','motion.js','safe.js','stage.js'];
  const entries=[],directory=[];
  let start=0;
  for(const filename of files){
    const name=Buffer.from(filename);
    const data=readFileSync(new URL('../owner-extension/'+filename,import.meta.url));
    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20,4);
    local.writeUInt16LE(33,12); // DOS date 1980-01-01
    local.writeUInt32LE(crc32(data),14);
    local.writeUInt32LE(data.length,18);
    local.writeUInt32LE(data.length,22);
    local.writeUInt16LE(name.length,26);
    const record=Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50);
    record.writeUInt16LE(20,4);
    local.copy(record,6,4);
    record.writeUInt32LE(start,42);
    entries.push(local,name,data);
    directory.push(record,name);
    start+=local.length+name.length+data.length;
  }
  const footer=Buffer.alloc(22);
  footer.writeUInt32LE(0x06054b50);
  footer.writeUInt16LE(files.length,8);
  footer.writeUInt16LE(files.length,10);
  footer.writeUInt32LE(directory.reduce((sum,b)=>sum+b.length,0),12);
  footer.writeUInt32LE(start,16);
  return Buffer.concat([...entries,...directory,footer]);
}
