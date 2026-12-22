  // 新手只走常用任务，分区说明从当前页发起。两者复用同一控件定位和文案。
  const sections = {
    narrative: [tourCopy.mapNarrative, [
      ['schemes','schemes',titleOf('schemes'),tourCopy.storySetup],
      ['preference','agency',titleOf('agency'),tourCopy.preferenceText],
      ['pace','pace',titleOf('pace'),tourCopy.paceTip],
      ['person','pov dual echo',tourCopy.viewTitle,tourCopy.viewTip],
    ]],
    style: [tourCopy.mapStyle, [
      ['writing','style1 style2 style3 style4 style5',tourCopy.styleTitle,tourCopy.styleTip],
      ['words','words .word-range',tourCopy.wordTitle,tourCopy.wordText],
      ['craft','dialogue natural persona',tourCopy.craftTitle,tourCopy.craftTip],
    ]],
    intimate: [tourCopy.mapIntimate, [
      ['intimateChoice','intBase intChoices',titleOf('intChoices'),tourCopy.intChoice],
      ['intimatePrefs','intBdsm intPref',tourCopy.intPrefsTitle,tourCopy.intPrefs],
    ]],
    reader: [tourCopy.mapReader, [
      ['readTheme','theme tavernLook',titleOf('tavernLook'),tourCopy.readTheme],
      ['nativeBox','native',titleOf('native'),tourCopy.nativeTip],
      ['visual','rx014 clock options',tourCopy.readViewTitle,tourCopy.readVisual],
      ['mind','mind slateShow',tourCopy.readMindTitle,tourCopy.readMind],
      ['readParts','rx016 rx003 rx018 rx013 rx005 rx019 rx015 rx017 rx009 rx010 rx011',titleOf('formatExtras'),tourCopy.readParts],
    ]],
    memory: [tourCopy.mapMemory, [
      ['archiveAuto','manual auto',titleOf('auto'),tourCopy.archiveAuto],
      ['size','side batch keep',tourCopy.sizeTitle,tourCopy.sizeText],
      ['memorySend','long clean scenes',tourCopy.memorySendTitle,tourCopy.memorySend],
      ['search','semantic',tourCopy.searchTitle,tourCopy.searchText],
      ['summary','brief rx001 rx012 rx002',tourCopy.memoryExtrasTitle,tourCopy.memoryExtras],
    ]],
    album: [tourCopy.mapAlbum, [
      ['book','.album-top .album-story',tourCopy.bookTitle,tourCopy.bookText],
      ['people','people',tourCopy.people,tourCopy.albumFields],
      ['rule','mainRule',tourCopy.main,tourCopy.albumRule],
    ]],
    engine: [tourCopy.mapEngine, [
      ['generate','receipt',tourCopy.generateTitle,tourCopy.generateText],
      ['retryHelp','formatRepair retry',tourCopy.modelRetryTitle,tourCopy.modelRetry],
      ['reasoning','slate slateOnly effort',tourCopy.modelEffortTitle,tourCopy.modelEffort],
      ['limit','limit',titleOf('limit'),tourCopy.modelBudget],
      ['sampling','temp topP startCue',tourCopy.samplingTitle,tourCopy.sampling],
    ]],
    wake: [tourCopy.mapWake, [
      ['replay','guide',tourCopy.doorTitle,tourCopy.doorsReplay],
      ['entry','wand bar float top',tourCopy.entryTitle,tourCopy.entryText],
    ]],
    tools: [tourCopy.mapTools, [
      ['mode','protocol isolate context retrieval',titleOf('protocol'),tourCopy.messageMode],
      ['tools','toolForms toolBody toolSession toolContext forwardEffort toolHistory',tourCopy.toolsTitle,tourCopy.toolsTip],
      ['world','deepWorld keepState',tourCopy.worldTitle,tourCopy.worldTip],
      ['card','mvu rx004',tourCopy.cardTitle,tourCopy.cardTip],
      ['updates','restore updates',tourCopy.updatesTitle,tourCopy.updatesTip],
    ]],
  };
  const detailsFor = page => sections[page][1].map(([id,keys,title,text]) =>
    ({id, page, keys:keys.split(' '), title, text}));
  function getTask(page,id,phase) {
    return {...detailsFor(page).find(s=>s.id===id),phase};
  }
  const tasks = [
    {id:'appearance',phase:1,title:tourCopy.appearanceTitle},
    {id:'doors',phase:2,title:tourCopy.doorsTitle},
    {id:'intro',phase:2,title:tourCopy.welcome},
    {...getTask('narrative','preference',3),title:titleOf('narrative')+' · '+titleOf('agency')},
    {id:'enter-style',phase:4,page:'style',gate:true,icon:'style',title:titleOf('style'),text:tourCopy.styleIntro},
    getTask('style','words',4),
    {id:'quick',phase:5,title:tourCopy.quickTitle},
    {id:'finish',phase:6,title:tourCopy.finishCleanTitle,text:tourCopy.finishClean},
  ];
  const invitation = {id:'invitation',title:tourCopy.againTitle,text:tourCopy.again};
  let steps=tasks, section='', preferredDoor='', finishedWithChanges=false;
  const indexOfStep = id => steps.findIndex(s=>s.id===id);
  const current = () => returning ? invitation : steps[step];
  const lastStep = () => step===steps.length-1;
  const standalone = id => ['invitation','appearance','doors','quick'].includes(id);
  const two = n => String(n).padStart(2,'0');
  const panel = () => D.getElementById(HOST_ID)?.shadowRoot?.querySelector('dialog.hub[open]');
  const tab = (p,id) => p?.querySelector('[data-act="tab|' + id + '"]');
  const part = (p,id) => p?.querySelector('[data-setting="' + id + '"]');
  const dirty = p => !!p?.querySelector('.foot-summary .tag.brass');
  const helpFor = {
    bar: tourCopy.introBar, wand: tourCopy.introWand, float: tourCopy.introFloat, top: tourCopy.introTop,
    wandItem: tourCopy.introWandItem,
  };
  const door = id => id === 'wandItem' ? D.getElementById('hemini_ext_menu_item') : heminiEntrances.target(id);
  const foregroundWindow = () => D.querySelector('#' + SUMMARY_HOST_ID + ',#hemini-models-host,#hemini-protocol-host,dialog[open]') ||
    D.getElementById(HOST_ID)?.shadowRoot?.querySelector('dialog[open]:not(.hub)');
  const action = (k,label,cls='plain') =>
    '<button type="button" class="' + cls + '" data-g="' + k + '">' + esc(label) + '</button>';
