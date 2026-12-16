/* Hive Gestión · database layer: sql.js (SQLite compiled to WebAssembly) + IndexedDB persistence.
   First visit: the database is generated in the browser and a snapshot is stored in IndexedDB.
   Changes made in the app (sales, stock adjustments, purchase orders...) run as SQL and are also
   appended to a small journal, which is replayed on the next visit. "Reset data" clears both. */
(function (root) {
  'use strict';
  const IZ = root.IZ = root.IZ || {};
  const DB_NAME = 'izadi', STORE = 'kv';
  let SQL = null, db = null;

  function idb() {
    return new Promise((res, rej) => {
      if (!('indexedDB' in root)) { rej(new Error('no-indexeddb')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  }
  async function kvGet(key) {
    try {
      const h = await idb();
      return await new Promise((res, rej) => { const r = h.transaction(STORE).objectStore(STORE).get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    } catch (e) { return undefined; }
  }
  async function kvSet(key, val) {
    try {
      const h = await idb();
      await new Promise((res, rej) => { const tx = h.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(val, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
      return true;
    } catch (e) { console.warn('[Izadi] could not persist', e); return false; }
  }
  async function kvClear() {
    try {
      const h = await idb();
      await new Promise((res, rej) => { const tx = h.transaction(STORE, 'readwrite'); tx.objectStore(STORE).clear(); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    } catch (e) { /* ignore */ }
  }

  let journal = [];
  const saveJournal = IZ.debounce(() => kvSet(IZ.BRAND.storageKey + ':journal', journal), 300);

  IZ.db = {
    persisted: false,
    async open(onProgress) {
      SQL = await root.initSqlJs({ locateFile: (f) => 'js/vendor/' + f });
      onProgress && onProgress(0.03, 'engine');
      const snap = await kvGet(IZ.BRAND.storageKey + ':snapshot');
      if (snap && snap.byteLength > 1000) {
        db = new SQL.Database(new Uint8Array(snap));
        journal = (await kvGet(IZ.BRAND.storageKey + ':journal')) || [];
        journal.forEach((j) => { try { run(j.sql, j.params); } catch (e) { console.warn('[Izadi] journal entry skipped', e); } });
        this.persisted = true;
        onProgress && onProgress(1, 'loaded');
        return { fresh: false };
      }
      db = await IZ.generateDatabase(SQL, { asOf: IZ.date.today(), onProgress: (p, s) => onProgress && onProgress(0.05 + p * 0.9, s) });
      onProgress && onProgress(0.97, 'saving');
      journal = [];
      this.persisted = await kvSet(IZ.BRAND.storageKey + ':snapshot', db.export().buffer);
      await kvSet(IZ.BRAND.storageKey + ':journal', journal);
      onProgress && onProgress(1, 'done');
      return { fresh: true };
    },
    async reset() {
      await kvClear();
      location.reload();
    },
    raw() { return db; }
  };

  function run(sql, params) { db.run(sql, params || []); }

  /* Read helpers. Always use bound parameters, never string concatenation with user input. */
  IZ.q = function (sql, params) {
    const st = db.prepare(sql);
    try {
      if (params) st.bind(params);
      const out = [];
      while (st.step()) out.push(st.getAsObject());
      return out;
    } finally { st.free(); }
  };
  IZ.q1 = (sql, params) => IZ.q(sql, params)[0] || {};
  IZ.val = (sql, params) => { const r = IZ.q(sql, params)[0]; return r ? r[Object.keys(r)[0]] : null; };

  /* Write helper: runs a list of statements in one transaction and journals them. */
  IZ.write = function (stmts) {
    db.exec('BEGIN');
    try {
      stmts.forEach((s) => run(s[0], s[1]));
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    stmts.forEach((s) => journal.push({ sql: s[0], params: s[1] || [] }));
    saveJournal();
    IZ.emit && IZ.emit('data');
  };
  IZ.lastId = () => IZ.val('SELECT last_insert_rowid() AS id');
  /* Free SQL console: returns sql.js exec() result (columns + values) */
  IZ.execRaw = (sql) => db.exec(sql);
  IZ.journalRaw = (sql) => { journal.push({ sql, params: [] }); saveJournal(); };
  IZ.meta = (k) => IZ.val('SELECT value FROM meta WHERE key = ?', [k]);
})(typeof window !== 'undefined' ? window : globalThis);
