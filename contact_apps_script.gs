/**
 * ============================================================================
 * NOVA ETÜT SALONU — İLETİŞİM & ÜCRETSİZ TANIŞMA FORMU KÖPRÜSÜ (BAĞIMSIZ)
 * ============================================================================
 * Bu dosya, admin panelinden tamamen bağımsızdır. Yalnızca web sitesindeki
 * "Ücretsiz Tanışma Ziyareti / Deneme Günü" formunu Google E-Tablo'ya kaydeder
 * ve işletme e-postasına WhatsApp hızlı dönüş butonlu HTML bildirim gönderir.
 *
 * KURULUM ADIMLARI (5 DAKİKA):
 * 1. Google Drive'da yeni bir Google E-Tablo (Sheets) oluşturun.
 * 2. Üst menüden Uzantılar > Apps Komut Dosyası (Apps Script) açın.
 * 3. Bu dosyanın tüm içeriğini yapıştırıp kaydedin.
 * 4. Sol menüden Proje Ayarları (Dişli) > Komut Dosyası Özellikleri (Script Properties):
 *    - NOTIFY_EMAIL : Bildirimlerin gideceği e-posta (ör. info@nova.tr veya Gmail)
 *    - SHEET_NAME   : (İsteğe bağlı) Sayfa adı (varsayılan: Tanisma_Talepleri)
 *    - SALON_NAME   : (İsteğe bağlı) Kurum adı (varsayılan: Nova Etüt Salonu)
 * 5. Editörde "ilkKurulumTesti" fonksiyonunu 1 kez çalıştırıp izinleri onaylayın.
 * 6. Sağ üstten Dağıt > Yeni dağıtım > Web uygulaması:
 *    - Yürütme kimliği: Ben (Me)
 *    - Erişimi olanlar: Herkes (Anyone)
 * 7. Oluşan Web Uygulaması URL'sini Admin Paneli > İletişim > Form Apps Script URL alanına yapıştırın.
 * ============================================================================
 */

