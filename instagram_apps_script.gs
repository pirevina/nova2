/**
 * NOVA ETÜT SALONU — OTOMATİK INSTAGRAM SON 3 GÖNDERİ KÖPRÜSÜ
 * -------------------------------------------------------------------------
 * Instagram Graph API üzerinden @nova.etutmerkezi hesabının son 3 gönderisini
 * (fotoğraf, Reels veya karusel) otomatik çeker, 3 saat önbellekler ve web
 * sitesine güvenli JSON olarak sunar. Token tarayıcıda ASLA görünmez.
 *
 * KURULUM (1 KEZ — ~5 DAKİKA):
 * 1) @nova.etutmerkezi hesabının Instagram uygulamasından
 *    "Profesyonel Hesap (İşletme veya İçerik Üreticisi)" olduğundan emin olun.
 * 2) developers.facebook.com > Uygulama Oluştur > "Instagram" ürününü ekleyin
 *    ve @nova.etutmerkezi için bir Access Token (uzun ömürlü, 60 günlük) alın.
 * 3) script.google.com'da yeni proje açıp bu kodu yapıştırın.
 *    Proje Ayarları > Komut Dosyası Özellikleri (Script Properties) alanına:
 *      - IG_ACCESS_TOKEN : <Instagram Access Token>
 *    ekleyin.
 * 4) Dağıt > Yeni Dağıtım > Web Uygulaması (Yürütme: Ben, Erişim: Herkes).
 *    Çıkan URL'yi index.html içindeki NOVA_INSTAGRAM_API satırına yapıştırın.
 * 5) (Önemli) Sol menüden Tetikleyiciler (Triggers) > Tetikleyici Ekle:
 *      - Fonksiyon: refreshInstagramToken
 *      - Zaman odaklı: Aylık (her ayın 1'inde)
 *    Böylece 60 günlük token her ay otomatik yenilenir ve hiç kopmaz.
 */

var IG_PROFILE_URL = 'https://www.instagram.com/nova.etutmerkezi/';
var IG_CACHE_KEY = 'nova_ig_posts_v1';
var IG_CACHE_SECONDS = 10800; // 3 saat

function doGet(e) {
  try {
    var forceRefresh = e && e.parameter && e.parameter.refresh === '1';
    var cache = CacheService.getScriptCache();

    if (!forceRefresh) {
      var cached = cache.get(IG_CACHE_KEY);
      if (cached) {
        return jsonOut_(JSON.parse(cached));
      }
    }

    var props = PropertiesService.getScriptProperties();
    var token = props.getProperty('IG_ACCESS_TOKEN');

    if (!token) {
      return jsonOut_({
        ok: false,
        error: 'IG_ACCESS_TOKEN tanımlı değil.',
        profileUrl: IG_PROFILE_URL
      });
    }

    var url = 'https://graph.instagram.com/me/media'
      + '?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp'
      + '&limit=6'
      + '&access_token=' + encodeURIComponent(token);

    var resp = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) {
      return jsonOut_({
        ok: false,
        error: 'Instagram API hatası: HTTP ' + resp.getResponseCode(),
        profileUrl: IG_PROFILE_URL
      });
    }

    var json = JSON.parse(resp.getContentText());
    var rawPosts = Array.isArray(json.data) ? json.data : [];

    var posts = rawPosts.slice(0, 3).map(function(p) {
      var isVideo = (p.media_type === 'VIDEO');
      return {
        id: p.id || '',
        type: p.media_type || 'IMAGE',
        image: isVideo ? (p.thumbnail_url || p.media_url || '') : (p.media_url || p.thumbnail_url || ''),
        caption: (p.caption || '').trim(),
        permalink: p.permalink || IG_PROFILE_URL,
        timestamp: p.timestamp || ''
      };
    }).filter(function(p) { return Boolean(p.image); });

    var payload = {
      ok: true,
      username: 'nova.etutmerkezi',
      profileUrl: IG_PROFILE_URL,
      updatedAt: new Date().toISOString(),
      posts: posts
    };

    cache.put(IG_CACHE_KEY, JSON.stringify(payload), IG_CACHE_SECONDS);
    return jsonOut_(payload);
  } catch (err) {
    return jsonOut_({
      ok: false,
      error: String(err && err.message ? err.message : err),
      profileUrl: IG_PROFILE_URL
    });
  }
}

/**
 * 60 günlük uzun ömürlü Instagram token'ını otomatik yeniler.
 * Apps Script > Tetikleyiciler menüsünden ayda 1 kez çalışacak şekilde ayarlayın.
 */
function refreshInstagramToken() {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('IG_ACCESS_TOKEN');
  if (!token) throw new Error('IG_ACCESS_TOKEN tanımlı değil.');

  var url = 'https://graph.instagram.com/refresh_access_token'
    + '?grant_type=ig_refresh_token'
    + '&access_token=' + encodeURIComponent(token);

  var resp = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) {
    throw new Error('Token yenileme hatası: HTTP ' + resp.getResponseCode() + ' — ' + resp.getContentText());
  }
  var data = JSON.parse(resp.getContentText());
  if (data.access_token) {
    props.setProperty('IG_ACCESS_TOKEN', data.access_token);
    Logger.log('Instagram token başarıyla yenilendi.');
  }
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
