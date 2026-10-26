import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

function load(source, name, context) {
  const start=source.indexOf('function '+name+'(');
  assert.ok(start>=0,name);
  vm.runInContext(source.slice(start,source.indexOf('\n}',start)+2),context);
}

for (const file of ['immuvi-command-center.html','public/immuvi-command-center.html']) {
  test(`${file}: Review is not silently reset or promoted`,async()=>{
    const source=await readFile(file,'utf8');
    const ctx=vm.createContext({});
    load(source,'mapClickUpStatus',ctx);
    for(const [input,expected] of Object.entries({review:'Review',' REVIEW ':'Review',
      'ready to launch':'Ready to Launch',ready:'Ready to Launch',untested:'Untested',
      assigned:'Assigned',approved:'Approved','in production':'In Production',
      testing:'Testing','in review':'Testing',winner:'Winner','mild winner':'Mild Winner',
      loser:'Loser',closed:'Loser',complete:'Complete',scale:'Scale'})) {
      assert.equal(ctx.mapClickUpStatus(input),expected);
    }
    assert.equal(ctx.mapClickUpStatus(null),'Untested');
    load(source,'_apStatusVariant',ctx);
    assert.equal(ctx._apStatusVariant('Review').label,'Review');
    assert.match(source,/let STATUSES = \[[^\n]*'Review'/);
  });

  test(`${file}: ready-image shortcut uses existing filters without promoting data`,async()=>{
    const source=await readFile(file,'utf8');
    let saves=0,renders=0;
    const filters={dateMode:'window',datePreset:'today',dateFrom:1,dateTo:2,
      statuses:['Review'],adTypes:['Video'],funnels:[],sources:[],taskQuery:'',
      includeAdopted:false,showDismissed:false,hygieneOnly:true,anomaliesOnly:true,tileToggles:['today:ready']};
    const ctx=vm.createContext({_apState:{filters,pulseCustomRange:{start:1},selected:{},selectedOnly:false},
      _apSaveState:()=>saves++,renderActionPlan:()=>renders++,
      _apDateRange:()=>null,_apIsDismissed:()=>false});
    load(source,'showApReadyImages',ctx);
    load(source,'apApplyFilters',ctx);
    ctx.showApReadyImages();
    assert.equal(saves,1);assert.equal(renders,1);
    assert.equal(filters.datePreset,'all');
    assert.equal(filters.includeAdopted,false);assert.equal(filters.showDismissed,false);
    const rows=[['Photo','Ready to Launch'],['Carousel','Ready to Launch'],
      ['Video','Ready to Launch'],['Photo','Review'],['Photo','Untested'],
      ['Photo','Testing'],['Photo','Winner']].map(([adType,status],i)=>({
        act:{id:String(i)},display:{adType,status,title:'Photo '+i,driveLink:'https://example.com/files'},
        source:{kind:'manual'},age:{state:'neutral'},producer:{status:'done'}}));
    const before=JSON.stringify(rows);
    assert.deepEqual(Array.from(ctx.apApplyFilters(rows),r=>r.act.id),['0','1']);
    assert.equal(JSON.stringify(rows),before);
    filters.taskQuery='missing';assert.equal(ctx.apApplyFilters(rows).length,0);
    filters.taskQuery='';filters.funnels=['MOF'];assert.equal(ctx.apApplyFilters(rows).length,0);
  });
}

test('published producer instructions match and require verified status handoff',async()=>{
  const source=await readFile('team-skill/immuvi-creative-producer/SKILL.md','utf8');
  assert.equal(await readFile('public/team-skill/immuvi-creative-producer/SKILL.md','utf8'),source);
  assert.match(source,/Do not substitute `Review`, `Untested`, `Approved`/);
  assert.match(source,/re-fetch that same task to confirm/);
  assert.match(source,/If the user explicitly requested an editor-review stage, preserve that request/);
  assert.match(source,/never use the inspiration folder as completion evidence/);
});
