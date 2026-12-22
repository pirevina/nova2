/**
 * ============================================================================
 * NOVA ETÜT SALONU — GİZLİ GITHUB + CLOUDFLARE PAGES BULUT YAYIN KÖPRÜSÜ (v2)
 * ============================================================================
 * Tarayıcıda kesinlikle GitHub Token veya şifre tutulmaz. Tüm sırlar yalnızca
 * Google Apps Script > Proje Ayarları > Komut Dosyası Özellikleri (Script Properties)
 * içinde saklanır.
 *
 * ZORUNLU SCRIPT PROPERTIES ANAHTARLARI:
 * - ADMIN_PASSWORD : Admin paneli giriş şifresi (en az 8 karakter önerilir)
 * - GITHUB_TOKEN   : Fine-grained GitHub PAT (İlgili depo > Contents: Read and Write)
 * - GITHUB_REPO    : "kullaniciadi/depo-adi" formatında (ör. "novaetut/nova-web")
 * - GITHUB_BRANCH  : (İsteğe bağlı) Yayın dalı (varsayılan: "main")
 *
 * YENİ ÖZELLİKLER (v2):
 * - Tek atomik commit içinde site-data.json + yüklenen sıkıştırılmış görseller (base64)
 *   + otomatik üretilen rehber makale .html dosyaları + silinen dosyalar gönderilir.
 * - Cloudflare Pages her yayın için yalnızca 1 build tetikler (~30-60 sn).
 * - GitHub commit geçmişinden tek tıkla eski sürüme geri dönme (list_history / get_backup).
 * ============================================================================
 */

var MAX_FAILED_ATTEMPTS = 5;
var LOCKOUT_SECONDS = 900; // 15 dakika kilit

function doGet() {
  return jsonRes_({
    ok: true,
    version: 2,
    service: 'Nova Etüt Salonu — Bulut Yayın Köprüsü',
    status: 'ready'
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonRes_({ ok: false, error: 'Geçersiz veya boş istek.' });
    }

    var body = JSON.parse(e.postData.contents);
    var action = String(body.action || '').trim();
    var password = String(body.password || '');

    // Brute-force koruması kontrolü
    var lockState = checkLockout_();
    if (lockState.locked) {
      return jsonRes_({
        ok: false,
        locked: true,
        error: 'Çok fazla hatalı giriş denemesi. Güvenlik nedeniyle ' + Math.ceil(lockState.remainingSec / 60) + ' dakika sonra tekrar deneyin.'
      });
    }

    var props = PropertiesService.getScriptProperties();
    var storedPass = props.getProperty('ADMIN_PASSWORD');
    if (!storedPass) {
      return jsonRes_({
        ok: false,
        error: 'Sunucu yapılandırması eksik: Script Properties içinde ADMIN_PASSWORD tanımlanmamış.'
      });
    }

    // Sabit zamanlı şifre doğrulaması
    if (!safeEqual_(password, storedPass)) {
      var fails = recordFailure_();
      var left = Math.max(0, MAX_FAILED_ATTEMPTS - fails);
      return jsonRes_({
        ok: false,
        error: left > 0
          ? ('Hatalı şifre. Kalan deneme hakkı: ' + left)
          : 'Çok fazla hatalı deneme. Panel 15 dakika süreyle kilitlendi.'
      });
    }

    clearFailures_();

    if (action === 'verify') {
      var repo = (props.getProperty('GITHUB_REPO') || '').trim();
      var token = (props.getProperty('GITHUB_TOKEN') || '').trim();
      var branch = (props.getProperty('GITHUB_BRANCH') || 'main').trim();
      return jsonRes_({
        ok: true,
        verified: true,
        version: 2,
        repoConfigured: Boolean(repo && token),
        branch: branch
      });
    }

    if (action === 'change_password') {
      var newPassword = String(body.newPassword || '').trim();
      if (newPassword.length < 8) {
        return jsonRes_({ ok: false, error: 'Yeni şifre en az 8 karakter olmalıdır.' });
      }
      props.setProperty('ADMIN_PASSWORD', newPassword);
      return jsonRes_({ ok: true, message: 'Admin şifresi güvenle güncellendi.' });
    }

    if (action === 'get_data') {
      return handleGetLiveData_(props, body.ref);
    }

    if (action === 'list_history') {
      return handleListHistory_(props);
    }

    if (action === 'publish') {
      return handleAtomicPublish_(props, body);
    }

    return jsonRes_({ ok: false, error: 'Bilinmeyen işlem: ' + action });
  } catch (err) {
    return jsonRes_({ ok: false, error: 'Köprü hatası: ' + err.message });
  }
}

/**
 * Dosya yolu güvenlik kontrolü: yalnızca proje kökündeki site-data.json,
 * assets/... görselleri ve kök *.html (islam.html hariç) dosyalarına izin verir.
 */
