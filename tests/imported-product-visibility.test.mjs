import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const names = ['_isBoundaryQuarantinedAd', '_isBoundaryQuarantinedAction',
  '_isBoundaryQuarantinedTaxonomy', '_apNormalizeTaskNameForMatch',
  '_apActionOwnClickUpId', '_apAdOwnClickUpId', '_apActionAdNamesAgree',
  '_apActionSourceLinkLooksCorrupt', '_apResolveCellIdentity', '_apParseInspoLinksFromDesc',
  'apResolveCard', 'apResolveAllCards', 'updateTabCounts', '_productionItemFromManualAction',
  'rebuildProdFromManual', 'renderProduction', 'handleProdCardDragStart', 'handleProdDrop'];

function setup(source) {
  const elements = {};
  const effects = [];
  const context = vm.createContext({
    ADS: [], MANUAL_ACTIONS: [], ANGLES: [], PERSONAS: [], INSPIRATIONS: [], PROD: [],
    CELL_CREATIVE_ASSIGNMENTS: {}, activeProductId: 'product-a', dragState: null,
    PRODUCT_BOUNDARY_QUARANTINE: {ads: {}, actions: {}, angles: {}, personas: {}},
    _apState: {filters: {includeAdopted: false, statuses: ['Winner']}},
    _oneScaleEnsureLaunchTaskFields: task => { task.taskName = task.title; return {}; },
    apAgeStateForRow: () => ({}), _bestStatusChangeAt: () => null,
    _isDeletedAdTombstonedNow: ({adid}) => adid === 'tombstone',
    _shouldRenderTab: () => true, esc: String, escAttr: String, setTimeout: () => {},
    document: {getElementById: id => elements[id] ||= {}},
    _lazyPromoteVirtual: () => { effects.push('promote'); },
    _writeAdRowDirect: () => { effects.push('ad write'); },
    _writeManualActionRowDirect: () => { effects.push('action write'); },
    persistAdMetaDebounced: () => { effects.push('meta write'); },
    updateCreativeFieldInline: (...args) => { effects.push(args); },
    renderActionPlan: () => {},
  });
  for (const name of names) {
    const start = source.indexOf('function ' + name + '(');
    assert.ok(start >= 0, name);
    vm.runInContext(source.slice(start, source.indexOf('\n}', start) + 2), context);
  }
  return {context, elements, effects};
}

for (const file of ['immuvi-command-center.html', 'public/immuvi-command-center.html']) {
  test(`${file}: imported tasks populate counts and Production without writes or taxonomy`, async () => {
    const {context: c, elements, effects} = setup(await readFile(file, 'utf8'));
    c.ADS = Array.from({length: 115}, (_, i) => ({id: 'ad-' + i, formatName: 'PHOTO-' + i,
      _clickupId: 'task-' + i, status: i < 5 ? 'Ready to Launch' : 'Untested', adType: 'Photo'}));
    c.ADS[0]._tags = ['app-created'];
    c.ADS.push({id: 'deleted', deleted_at: '2026-01-01'}, {id: 'tombstone'},
      {id: 'foreign', _productBoundaryQuarantined: true});
    const before = JSON.stringify([c.ADS, c.MANUAL_ACTIONS, c.ANGLES, c.PERSONAS]);
    c.updateTabCounts();
    c.renderProduction();
    assert.equal(elements.actionsCount.innerHTML, 115);
    assert.equal(elements.prodCount.innerHTML, 115);
    assert.equal(elements.prodQueueCount.textContent, 110);
    assert.equal(elements.prodProgressCount.textContent, 5);
    assert.equal(elements.prodDoneCount.textContent, 0);
    assert.equal(c.PROD.length, 115);
    assert.match(elements.prodProgressBody.innerHTML, /PHOTO-0/);
    assert.equal(elements.matrixCount.innerHTML, '0/0');
    assert.equal(c.apResolveAllCards().length, 0, 'App-only preference is unchanged');
    assert.equal(JSON.stringify([c.ADS, c.MANUAL_ACTIONS, c.ANGLES, c.PERSONAS]), before);
    assert.deepEqual(effects, []);
  });

  test(`${file}: read-only inventory deduplicates stale links without healing or persistence`, async () => {
    const {context: c, effects} = setup(await readFile(file, 'utf8'));
    c.ADS = [{id: 'parent', formatName: 'PARENT'},
      {id: 'child', formatName: 'AB-001-PARENT', _clickupId: 'child-task',
        angle: 'Existing label', persona: 'Existing audience', _tags: ['app-created']}];
    c.MANUAL_ACTIONS = [{id: 'action', _dbId: 'db-action', sourceAdId: 'parent-V1',
      _clickupId: 'child-task', title: 'AB-001-PARENT'}];
    const before = JSON.stringify([c.ADS, c.MANUAL_ACTIONS, c.CELL_CREATIVE_ASSIGNMENTS]);
    const rows = c.apResolveAllCards({includeAdopted: true, readOnly: true});
    assert.equal(rows.length, 2);
    assert.equal(rows.filter(r => r.ad.id === 'child').length, 1);
    assert.equal(JSON.stringify([c.ADS, c.MANUAL_ACTIONS, c.CELL_CREATIVE_ASSIGNMENTS]), before);
    assert.deepEqual(effects, []);
    c.PRODUCT_BOUNDARY_QUARANTINE.ads.child = true;
    assert.equal(c.apResolveAllCards({includeAdopted: true, readOnly: true}).length, 1);
  });

  test(`${file}: imported Production drag targets only the current product's visible creative`, async () => {
    const {context: c, effects} = setup(await readFile(file, 'utf8'));
    c.ADS = [{id: 'ad-1', formatName: 'ONE'}];
    c.renderProduction = () => {};
    const event = {preventDefault() {}, currentTarget: {
      classList: {remove() {}}, getAttribute: () => 'in progress'}};
    for (const [id, productId] of [['va:missing', 'product-a'], ['va:ad-1', 'product-b']]) {
      c.dragState = {type: 'prod', id, productId};
      c.handleProdDrop(event);
    }
    assert.deepEqual(effects, []);
    c.dragState = {type: 'prod', id: 'va:ad-1', productId: 'product-a'};
    c.handleProdDrop(event);
    assert.deepEqual(effects, [['ad-1', 'status', 'In Production']]);
    assert.equal(c.MANUAL_ACTIONS.length, 0);
  });
}
