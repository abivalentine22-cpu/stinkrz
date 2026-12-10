import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
let source=await readFile('src/lib/mapSurface.js','utf8');
source=source.replace(/^import .*;\n/gm,'');
const {createMapSurface}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
class Events {
 handlers=new Map();
 on(event,fn){if(!this.handlers.has(event))this.handlers.set(event,new Set());this.handlers.get(event).add(fn);return this;}
 off(event,fn){this.handlers.get(event)?.delete(fn);return this;}
 emit(event){for(const fn of this.handlers.get(event)||[])fn({});}
}
function setup(vectorMode='fail',loadTiles=true){
 const calls=[];let vectorMap;
 const container={replaceChildren(){calls.push('clear');},classList:{add(){},remove(){}}};
 class VectorMap extends Events {
  constructor(){super();if(vectorMode==='fail')throw new Error('WebGL2 unavailable');vectorMap=this;if(vectorMode==='load')queueMicrotask(()=>this.emit('load'));}
  remove(){calls.push('remove-vector');}
 }
 const vector={Map:VectorMap,Marker:class{}};
 const native=new Events();native.setView=(center,zoom)=>{calls.push(['view',center,zoom]);return native;};
 native.panTo=center=>calls.push(['pan',center]);native.flyTo=(center,zoom,opts)=>calls.push(['fly',center,zoom,opts]);native.zoomIn=()=>calls.push('zoom-in');native.zoomOut=()=>calls.push('zoom-out');native.remove=()=>calls.push('remove-raster');
 const tiles=new Events();tiles.addTo=()=>{if(loadTiles)queueMicrotask(()=>tiles.emit('tileload'));return tiles;};
 const raster={map:()=>native,tileLayer:()=>tiles,divIcon:opts=>opts,marker:()=>({setLatLng(coords){calls.push(['marker-position',coords]);},addTo(){calls.push('marker-added');},remove(){calls.push('marker-removed');}})};
 return {calls,container,vector,raster,get vectorMap(){return vectorMap;}};
}
test('WebGL failure falls back to raster tiles and preserves pins, recenter and zoom',async()=>{
 const f=setup();const surface=await createMapSurface(f.container,{vector:f.vector,raster:f.raster,timeoutMs:100});
 assert.ok(f.calls.includes('clear'));
 surface.createMarker({}).setLngLat([-122,45]).addTo(surface.map).remove();
 surface.map.setCenter([-123,46]);surface.map.flyTo({center:[-124,47],zoom:14,duration:1000});surface.map.zoomIn();surface.map.remove();
 assert.ok(f.calls.some(c=>JSON.stringify(c)===JSON.stringify(['marker-position',[45,-122]])));
 assert.ok(f.calls.some(c=>JSON.stringify(c)===JSON.stringify(['pan',[46,-123]])));
 assert.ok(f.calls.includes('marker-added'));assert.ok(f.calls.includes('marker-removed'));assert.ok(f.calls.includes('zoom-in'));assert.ok(f.calls.includes('remove-raster'));
});
test('working vector renderer is retained',async()=>{
 const f=setup('load');const surface=await createMapSurface(f.container,{vector:f.vector,raster:f.raster,timeoutMs:100});
 assert.equal(surface.map,f.vectorMap);assert.ok(!f.calls.includes('clear'));
});
test('stalled vector loading falls back and clears its renderer',async()=>{
 const f=setup('stall');await createMapSurface(f.container,{vector:f.vector,raster:f.raster,timeoutMs:5});
 assert.ok(f.calls.includes('remove-vector'));assert.ok(f.calls.includes('clear'));
});
test('unmount abort removes pending renderer without starting fallback',async()=>{
 const f=setup('stall');const controller=new AbortController();
 const work=createMapSurface(f.container,{vector:f.vector,raster:f.raster,signal:controller.signal,timeoutMs:100});
 controller.abort();await assert.rejects(work,{name:'AbortError'});
 assert.ok(f.calls.includes('remove-vector'));assert.ok(!f.calls.includes('clear'));
});
test('failed raster tiles surface an error and dispose the map',async()=>{
 const f=setup('fail',false);
 await assert.rejects(createMapSurface(f.container,{vector:f.vector,raster:f.raster,timeoutMs:5}));
 assert.ok(f.calls.includes('remove-raster'));
});