function isSafeRepoPath_(path) {
  var p = String(path || '').trim();
  if (!p || p.charAt(0) === '/' || p.indexOf('..') !== -1 || p.indexOf('\\') !== -1) {
    return false;
  }
  if (p === 'site-data.json') return true;
  if (/^assets\/[a-zA-Z0-9_\-\/]+\.(jpg|jpeg|png|webp)$/i.test(p)) return true;
  if (/^[a-z0-9\-]+\.html$/i.test(p) && p.toLowerCase() !== 'islam.html') return true;
  return false;
}

/**
 * GitHub Git Data API ile site-data.json + yüklenen görseller + üretilen rehber HTML dosyalarını
 * TEK BİR ATOMİK COMMIT olarak depoya gönderir (Cloudflare Pages tek build tetikler).
 */
function handleAtomicPublish_(props, body) {
  var token = (props.getProperty('GITHUB_TOKEN') || '').trim();
  var repo = (props.getProperty('GITHUB_REPO') || '').trim();
  var branch = (props.getProperty('GITHUB_BRANCH') || 'main').trim();

  if (!token || !repo) {
    return jsonRes_({
      ok: false,
      error: 'GitHub ayarları eksik: Script Properties içinde GITHUB_TOKEN ve GITHUB_REPO tanımlanmalı.'
    });
  }

  var siteDataJson = String(body.siteDataJson || '');
  try {
    JSON.parse(siteDataJson);
  } catch (e) {
    return jsonRes_({ ok: false, error: 'Geçersiz site-data.json verisi, yayın iptal edildi.' });
  }

  var files = Array.isArray(body.files) ? body.files : [];
  var deletes = Array.isArray(body.deletes) ? body.deletes : [];

  // Geriye dönük uyumluluk: tekil indexHtml gönderilmişse files içine ekle
  if (body.indexHtml && typeof body.indexHtml === 'string') {
    if (body.indexHtml.indexOf('<!DOCTYPE html>') !== -1) {
      files.push({ path: 'index.html', content: body.indexHtml, encoding: 'utf-8' });
    }
  }

  var apiBase = 'https://api.github.com/repos/' + repo;

  // 1. Mevcut branch HEAD referansını al
  var refRes = ghFetch_(apiBase + '/git/ref/heads/' + encodeURIComponent(branch), 'get', token);
  var latestCommitSha = refRes.object.sha;

  // 2. Son commit'in tree SHA değerini al
  var commitRes = ghFetch_(apiBase + '/git/commits/' + latestCommitSha, 'get', token);
  var baseTreeSha = commitRes.tree.sha;

  var treeEntries = [];

  // 3. site-data.json blob oluştur
  var dataBlob = ghFetch_(apiBase + '/git/blobs', 'post', token, {
    content: siteDataJson,
    encoding: 'utf-8'
  });
  treeEntries.push({
    path: 'site-data.json',
    mode: '100644',
    type: 'blob',
    sha: dataBlob.sha
  });

  // 4. Ek dosyalar (sıkıştırılmış görseller base64 veya üretilen rehber HTML dosyaları utf-8)
  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    if (!f || !isSafeRepoPath_(f.path)) {
      throw new Error('Güvenlik nedeniyle reddedilen dosya yolu: ' + (f && f.path));
    }
    var enc = (f.encoding === 'base64') ? 'base64' : 'utf-8';
    var blob = ghFetch_(apiBase + '/git/blobs', 'post', token, {
      content: String(f.content || ''),
      encoding: enc
    });
    treeEntries.push({
      path: f.path,
      mode: '100644',
      type: 'blob',
      sha: blob.sha
    });
  }

  // 5. Silinecek dosyalar (ör. kaldırılan rehber yazısı veya eski yüklenmiş fotoğraf)
  for (var d = 0; d < deletes.length; d++) {
    var delPath = String(deletes[d] || '').trim();
    if (!isSafeRepoPath_(delPath) || delPath === 'site-data.json' || delPath === 'index.html') {
      continue;
    }
    treeEntries.push({
      path: delPath,
      mode: '100644',
      type: 'blob',
      sha: null
    });
  }

  // 6. Yeni tree oluştur
  var newTree = ghFetch_(apiBase + '/git/trees', 'post', token, {
    base_tree: baseTreeSha,
    tree: treeEntries
  });

  // 7. Tek atomik commit oluştur
  var nowTr = Utilities.formatDate(new Date(), 'Europe/Istanbul', 'dd.MM.yyyy HH:mm');
  var commitMsg = body.commitMessage
    ? String(body.commitMessage).slice(0, 140)
    : ('Nova panel yayını (' + nowTr + ')');

  var newCommit = ghFetch_(apiBase + '/git/commits', 'post', token, {
    message: commitMsg,
    tree: newTree.sha,
    parents: [latestCommitSha]
  });

  // 8. Branch referansını yeni commit'e güncelle
  ghFetch_(apiBase + '/git/refs/heads/' + encodeURIComponent(branch), 'patch', token, {
    sha: newCommit.sha,
    force: false
  });

  return jsonRes_({
    ok: true,
    branch: branch,
    commitSha: newCommit.sha,
    committedAt: nowTr,
    fileCount: treeEntries.length,
    message: 'Değişiklikler (' + treeEntries.length + ' dosya) tek atomik commit ile yayınlandı. Cloudflare Pages yaklaşık 30–60 saniye içinde güncellenecektir.'
  });
}

