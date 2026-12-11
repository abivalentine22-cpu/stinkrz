import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'esbuild';
const built=await build({entryPoints:[resolve('base44/shared/cancelUnleashedOnDelete.ts')],bundle:true,write:false,format:'esm',platform:'node'});
const {cancelUnleashedOnDelete}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const user={id:'member'};
const metadata={app_id:'69faa8a3ff7324c96aef6556',user_id:user.id,plan:'unleashed'};
const grant={id:'grant',user_id:user.id,source:'stripe',livemode:true,stripe_customer_id:'cus_member',stripe_subscription_id:'sub_member',stripe_session_id:'cs_live_member'};
function fixture({open=false,foreign=false,fail=false,lostResponse=false}={}) {
 const calls=[];
 const api=async(path,method='GET',values={})=>{
  calls.push({path,method,values});
  if(fail&&method!=='GET')throw Error('Provider failure');
  if(path==='/customers/cus_member')return{id:'cus_member',livemode:true,metadata:foreign?{...metadata,user_id:'other'}:metadata};
  if(path==='/checkout/sessions')return{data:[{id:'cs_live_member',livemode:true,metadata,client_reference_id:user.id,status:open?'open':'complete',subscription:open?null:'sub_member'}]};
  if(path==='/subscriptions')return{data:[{id:'sub_member',livemode:true,metadata}]};
  if(path==='/checkout/sessions/cs_live_member/expire')return{id:'cs_live_member',livemode:true,status:'expired'};
  if(path==='/subscriptions/sub_member')return{id:'sub_member',livemode:true,metadata,status:method==='DELETE'?'canceled':'active'};
  throw Error('Unexpected '+path);
 };
 return{calls,api,grants:lostResponse?[{...grant,stripe_subscription_id:undefined,stripe_session_id:undefined}]:[grant]};
}
test('account deletion expires unfinished checkout and confirms cancellation before billing records may be removed',async()=>{
 const f=fixture({open:true});
 await cancelUnleashedOnDelete(f.grants,user,f.api);
 assert.ok(f.calls.find(c=>c.path.endsWith('/expire')&&c.method==='POST'));
 assert.ok(f.calls.find(c=>c.path==='/subscriptions/sub_member'&&c.method==='DELETE'));
});
test('deletion finds subscriptions whose checkout response was lost locally',async()=>{
 const f=fixture({lostResponse:true});
 await cancelUnleashedOnDelete(f.grants,user,f.api);
 assert.ok(f.calls.find(c=>c.path==='/subscriptions/sub_member'&&c.method==='DELETE'));
});
test('test records, manual grants and other accounts never cause live billing operations',async()=>{
 const f=fixture();
 await cancelUnleashedOnDelete([{...grant,source:'stripe_test',livemode:false},{...grant,source:'manual'},{...grant,user_id:'other'}],user,f.api);
 assert.equal(f.calls.length,0);
});
test('ownership mismatches and failed cancellation block deletion instead of leaving a renewing subscription',async()=>{
 for(const options of [{foreign:true},{fail:true}]){
  const f=fixture(options);
  await assert.rejects(cancelUnleashedOnDelete(f.grants,user,f.api));
  if(options.foreign)assert.equal(f.calls.some(c=>c.method!=='GET'),false);
 }
});
test('account handler completes billing cleanup before performing dependent deletes',async()=>{
 const source=await readFile('base44/functions/deleteAccount/entry.ts','utf8');
 assert.ok(source.indexOf('await cancelUnleashedOnDelete')<source.indexOf('await deleteRecords(entities.MessageReaction'));
});
