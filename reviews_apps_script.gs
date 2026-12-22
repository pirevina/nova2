/**
 * NOVA ETÜT SALONU — OTOMATİK GOOGLE HARİTALAR YORUMLARI KÖPRÜSÜ
 * -------------------------------------------------------------------------
 * Bu Google Apps Script, Google Places API (New) üzerinden işletmenin canlı
 * puanını, yorum sayısını ve son yorumlarını çekip 6 saat önbellekleyerek
 * web sitesine JSON olarak sunar. API anahtarı tarayıcıda ASLA görünmez.
 *
 * KURULUM (3 ADIM — 5 DAKİKA):
 * 1) Google Cloud Console (console.cloud.google.com) > "Places API (New)"
 *    servisini etkinleştirin ve bir API anahtarı oluşturun.
 * 2) script.google.com adresinde yeni proje açıp bu kodu yapıştırın.
 *    Proje Ayarları > Komut Dosyası Özellikleri (Script Properties) alanına:
 *      - GOOGLE_PLACES_API_KEY : <API anahtarınız>
 *    ekleyin. (İsteğe bağlı: GOOGLE_PLACE_ID değerini manuel de girebilirsiniz.)
 * 3) Üst menüden önce "findAndSavePlaceId" fonksiyonunu 1 kez çalıştırın
 *    (Nova Etüt Salonu'nun resmi Place ID'sini otomatik bulup kaydeder).
 * 4) Dağıt > Yeni Dağıtım > Web Uygulaması:
 *      - Yürütme: Ben (Me)
 *      - Erişim: Herkes (Anyone)
 *    Çıkan Web App URL'sini index.html içindeki NOVA_REVIEWS_API değişkenine yapıştırın.
 */

var MAPS_SHORT_URL = 'https://maps.app.goo.gl/WmnmSVj6D8cphxf48';
var CACHE_KEY = 'nova_google_reviews_v1';
var CACHE_SECONDS = 21600; // 6 saat (ayda ~120 istek -> ücretsiz kota içinde)

/**
 * Web sitesinden GET isteği geldiğinde canlı Google yorumlarını JSON döner.
 */
function doGet(e) {
  try {
    var forceRefresh = e && e.parameter && e.parameter.refresh === '1';
    var cache = CacheService.getScriptCache();

    if (!forceRefresh) {
      var cached = cache.get(CACHE_KEY);
      if (cached) {
        return jsonResponse(JSON.parse(cached));
      }
    }

    var props = PropertiesService.getScriptProperties();
    var apiKey = props.getProperty('GOOGLE_PLACES_API_KEY');
    var placeId = props.getProperty('GOOGLE_PLACE_ID');

    if (!apiKey) {
      return jsonResponse({
        ok: false,
        error: 'GOOGLE_PLACES_API_KEY tanımlı değil.',
        mapsUrl: MAPS_SHORT_URL
      });
    }

    if (!placeId) {
      placeId = resolvePlaceId_(apiKey);
      if (placeId) {
        props.setProperty('GOOGLE_PLACE_ID', placeId);
      }
    }

    if (!placeId) {
      return jsonResponse({
        ok: false,
        error: 'GOOGLE_PLACE_ID bulunamadı. Script Properties alanına ekleyin.',
        mapsUrl: MAPS_SHORT_URL
      });
    }

    var url = 'https://places.googleapis.com/v1/places/' + encodeURIComponent(placeId) + '?languageCode=tr';
    var resp = UrlFetchApp.fetch(url, {
      method: 'get',
      muteHttpExceptions: true,
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'displayName,rating,userRatingCount,googleMapsUri,reviews'
      }
    });

    if (resp.getResponseCode() !== 200) {
      return jsonResponse({
        ok: false,
        error: 'Places API hatası: HTTP ' + resp.getResponseCode(),
        mapsUrl: MAPS_SHORT_URL
      });
    }

    var data = JSON.parse(resp.getContentText());
    var reviews = (data.reviews || []).map(function(r) {
      var textObj = r.text || r.originalText || {};
      var author = (r.authorAttribution && r.authorAttribution.displayName) ? r.authorAttribution.displayName : 'Google Kullanıcısı';
      return {
        author: author,
        authorPhoto: (r.authorAttribution && r.authorAttribution.photoUri) ? r.authorAttribution.photoUri : '',
        rating: Number(r.rating || 5),
        relativeTime: r.relativePublishTimeDescription || '',
        publishTime: r.publishTime || '',
        text: (textObj.text || '').trim()
      };
    }).filter(function(r) {
      return r.text.length > 0 || r.rating >= 4;
    });

    var payload = {
      ok: true,
      name: (data.displayName && data.displayName.text) ? data.displayName.text : 'Nova Etüt Salonu',
      rating: typeof data.rating === 'number' ? data.rating : null,
      reviewCount: typeof data.userRatingCount === 'number' ? data.userRatingCount : reviews.length,
      mapsUrl: MAPS_SHORT_URL,
      updatedAt: new Date().toISOString(),
      reviews: reviews
    };

    cache.put(CACHE_KEY, JSON.stringify(payload), CACHE_SECONDS);
    return jsonResponse(payload);
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: String(err && err.message ? err.message : err),
      mapsUrl: MAPS_SHORT_URL
    });
  }
}

/**
 * Kurulumda 1 kez çalıştırılır: Nova Etüt Salonu'nun Place ID'sini bulup
 * Script Properties'e GOOGLE_PLACE_ID olarak kaydeder.
 */
function findAndSavePlaceId() {
  var props = PropertiesService.getScriptProperties();
  var apiKey = props.getProperty('GOOGLE_PLACES_API_KEY');
  if (!apiKey) {
    throw new Error('Önce Script Properties içine GOOGLE_PLACES_API_KEY ekleyin.');
  }
  var placeId = resolvePlaceId_(apiKey);
  if (!placeId) {
    throw new Error('Place ID otomatik bulunamadı. Google Place ID Finder ile manuel ekleyebilirsiniz.');
  }
  props.setProperty('GOOGLE_PLACE_ID', placeId);
  Logger.log('GOOGLE_PLACE_ID kaydedildi: ' + placeId);
  return placeId;
}

function resolvePlaceId_(apiKey) {
  var resp = UrlFetchApp.fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    headers: {
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress'
    },
    payload: JSON.stringify({
      textQuery: 'Nova Etüt Salonu Gültepe Batman',
      languageCode: 'tr',
      locationBias: {
        circle: {
          center: { latitude: 37.923709, longitude: 41.1408624 },
          radius: 500.0
        }
      }
    })
  });
  if (resp.getResponseCode() !== 200) return '';
  var json = JSON.parse(resp.getContentText());
  if (json.places && json.places.length > 0 && json.places[0].id) {
    return json.places[0].id;
  }
  return '';
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
