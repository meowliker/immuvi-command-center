import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {validatePersonalResult} from '../tools/personal-worker-result.mjs';

const url='https://docs.google.com/document/d/synthetic_document/edit?usp=sharing';
const body='A written script with an objection hook, a benefit and a proposed call to action.';
const hash=createHash('sha256').update(body).digest('hex');
const context={ins_id:'DOC-TEST',product_id:'synthetic',source_url:url,no_brief:true,angles:[],personas:[]};
function result(){return {...context,duration_seconds:0,frames_extracted:0,
  metadata:{source_url:url,media_sha256:hash,body_text:body,caption_transcript:'',caption_timeline:[],
    evidence_summary:'Read the complete written script, not recorded narration or verified video.',
    text_evidence:{source_url:url,document_id:'synthetic_document',body_sha256:hash,title:'Example',body,
      retrieved_at:'2026-11-18T00:00:00Z',retrieval_method:'google_docs_export'}},
  classification:{brand:'Example',angle:'Benefit',persona:'Audience',hook_type:'Objection',
    creative_structure:'Problem/Solution',production_style:'Written Script',funnel_type:'TOF',
    photo_video:'Text',media_kind:'text',voice_over:'No voice over',voice_over_timeline:[]},brief:{},markdown:''};}

test('document artifact retains complete evidence without creating taxonomy or No Brief scripts',()=>{
  const saved=validatePersonalResult(result(),context);
  assert.equal(saved.patch.bodyCopy,body);
  assert.equal(saved.patch.adType,'Text');
  assert.equal(saved.patch._angleScope,'inspiration');
  assert.equal(saved.patch.nextAdScripts,undefined);
  assert.equal(saved.patch._clickupDocPageUrl,undefined);
});
test('document source, checksum, actual text, and no invented media are enforced',()=>{
  for(const change of [r=>r.metadata.text_evidence.document_id='wrong',r=>r.metadata.text_evidence.body+='changed',
    r=>r.metadata.body_text='wrong',r=>r.metadata.media_sha256='0'.repeat(64),
    r=>r.metadata.text_evidence.retrieval_method='web_reader',r=>r.metadata.caption_transcript='invented',
    r=>r.classification.voice_over='recorded speech',r=>r.duration_seconds=28,r=>r.frames_extracted=1,
    r=>r.classification.production_style='Text Post',r=>r.product_id='another']){
    const r=result();change(r);assert.throws(()=>validatePersonalResult(r,context));
  }
  assert.throws(()=>validatePersonalResult(result(),{...context,no_brief:false}),/brief/i);
});
test('generic websites and spoofed Docs hosts do not acquire document support',()=>{
  for(const source_url of [url.replace('docs.google.com','docs.google.com.evil.test'),url.replace('https:','http:'),
    'https://example.test/document/d/synthetic_document/edit']){
    const r=result();r.source_url=source_url;r.metadata.source_url=source_url;r.metadata.text_evidence.source_url=source_url;
    assert.throws(()=>validatePersonalResult(r,{...context,source_url}));
  }
});
