/**
 * Nova Etüt Salonu — Alt Sayfa Veri Senkronizasyonu (site-sync.js)
 * Panelden güncellenen iletişim, WhatsApp ve sosyal medya bilgilerini
 * tüm alt sayfalara otomatik yansıtır.
 */
(function () {
  fetch('./site-data.json?t=' + Date.now(), { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (data) {
      if (!data || !data.contact) return;
      var c = data.contact;

      if (c.whatsapp) {
        document.querySelectorAll('a[href*="wa.me/"]').forEach(function (a) {
          a.href = a.href.replace(/wa\.me\/\d+/, 'wa.me/' + encodeURIComponent(c.whatsapp));
        });
      }

      if (c.phoneRaw) {
        var telHref = 'tel:+' + String(c.phoneRaw).replace(/\D/g, '').replace(/^0/, '90');
        document.querySelectorAll('a[href^="tel:"]').forEach(function (a) {
          a.href = telHref;
          if (c.phoneDisplay && /\d{3}/.test(a.textContent)) {
            a.textContent = c.phoneDisplay;
          }
        });
      }

      if (c.instagramUrl) {
        document.querySelectorAll('a[href*="instagram.com/"]').forEach(function (a) {
          a.href = c.instagramUrl;
        });
      }
    })
    .catch(function () {});
})();