function doGet() {
  return jsonOut_({
    ok: true,
    service: 'Nova Etüt Salonu — İletişim Formu Köprüsü',
    status: 'active'
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut_({ ok: false, error: 'Boş istek alındı.' });
    }

    var payload = JSON.parse(e.postData.contents);

    // 1. Görünmez Honeypot Spam Koruması
    if (payload.website_url && String(payload.website_url).trim() !== '') {
      return jsonOut_({ ok: true, skipped: true });
    }

    // 2. Temel Alan Doğrulama
    var fullName = cleanText_(payload.fullName, 120);
    var phone = cleanText_(payload.phone, 40);
    var examGroup = cleanText_(payload.examGroup, 60) || 'Belirtilmedi';
    var note = cleanText_(payload.note, 1000);
    var kvkkConsent = payload.kvkkConsent === true || payload.kvkkConsent === 'true';
    var source = cleanText_(payload.source, 200) || 'Web Sitesi';

    if (fullName.length < 2) {
      return jsonOut_({ ok: false, error: 'Ad Soyad alanı zorunludur.' });
    }
    if (phone.replace(/\D/g, '').length < 10) {
      return jsonOut_({ ok: false, error: 'Geçerli bir telefon numarası girilmelidir.' });
    }
    if (!kvkkConsent) {
      return jsonOut_({ ok: false, error: 'KVKK onayı zorunludur.' });
    }

    var props = PropertiesService.getScriptProperties();
    var sheetName = props.getProperty('SHEET_NAME') || 'Tanisma_Talepleri';
    var salonName = props.getProperty('SALON_NAME') || 'Nova Etüt Salonu';
    var notifyEmail = (props.getProperty('NOTIFY_EMAIL') || '').trim();

    var nowTr = Utilities.formatDate(new Date(), 'Europe/Istanbul', 'dd.MM.yyyy HH:mm');

    // 3. Google E-Tablo'ya Kayıt
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }

    if (sheet.getLastRow() === 0) {
      sheet.appendRow([
        'Tarih / Saat',
        'Ad Soyad',
        'Telefon',
        'Sınav Grubu',
        'Not',
        'KVKK Onayı',
        'Durum',
        'Kaynak'
      ]);
      sheet.getRange(1, 1, 1, 8).setFontWeight('bold').setBackground('#0B1220').setFontColor('#FAF9F6');
      sheet.setFrozenRows(1);
    }

    sheet.appendRow([
      nowTr,
      fullName,
      "'" + phone,
      examGroup,
      note || '-',
      'Onaylandı',
      'Yeni Talep',
      source
    ]);

    // 4. İşletme E-postasına Anlık HTML Bildirim + WhatsApp Hızlı Dönüş Butonu
    if (notifyEmail) {
      var waPhone = normalizeTrPhone_(phone);
      var replyText = 'Merhaba ' + fullName + ', ' + salonName + ' ücretsiz tanışma ziyareti talebinizi aldık. ' + examGroup + ' hazırlığı ve salon ziyareti için size uygun saati netleştirelim.';
      var waLink = waPhone ? ('https://wa.me/' + waPhone + '?text=' + encodeURIComponent(replyText)) : '';
      var telLink = waPhone ? ('tel:+' + waPhone) : ('tel:' + phone.replace(/\s+/g, ''));

      var htmlBody = ''
        + '<div style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#FAF9F6;padding:24px;color:#0B1220;">'
        + '  <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E5EC;border-top:4px solid #9A742E;border-radius:6px;overflow:hidden;">'
        + '    <div style="background:#0B1220;color:#FAF9F6;padding:20px 24px;">'
        + '      <div style="font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#DFC896;margin-bottom:6px;">YENİ ÜCRETSİZ TANIŞMA TALEBİ</div>'
        + '      <div style="font-size:20px;font-weight:600;">' + escapeHtml_(fullName) + '</div>'
        + '      <div style="font-size:12px;color:#B8C2D4;margin-top:4px;">' + escapeHtml_(nowTr) + ' · ' + escapeHtml_(examGroup) + '</div>'
        + '    </div>'
        + '    <div style="padding:22px 24px;">'
        + '      <table style="width:100%;border-collapse:collapse;font-size:14px;">'
        + '        <tr><td style="padding:9px 0;border-bottom:1px solid #ECEEF2;color:#64748B;width:130px;">Ad Soyad</td><td style="padding:9px 0;border-bottom:1px solid #ECEEF2;font-weight:600;">' + escapeHtml_(fullName) + '</td></tr>'
        + '        <tr><td style="padding:9px 0;border-bottom:1px solid #ECEEF2;color:#64748B;">Telefon</td><td style="padding:9px 0;border-bottom:1px solid #ECEEF2;font-weight:600;">' + escapeHtml_(phone) + '</td></tr>'
        + '        <tr><td style="padding:9px 0;border-bottom:1px solid #ECEEF2;color:#64748B;">Sınav Grubu</td><td style="padding:9px 0;border-bottom:1px solid #ECEEF2;font-weight:600;">' + escapeHtml_(examGroup) + '</td></tr>'
        + '        <tr><td style="padding:9px 0;border-bottom:1px solid #ECEEF2;color:#64748B;vertical-align:top;">Not</td><td style="padding:9px 0;border-bottom:1px solid #ECEEF2;">' + escapeHtml_(note || 'Not belirtilmedi') + '</td></tr>'
        + '      </table>'
        + '      <div style="margin-top:22px;">'
        + (waLink ? '<a href="' + waLink + '" style="display:inline-block;background:#0F766E;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 20px;border-radius:999px;margin-right:10px;margin-bottom:8px;">WhatsApp ile Hızlı Dönüş Yap →</a>' : '')
        + '        <a href="' + telLink + '" style="display:inline-block;background:#0B1220;color:#FAF9F6;text-decoration:none;font-weight:600;font-size:14px;padding:12px 20px;border-radius:999px;margin-bottom:8px;">Hemen Ara</a>'
        + '      </div>'
        + '      <p style="margin:18px 0 0;font-size:12px;color:#707887;">Bu kayıt Google E-Tablonuzdaki "' + escapeHtml_(sheetName) + '" sayfasına otomatik olarak işlendi.</p>'
        + '    </div>'
        + '  </div>'
        + '</div>';

      MailApp.sendEmail({
        to: notifyEmail,
        subject: '[' + salonName + '] Yeni Tanışma Talebi: ' + fullName + ' (' + examGroup + ')',
        body: 'Yeni Tanışma Talebi\nAd Soyad: ' + fullName + '\nTelefon: ' + phone + '\nSınav Grubu: ' + examGroup + '\nNot: ' + (note || '-') + (waLink ? '\nWhatsApp: ' + waLink : ''),
        htmlBody: htmlBody
      });
    }

    return jsonOut_({ ok: true, recordedAt: nowTr });
  } catch (err) {
    return jsonOut_({ ok: false, error: 'Sunucu hatası: ' + err.message });
  }
}

function normalizeTrPhone_(raw) {
  var digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10 && digits.charAt(0) === '5') return '90' + digits;
  if (digits.length === 11 && digits.charAt(0) === '0') return '9' + digits;
  if (digits.length === 12 && digits.indexOf('90') === 0) return digits;
  return digits.length >= 10 ? digits : '';
}

function cleanText_(val, maxLen) {
  return String(val == null ? '' : val).replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen || 200);
}

function escapeHtml_(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Kurulum sonrası izinleri (Sheets + Mail) bir kez onaylamak için çalıştırın.
 */
function ilkKurulumTesti() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Logger.log('Bağlı E-Tablo: ' + ss.getName());
  var email = PropertiesService.getScriptProperties().getProperty('NOTIFY_EMAIL');
  Logger.log('NOTIFY_EMAIL: ' + (email || 'HENÜZ TANIMLI DEĞİL'));
}