/**
 * Canlı (veya belirli bir commit ref'indeki) site-data.json dosyasını doğrudan GitHub'dan okur.
 */
function handleGetLiveData_(props, customRef) {
  var token = (props.getProperty('GITHUB_TOKEN') || '').trim();
  var repo = (props.getProperty('GITHUB_REPO') || '').trim();
  var branch = (props.getProperty('GITHUB_BRANCH') || 'main').trim();
  var ref = customRef ? String(customRef).trim() : branch;

  if (!token || !repo) {
    return jsonRes_({ ok: false, error: 'GitHub ayarları eksik.' });
  }

  var url = 'https://api.github.com/repos/' + repo + '/contents/site-data.json?ref=' + encodeURIComponent(ref);
  var res = ghFetch_(url, 'get', token);
  var rawBytes = Utilities.base64Decode(String(res.content || '').replace(/\s/g, ''));
  var text = Utilities.newBlob(rawBytes).getDataAsString('UTF-8');
  return jsonRes_({ ok: true, siteData: JSON.parse(text), ref: ref });
}

/**
 * site-data.json için son 10 GitHub commit'ini listeler (tek tıkla geri alma için).
 */
function handleListHistory_(props) {
  var token = (props.getProperty('GITHUB_TOKEN') || '').trim();
  var repo = (props.getProperty('GITHUB_REPO') || '').trim();
  var branch = (props.getProperty('GITHUB_BRANCH') || 'main').trim();

  if (!token || !repo) {
    return jsonRes_({ ok: false, error: 'GitHub ayarları eksik.' });
  }

  var url = 'https://api.github.com/repos/' + repo + '/commits?path=site-data.json&sha=' + encodeURIComponent(branch) + '&per_page=10';
  var list = ghFetch_(url, 'get', token);
  var items = (Array.isArray(list) ? list : []).map(function (c) {
    return {
      sha: c.sha,
      shortSha: String(c.sha || '').slice(0, 7),
      message: (c.commit && c.commit.message) ? c.commit.message : '',
      date: (c.commit && c.commit.author && c.commit.author.date) ? c.commit.author.date : ''
    };
  });
  return jsonRes_({ ok: true, history: items });
}

function ghFetch_(url, method, token, payload) {
  var options = {
    method: method,
    muteHttpExceptions: true,
    headers: {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Nova-Etut-Cloud-Bridge'
    }
  };
  if (payload) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(payload);
  }
  var response = UrlFetchApp.fetch(url, options);
  var code = response.getResponseCode();
  var text = response.getContentText();
  var parsed = {};
  try { parsed = JSON.parse(text); } catch (e) { parsed = { message: text }; }

  if (code < 200 || code >= 300) {
    throw new Error('GitHub API hatası (' + code + '): ' + (parsed.message || 'Bilinmeyen hata'));
  }
  return parsed;
}

/* ==================== GÜVENLİK YARDIMCILARI ==================== */

function safeEqual_(a, b) {
  var s1 = String(a || '');
  var s2 = String(b || '');
  var diff = s1.length ^ s2.length;
  var len = Math.max(s1.length, s2.length);
  for (var i = 0; i < len; i++) {
    diff |= (s1.charCodeAt(i) || 0) ^ (s2.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function checkLockout_() {
  var cache = CacheService.getScriptCache();
  var lockedUntil = Number(cache.get('nova_lock_until') || 0);
  var now = Date.now();
  if (lockedUntil > now) {
    return { locked: true, remainingSec: Math.ceil((lockedUntil - now) / 1000) };
  }
  return { locked: false, remainingSec: 0 };
}

function recordFailure_() {
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('nova_fail_count') || 0) + 1;
  cache.put('nova_fail_count', String(fails), LOCKOUT_SECONDS);
  if (fails >= MAX_FAILED_ATTEMPTS) {
    cache.put('nova_lock_until', String(Date.now() + LOCKOUT_SECONDS * 1000), LOCKOUT_SECONDS);
  }
  return fails;
}

function clearFailures_() {
  var cache = CacheService.getScriptCache();
  cache.removeAll(['nova_fail_count', 'nova_lock_until']);
}

function jsonRes_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Kurulum sonrası Script Properties anahtarlarının eksiksiz olduğunu doğrulamak için çalıştırın.
 */
function kurulumKontrol() {
  var props = PropertiesService.getScriptProperties();
  var keys = ['ADMIN_PASSWORD', 'GITHUB_TOKEN', 'GITHUB_REPO', 'GITHUB_BRANCH'];
  keys.forEach(function (k) {
    var val = props.getProperty(k);
    Logger.log(k + ': ' + (val ? ('TANIMLI (' + (k.indexOf('TOKEN') !== -1 || k.indexOf('PASS') !== -1 ? '***' : val) + ')') : 'EKSİK'));
  });
}
