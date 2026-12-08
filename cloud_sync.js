/* =====================================================
   AKREVA - Sinkronisasi Cloud (Supabase REST + Storage + Realtime)
   Menyelaraskan database aplikasi, profil RS, status notifikasi,
   dan berkas PDF antar semua perangkat secara otomatis.
   ===================================================== */
(function () {
  var DBKEY = "akreva_v2";
  var RSKEY = "akreva_rs";
  var DIRTYKEY = "akreva_cloud_dirty";
  var ROW_ID = "main";
  var BUCKET = "akreva-files";
  var COLS = ["patients", "users", "doctors"];
  var TOMBSTONE_TTL = 30 * 24 * 60 * 60 * 1000;

  var cfg = window.AKREVA_CLOUD || {};
  var URL_BASE = String(cfg.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  var ANON_KEY = String(cfg.SUPABASE_ANON_KEY || "").trim();
  var POLL_MS = Math.max(2500, Number(cfg.SYNC_INTERVAL_MS) || 5000);
  var ENABLED = !!(URL_BASE && ANON_KEY);

  var cloudRev = 0;
  var prevDb = null;
  var lastSyncedJson = "";
  var initialPullDone = !ENABLED;
  var pushChain = Promise.resolve();
  var pulling = false;
  var listeners = [];
  var rtChannel = null;
  var pollTimer = null;

  function clone(v) {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }

  function readLS(k, fallback) {
    try {
      var raw = localStorage.getItem(k);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeLS(k, val) {
    try { localStorage.setItem(k, JSON.stringify(val)); } catch (e) {}
  }

  function setDirty(flag) {
    try {
      if (flag) localStorage.setItem(DIRTYKEY, "1");
      else localStorage.removeItem(DIRTYKEY);
    } catch (e) {}
  }

  function isDirty() {
    try { return localStorage.getItem(DIRTYKEY) === "1"; } catch (e) { return false; }
  }

  function stripUpd(obj) {
    if (!obj || typeof obj !== "object") return obj;
    var out = {};
    var keys = Object.keys(obj).sort();
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === "_upd") continue;
      out[k] = obj[k];
    }
    return JSON.stringify(out);
  }

  function cleanDb(d) {
    if (!d || typeof d !== "object") return null;
    var out = clone(d);
    delete out._freshSeed;
    out.patients = Array.isArray(out.patients) ? out.patients : [];
    out.users = Array.isArray(out.users) ? out.users : [];
    out.doctors = Array.isArray(out.doctors) ? out.doctors : [];
    out.logs = Array.isArray(out.logs) ? out.logs : [];
    out.deleted = out.deleted && typeof out.deleted === "object" ? out.deleted : {};
    for (var i = 0; i < COLS.length; i++) {
      var c = COLS[i];
      if (!out.deleted[c] || typeof out.deleted[c] !== "object") out.deleted[c] = {};
    }
    return out;
  }

  function stampDiff(baseDb, nextDb) {
    var cur = cleanDb(nextDb);
    if (!cur) return null;
    var prev = cleanDb(baseDb);
    var now = Date.now();

    for (var i = 0; i < COLS.length; i++) {
      var col = COLS[i];
      var pMap = {};
      if (prev) {
        for (var j = 0; j < prev[col].length; j++) {
          pMap[String(prev[col][j].id)] = prev[col][j];
        }
      }
      var cMap = {};
      for (var k = 0; k < cur[col].length; k++) {
        var item = cur[col][k];
        var sid = String(item.id);
        cMap[sid] = item;
        var oldItem = pMap[sid];
        if (!oldItem) {
          if (!item._upd) item._upd = now;
          delete cur.deleted[col][sid];
        } else if (stripUpd(oldItem) !== stripUpd(item)) {
          item._upd = now;
          delete cur.deleted[col][sid];
        } else if (!item._upd && oldItem._upd) {
          item._upd = oldItem._upd;
        }
      }
      if (prev) {
        if (prev.deleted && prev.deleted[col]) {
          for (var oldDid in prev.deleted[col]) {
            if (Object.prototype.hasOwnProperty.call(prev.deleted[col], oldDid) && !cMap[oldDid]) {
              cur.deleted[col][oldDid] = Math.max(Number(cur.deleted[col][oldDid] || 0), Number(prev.deleted[col][oldDid] || 0));
            }
          }
        }
        for (var pid in pMap) {
          if (Object.prototype.hasOwnProperty.call(pMap, pid) && !cMap[pid]) {
            cur.deleted[col][pid] = now;
          }
        }
      }
      // Bersihkan tombstone lama (> 30 hari)
      for (var did in cur.deleted[col]) {
        if (Object.prototype.hasOwnProperty.call(cur.deleted[col], did)) {
          if (now - Number(cur.deleted[col][did] || 0) > TOMBSTONE_TTL) {
            delete cur.deleted[col][did];
          }
        }
      }
    }
    return cur;
  }

  function mergeDb(remoteRaw, localRaw, localIsFreshSeed) {
    var remote = cleanDb(remoteRaw);
    var local = cleanDb(localRaw);
    if (!remote) return local;
    if (!local || localIsFreshSeed) return remote;

    var out = {
      patients: [],
      users: [],
      doctors: [],
      logs: [],
      deleted: { patients: {}, users: {}, doctors: {} }
    };

    for (var i = 0; i < COLS.length; i++) {
      var col = COLS[i];
      var rDel = (remote.deleted && remote.deleted[col]) || {};
      var lDel = (local.deleted && local.deleted[col]) || {};
      var del = {};
      var k;
      for (k in rDel) if (Object.prototype.hasOwnProperty.call(rDel, k)) del[k] = Number(rDel[k]) || 0;
      for (k in lDel) if (Object.prototype.hasOwnProperty.call(lDel, k)) del[k] = Math.max(del[k] || 0, Number(lDel[k]) || 0);
      out.deleted[col] = del;

      var rMap = {}, lMap = {};
      for (var r = 0; r < remote[col].length; r++) rMap[String(remote[col][r].id)] = remote[col][r];
      for (var l = 0; l < local[col].length; l++) lMap[String(local[col][l].id)] = local[col][l];

      var seen = {};
      var pickItem = function (id) {
        var rItem = rMap[id];
        var lItem = lMap[id];
        var rUpd = rItem ? Number(rItem._upd || 0) : 0;
        var lUpd = lItem ? Number(lItem._upd || 0) : 0;
        var dTs = del[id] || 0;
        if (dTs > Math.max(rUpd, lUpd)) return null;
        if (rItem && lItem) return lUpd > rUpd ? clone(lItem) : clone(rItem);
        return clone(lItem || rItem);
      };

      if (col === "patients") {
        // Pasien baru di lokal ditaruh di atas, lalu urutan remote
        for (l = 0; l < local[col].length; l++) {
          var lid = String(local[col][l].id);
          if (!rMap[lid] && !seen[lid]) {
            seen[lid] = true;
            var it1 = pickItem(lid);
            if (it1) out[col].push(it1);
          }
        }
        for (r = 0; r < remote[col].length; r++) {
          var rid = String(remote[col][r].id);
          if (!seen[rid]) {
            seen[rid] = true;
            var it2 = pickItem(rid);
            if (it2) out[col].push(it2);
          }
        }
      } else {
        for (r = 0; r < remote[col].length; r++) {
          var rid2 = String(remote[col][r].id);
          if (!seen[rid2]) {
            seen[rid2] = true;
            var it3 = pickItem(rid2);
            if (it3) out[col].push(it3);
          }
        }
        for (l = 0; l < local[col].length; l++) {
          var lid2 = String(local[col][l].id);
          if (!seen[lid2]) {
            seen[lid2] = true;
            var it4 = pickItem(lid2);
            if (it4) out[col].push(it4);
          }
        }
      }
    }

    // Gabungkan log aktivitas tanpa duplikasi
    var logSeen = {};
    var addLogs = function (arr) {
      for (var x = 0; x < arr.length; x++) {
        var lg = arr[x];
        if (!lg) continue;
        var key = [lg.t, lg.user, lg.aksi, lg.detail].join("|");
        if (!logSeen[key]) {
          logSeen[key] = true;
          out.logs.push(clone(lg));
        }
      }
    };
    addLogs(local.logs || []);
    addLogs(remote.logs || []);
    out.logs = out.logs.slice(0, 200);

    return out;
  }

  function collectNotifFromStorage() {
    var out = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf("akreva_notif_") === 0) {
          var uname = k.slice("akreva_notif_".length);
          if (uname && uname !== "undefined") {
            out[uname] = readLS(k, {});
          }
        }
      }
    } catch (e) {}
    return out;
  }

  function writeNotifToStorage(notifMap) {
    if (!notifMap || typeof notifMap !== "object") return;
    for (var uname in notifMap) {
      if (Object.prototype.hasOwnProperty.call(notifMap, uname) && uname && uname !== "undefined") {
        writeLS("akreva_notif_" + uname, notifMap[uname] || {});
      }
    }
  }

  function mergeNotif(remoteNotif, localNotif) {
    var out = clone(remoteNotif || {});
    if (!localNotif || typeof localNotif !== "object") return out;
    for (var uname in localNotif) {
      if (!Object.prototype.hasOwnProperty.call(localNotif, uname)) continue;
      var lObj = localNotif[uname] || {};
      var rObj = out[uname] || {};
      var merged = clone(rObj);
      for (var nid in lObj) {
        if (Object.prototype.hasOwnProperty.call(lObj, nid)) {
          merged[nid] = lObj[nid];
        }
      }
      out[uname] = merged;
    }
    return out;
  }

  function mergeRs(remoteRs, localRs) {
    if (!remoteRs || typeof remoteRs !== "object" || !remoteRs.nama) return localRs ? clone(localRs) : null;
    if (!localRs || typeof localRs !== "object" || !localRs.nama) return clone(remoteRs);
    var rUpd = Number(remoteRs._upd || 0);
    var lUpd = Number(localRs._upd || 0);
    return lUpd > rUpd ? clone(localRs) : clone(remoteRs);
  }

  function buildPayload(dbObj, rsObj, notifObj) {
    return {
      db: cleanDb(dbObj),
      rs: rsObj && rsObj.nama ? clone(rsObj) : null,
      notif: notifObj || {}
    };
  }

  function headers(extra) {
    var h = {
      apikey: ANON_KEY,
      Authorization: "Bearer " + ANON_KEY
    };
    if (extra) {
      for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
    }
    return h;
  }

  async function apiGetRow(selectCols) {
    var sel = selectCols || "id,data,rev,updated_at";
    var res = await fetch(URL_BASE + "/rest/v1/akreva_sync?id=eq." + ROW_ID + "&select=" + sel, {
      method: "GET",
      headers: headers({ Accept: "application/json" }),
      cache: "no-store"
    });
    if (!res.ok) throw new Error("Supabase GET " + res.status);
    var rows = await res.json();
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function apiInsertRow(payload, keepalive) {
    var res = await fetch(URL_BASE + "/rest/v1/akreva_sync?on_conflict=id", {
      method: "POST",
      headers: headers({
        "Content-Type": "application/json",
        Prefer: "resolution=ignore-duplicates,return=representation"
      }),
      body: JSON.stringify([{ id: ROW_ID, data: payload, rev: 1, updated_at: new Date().toISOString() }]),
      keepalive: !!keepalive
    });
    if (!res.ok) throw new Error("Supabase POST " + res.status);
    var rows = await res.json();
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function apiPatchRow(payload, expectedRev, keepalive) {
    var res = await fetch(URL_BASE + "/rest/v1/akreva_sync?id=eq." + ROW_ID + "&rev=eq." + expectedRev, {
      method: "PATCH",
      headers: headers({
        "Content-Type": "application/json",
        Prefer: "return=representation"
      }),
      body: JSON.stringify({ data: payload, rev: expectedRev + 1, updated_at: new Date().toISOString() }),
      keepalive: !!keepalive
    });
    if (!res.ok) throw new Error("Supabase PATCH " + res.status);
    var rows = await res.json();
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  function applyLocalSnapshot(payload) {
    if (!payload) return;
    if (payload.db) {
      writeLS(DBKEY, payload.db);
      prevDb = clone(payload.db);
    }
    if (payload.rs) writeLS(RSKEY, payload.rs);
    if (payload.notif) writeNotifToStorage(payload.notif);
    lastSyncedJson = JSON.stringify(payload);
  }

  function emitSync(payload) {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](payload); } catch (e) {}
    }
    try {
      window.dispatchEvent(new CustomEvent("akreva:sync", { detail: payload }));
    } catch (e) {}
  }

  async function pullInternal(opts) {
    if (!ENABLED) return null;
    if (pulling) return null;
    pulling = true;
    try {
      var row = await apiGetRow();
      var rawLocalDb = readLS(DBKEY, null);
      var localFresh = !!(rawLocalDb && rawLocalDb._freshSeed);
      var localRs = readLS(RSKEY, null);
      var localNotif = collectNotifFromStorage();

      if (!row || !row.data || !row.data.db) {
        cloudRev = row ? Number(row.rev || 0) : 0;
        initialPullDone = true;
        if (rawLocalDb && (!opts || !opts.loginOnly)) {
          var initDb = stampDiff(null, rawLocalDb);
          var initPayload = buildPayload(initDb, localRs, localNotif);
          await pushPayloadCAS(initPayload, false);
        }
        return null;
      }

      var remoteData = row.data;
      var remoteRev = Number(row.rev || 1);
      var remoteJson = JSON.stringify(buildPayload(remoteData.db, remoteData.rs, remoteData.notif));

      // Jika ada perubahan lokal yang belum terkirim (offline/dirty) dan bukan fresh seed, gabungkan dulu
      if (isDirty() && rawLocalDb && !localFresh) {
        var stampedLocal = stampDiff(prevDb, rawLocalDb);
        var mergedPayload = buildPayload(
          mergeDb(remoteData.db, stampedLocal, false),
          mergeRs(remoteData.rs, localRs),
          mergeNotif(remoteData.notif, localNotif)
        );
        cloudRev = remoteRev;
        initialPullDone = true;
        applyLocalSnapshot(mergedPayload);
        await pushPayloadCAS(mergedPayload, false);
        emitSync(mergedPayload);
        return mergedPayload;
      }

      cloudRev = remoteRev;
      initialPullDone = true;

      if (remoteJson !== lastSyncedJson || localFresh || !rawLocalDb) {
        var adopted = buildPayload(
          cleanDb(remoteData.db),
          mergeRs(remoteData.rs, localFresh ? null : localRs),
          mergeNotif(remoteData.notif, localNotif)
        );
        applyLocalSnapshot(adopted);
        setDirty(false);
        emitSync(adopted);
        return adopted;
      }
      return null;
    } catch (e) {
      return null;
    } finally {
      pulling = false;
    }
  }

  async function pushPayloadCAS(payload, keepalive) {
    if (!ENABLED || !payload || !payload.db) return false;
    var jsonStr = JSON.stringify(payload);
    if (jsonStr === lastSyncedJson && !isDirty()) return true;

    for (var attempt = 0; attempt < 4; attempt++) {
      try {
        if (cloudRev === 0) {
          var existing = await apiGetRow();
          if (existing && existing.data && existing.data.db) {
            cloudRev = Number(existing.rev || 1);
            var mergedFirst = buildPayload(
              mergeDb(existing.data.db, payload.db, false),
              mergeRs(existing.data.rs, payload.rs),
              mergeNotif(existing.data.notif, payload.notif)
            );
            payload = mergedFirst;
          } else {
            var inserted = await apiInsertRow(payload, keepalive);
            if (inserted) {
              cloudRev = Number(inserted.rev || 1);
              applyLocalSnapshot(payload);
              setDirty(false);
              return true;
            }
            continue;
          }
        }

        var updated = await apiPatchRow(payload, cloudRev, keepalive);
        if (updated) {
          cloudRev = Number(updated.rev || (cloudRev + 1));
          applyLocalSnapshot(payload);
          setDirty(false);
          return true;
        }

        // Konflik revisi (device lain menulis lebih dulu): ambil versi terbaru lalu gabungkan
        var latest = await apiGetRow();
        if (!latest || !latest.data || !latest.data.db) {
          cloudRev = 0;
          continue;
        }
        cloudRev = Number(latest.rev || 1);
        payload = buildPayload(
          mergeDb(latest.data.db, payload.db, false),
          mergeRs(latest.data.rs, payload.rs),
          mergeNotif(latest.data.notif, payload.notif)
        );
        applyLocalSnapshot(payload);
        emitSync(payload);
      } catch (e) {
        setDirty(true);
        return false;
      }
    }
    setDirty(true);
    return false;
  }

  function queuePush(dbObj, opts) {
    if (!ENABLED) return Promise.resolve(false);
    var keepalive = !!(opts && opts.keepalive);
    var force = !!(opts && opts.force);

    var rawDb = dbObj || readLS(DBKEY, null);
    if (!rawDb) return Promise.resolve(false);

    var isFresh = !!rawDb._freshSeed;
    if (isFresh && !initialPullDone && !force) {
      return Promise.resolve(false);
    }

    var stamped = stampDiff(prevDb, rawDb);
    writeLS(DBKEY, stamped);
    prevDb = clone(stamped);

    var rsObj = readLS(RSKEY, null);
    var notifObj = collectNotifFromStorage();
    var payload = buildPayload(stamped, rsObj, notifObj);
    var pJson = JSON.stringify(payload);
    if (pJson === lastSyncedJson && !isDirty() && !force) {
      return Promise.resolve(true);
    }
    setDirty(true);

    pushChain = pushChain.then(function () {
      return pushPayloadCAS(payload, keepalive);
    });
    return pushChain;
  }

  async function checkUpdates() {
    if (!ENABLED || pulling) return;
    if (isDirty()) {
      await pullInternal();
      return;
    }
    try {
      var head = await apiGetRow("rev");
      if (!head) {
        if (!initialPullDone) await pullInternal();
        return;
      }
      var r = Number(head.rev || 0);
      if (!initialPullDone || r !== cloudRev) {
        await pullInternal();
      }
    } catch (e) {}
  }

  function startRealtime() {
    if (!ENABLED || rtChannel) return;
    if (window.supabase && typeof window.supabase.createClient === "function") {
      try {
        var client = window.supabase.createClient(URL_BASE, ANON_KEY, {
          auth: { persistSession: false, autoRefreshToken: false }
        });
        rtChannel = client
          .channel("akreva-sync-main")
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "akreva_sync", filter: "id=eq." + ROW_ID },
            function (msg) {
              var nr = msg && msg.new && Number(msg.new.rev || 0);
              if (!nr || nr !== cloudRev) pullInternal();
            }
          )
          .subscribe();
      } catch (e) {}
    }

    if (!pollTimer) {
      pollTimer = setInterval(checkUpdates, POLL_MS);
      window.addEventListener("focus", checkUpdates);
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden) checkUpdates();
      });
      window.addEventListener("online", checkUpdates);
    }
  }

  function safeFilePath(key) {
    var bytes;
    if (typeof TextEncoder !== "undefined") {
      bytes = new TextEncoder().encode(String(key));
    } else {
      var s = unescape(encodeURIComponent(String(key)));
      bytes = [];
      for (var i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
    }
    var hex = "";
    for (var j = 0; j < bytes.length; j++) {
      hex += ("0" + bytes[j].toString(16)).slice(-2);
    }
    return hex + ".pdf";
  }

  async function uploadFile(key, blob) {
    if (!ENABLED || !blob) return false;
    try {
      var res = await fetch(URL_BASE + "/storage/v1/object/" + BUCKET + "/" + safeFilePath(key), {
        method: "POST",
        headers: headers({
          "Content-Type": blob.type || "application/pdf",
          "x-upsert": "true"
        }),
        body: blob
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  }

  async function downloadFile(key) {
    if (!ENABLED) return null;
    try {
      var res = await fetch(URL_BASE + "/storage/v1/object/" + BUCKET + "/" + safeFilePath(key), {
        method: "GET",
        headers: headers(),
        cache: "no-store"
      });
      if (!res.ok) return null;
      return await res.blob();
    } catch (e) {
      return null;
    }
  }

  // Inisialisasi baseline awal dari localStorage bila ada (bukan freshSeed)
  var initLocal = readLS(DBKEY, null);
  if (initLocal && !initLocal._freshSeed) {
    prevDb = cleanDb(initLocal);
  }

  window.CloudSync = {
    isEnabled: function () { return ENABLED; },
    isReady: function () { return initialPullDone; },
    pull: pullInternal,
    push: queuePush,
    pushRS: function (rsObj) {
      if (rsObj && typeof rsObj === "object") {
        rsObj._upd = Date.now();
        writeLS(RSKEY, rsObj);
      }
      return queuePush(null, { force: true });
    },
    pushNotif: function () {
      return queuePush(null, { force: true });
    },
    startLive: startRealtime,
    checkNow: checkUpdates,
    uploadFile: uploadFile,
    downloadFile: downloadFile,
    onSync: function (fn) { if (typeof fn === "function") listeners.push(fn); }
  };
})();
