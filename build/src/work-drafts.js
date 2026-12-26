// 包含卡片或多张效果图的草稿超过浏览器的小存储限额时，改用本机 IndexedDB。
// 只保存准备投稿的内容。基准预设和未勾选的项目保留在当前编辑器内，不写进草稿。
const draftStore=(()=>{
  const key='hemini-workshop-draft-v2';
  const large='workshop-indexed-v1';
  let line=Promise.resolve();
  async function use(op,value) {
    return new Promise((yes,no)=>{
      const open=W.indexedDB.open('hemini-workshop-local',1);
      open.onupgradeneeded=()=>open.result.createObjectStore('draft');
      open.onerror=()=>no(open.error);
      open.onsuccess=()=>{
        const db=open.result;
        try {
          const tx=db.transaction('draft',op==='get'?'readonly':'readwrite');
          const table=tx.objectStore('draft');
          const f=op==='get'?table.get(key):op==='delete'?table.delete(key):table.put(value,key);
          tx.oncomplete=()=>{db.close();yes(f.result);};
          tx.onabort=()=>{db.close();no(tx.error);};
        } catch(e) {db.close();no(e);}
      };
    });
  }
  async function read() {
    await line;
    let data;
    try {
      const text=W.localStorage.getItem(key);
      data=text===large?await use('get'):JSON.parse(text);
    } catch {return null;}
    return data && typeof data==='object' && !Array.isArray(data)?data:{};
  }
  function write(d) {
    const copy={...d};
    line=line.then(async()=>{
      try {
        const was=W.localStorage.getItem(key);
        const len=Object.keys(copy).length;
        const big=Object.values(copy).some(x=>x.sample?.length>1000000 || x.shots?.some(q=>q.upload));
        if(!big||!W.indexedDB){
          try {
            if(len)W.localStorage.setItem(key,JSON.stringify(copy));else W.localStorage.removeItem(key);
            if(was===large)await use('delete').catch(()=>{});
            return true;
          } catch {}
        }
        await use('put',copy);
        W.localStorage.setItem(key,large);
        return true;
      } catch {
        try {W.localStorage.setItem(key,JSON.stringify(copy));return true;} catch {return false;}
      }
    });
    return line;
  }
  return {read,write};
})();
