/********************************************************
 EYUP YATIRIM ASISTANI
 Telegram + Gemini + Altin + TEFAS Fon Analizi
 Bu surum analiz ve bildirim yapar; emir gondermez.
********************************************************/

const GEMINI_MODEL = "gemini-3.5-flash-lite";
const GOLD_URL = "https://api.gold-api.com/price/XAU";
const FX_URL = "https://open.er-api.com/v6/latest/USD";
const TEFAS_URL = "https://www.tefas.gov.tr/api/funds/fonFiyatBilgiGetir";
const FONLAR = ["GBJ", "TTE", "TI2", "MAC"];

/* GIZLI AYARLAR */

function telegramToken_() {
  const token = PropertiesService.getScriptProperties()
    .getProperty("TELEGRAM_BOT_TOKEN");

  if (!token) {
    throw new Error(
      "TELEGRAM_BOT_TOKEN ayari eksik. Proje ayarlarina ekle."
    );
  }

  return token;
}

function chatId_() {
  return PropertiesService.getScriptProperties()
    .getProperty("CHAT_ID");
}

/* 1. TELEGRAM BOT KURULUMU */

function setupBot() {
  const token = telegramToken_();

  const meResponse = UrlFetchApp.fetch(
    "https://api.telegram.org/bot" + token + "/getMe",
    { muteHttpExceptions: true }
  );

  const me = JSON.parse(meResponse.getContentText());

  if (!me.ok) {
    throw new Error("Telegram token gecersiz.");
  }

  const delResponse = UrlFetchApp.fetch(
    "https://api.telegram.org/bot" + token + "/deleteWebhook",
    {
      method: "post",
      muteHttpExceptions: true
    }
  );

  const del = JSON.parse(delResponse.getContentText());

  if (!del.ok) {
    throw new Error("Telegram webhook kapatilamadi.");
  }

  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === "pollTelegram") {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger("pollTelegram")
    .timeBased()
    .everyMinutes(1)
    .create();

  Logger.log("Telegram bot hazir: @" + me.result.username);
}

/* 2. TELEGRAM MESAJLARINI ISLE */

function pollTelegram() {
  const lock = LockService.getScriptLock();

  if (!lock.tryLock(1000)) return;

  try {
    const props = PropertiesService.getScriptProperties();
    const token = telegramToken_();
    const offset = Number(props.getProperty("TG_OFFSET") || 0);

    const response = UrlFetchApp.fetch(
      "https://api.telegram.org/bot" + token +
      "/getUpdates?offset=" + offset + "&timeout=0",
      { muteHttpExceptions: true }
    );

    const data = JSON.parse(response.getContentText());

    if (!data.ok) {
      throw new Error("Telegram: " + data.description);
    }

    data.result.forEach(function(update) {
      props.setProperty("TG_OFFSET", String(update.update_id + 1));

      if (!update.message || !update.message.text) return;

      const message = update.message;
      const chatId = String(message.chat.id);

      props.setProperty("CHAT_ID", chatId);

      const raw = message.text.trim();
      const msg = raw.toLowerCase();
      let reply = "";

      try {
        if (msg === "/start" || msg === "/help") {
          reply =
            "Eyup Yatirim Asistani hazir.\n\n" +
            "/durum - Bot durumu\n" +
            "/altin - Ons altin\n" +
            "/gram - Teorik gram altin/TL\n" +
            "/analizaltin - Gemini altin analizi\n" +
            "/fonlar - Fon performans raporu\n" +
            "/fon GBJ - Tek fon analizi\n" +
            "/gunluk - Gunluk piyasa raporu\n" +
            "/risk - Risk bilgisi\n" +
            "/sor Sorunuz - Gemini'ye soru sor\n\n" +
            "Bot otomatik alim-satim yapmaz.";
        } else if (msg === "/durum") {
          reply =
            "Bot calisiyor.\n" +
            "Otomatik emir gonderimi kapali.";
        } else if (msg === "/risk") {
          reply =
            "Fonlar ve altin deger kaybedebilir. " +
            "Gecmis performans gelecek getiriyi garanti etmez. " +
            "Bu sistem yatirim danismanligi degildir.";
        } else if (
          msg === "/altin" ||
          msg === "altin" ||
          msg === "altın"
        ) {
          const m = getMarketData_();

          reply =
            "ONS ALTIN\n" + m.ons.toFixed(2) + " USD\n\n" +
            "Bu fiyat gram altin/TL fiyati degildir.";
        } else if (
          msg === "/gram" ||
          msg === "gram" ||
          msg === "gram altin" ||
          msg === "gram altın"
        ) {
          const m = getMarketData_();

          reply =
            "TEORIK GRAM ALTIN\n" +
            m.gram.toLocaleString("tr-TR", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2
            }) + " TL\n\n" +
            "Ons: " + m.ons.toFixed(2) + " USD\n" +
            "USD/TRY: " + m.usdtry.toFixed(4) + "\n\n" +
            "Kuyumcu makasi ve diger maliyetler dahil degildir.";
        } else if (msg === "/analizaltin") {
          const m = getMarketData_();

          reply = askGemini_(
            "Turkce ve temkinli analiz yap. Kesin tahmin verme. " +
            "Yalnizca verilen verileri kullan.\n" +
            "Ons altin USD: " + m.ons + "\n" +
            "USD/TRY: " + m.usdtry + "\n" +
            "Teorik gram TL: " + m.gram + "\n" +
            "Dolar kurunun etkisini ve riskleri acikla. " +
            "Bu veriler tek basina al-sat sinyali degildir."
          );
        } else if (msg === "/fonlar") {
          reply = fonRaporu_();
        } else if (msg.startsWith("/fon")) {
          const parcalar = raw.split(/\s+/);
          const kod = (parcalar[1] || "").toUpperCase();

          reply = kod
            ? tekFonRaporu_(kod)
            : "Ornek: /fon GBJ";
        } else if (msg === "/gunluk") {
          reply = gunlukRapor_();
        } else if (msg === "/sor" || msg.startsWith("/sor ")) {
          const soru = raw.slice(4).trim();

          reply = soru
            ? askGemini_(soru)
            : "Ornek: /sor Altin yatiriminin riskleri nelerdir?";
        } else {
          reply = "Komutlari gormek icin /start yaz.";
        }
      } catch (e) {
        reply = "Islem hatasi: " + e.message;
      }

      sendMessage_(chatId, reply);
    });
  } finally {
    lock.releaseLock();
  }
}

/* 3. ALTIN VE DOVIZ VERISI */

function getMarketData_() {
  const goldResponse = UrlFetchApp.fetch(GOLD_URL, {
    muteHttpExceptions: true
  });

  if (goldResponse.getResponseCode() !== 200) {
    throw new Error("Ons altin verisi alinamadi.");
  }

  const gold = JSON.parse(goldResponse.getContentText());

  const fxResponse = UrlFetchApp.fetch(FX_URL, {
    muteHttpExceptions: true
  });

  if (fxResponse.getResponseCode() !== 200) {
    throw new Error("Doviz verisi alinamadi.");
  }

  const fx = JSON.parse(fxResponse.getContentText());

  if (
    typeof gold.price !== "number" ||
    !fx.rates ||
    typeof fx.rates.TRY !== "number"
  ) {
    throw new Error("Piyasa verisi gecersiz.");
  }

  return {
    ons: gold.price,
    usdtry: fx.rates.TRY,
    gram: gold.price * fx.rates.TRY / 31.1034768
  };
}

/* 4. GEMINI */

function askGemini_(question) {
  const apiKey = PropertiesService.getScriptProperties()
    .getProperty("GEMINI_API_KEY");

  if (!apiKey) {
    return "GEMINI_API_KEY eksik. Proje ayarlarina ekle.";
  }

  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    GEMINI_MODEL + ":generateContent";

  const payload = {
    contents: [{
      parts: [{
        text:
          "Turkce cevap veren temkinli bir finans asistanisin. " +
          "Veri uydurma, kesin kazanc vadetme, riskleri acikla. " +
          "Gercek emir gonderdigini iddia etme.\n\n" + question
      }]
    }],
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: 700
    }
  };

  const response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { "x-goog-api-key": apiKey },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  const status = response.getResponseCode();
  const responseText = response.getContentText();
  let data;

  try {
    data = JSON.parse(responseText);
  } catch (e) {
    return "Gemini yaniti okunamadi. HTTP " + status;
  }

  if (status < 200 || status >= 300) {
    return "Gemini hatasi (" + status +
      "). API anahtari ve model erisimini kontrol et.";
  }

  const parts = data.candidates &&
    data.candidates[0] &&
    data.candidates[0].content &&
    data.candidates[0].content.parts;

  if (!parts) return "Gemini yanit olusturamadi.";

  return parts.map(function(p) {
    return p.text || "";
  }).join("") || "Bos yanit alindi.";
}

/* 5. TELEGRAM MESAJ GONDER */

function sendMessage_(chatId, message) {
  const response = UrlFetchApp.fetch(
    "https://api.telegram.org/bot" + telegramToken_() + "/sendMessage",
    {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify({
        chat_id: chatId,
        text: String(message).slice(0, 4000)
      }),
      muteHttpExceptions: true
    }
  );

  const data = JSON.parse(response.getContentText());

  if (!data.ok) {
    throw new Error("Telegram mesaj hatasi: " + data.description);
  }
}

function sendSavedMessage_(message) {
  const id = chatId_();

  if (!id) {
    throw new Error("Once Telegram botuna /start gonder.");
  }

  sendMessage_(id, message);
}

/* 6. TEFAS FON VERISI */

function tefasFonGetir_(kod) {
  const response = UrlFetchApp.fetch(TEFAS_URL, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({
      fonKodu: kod,
      dil: "TR",
      periyod: 1
    }),
    muteHttpExceptions: true
  });

  if (response.getResponseCode() !== 200) {
    throw new Error("TEFAS HTTP " + response.getResponseCode());
  }

  const data = JSON.parse(response.getContentText());

  if (!data.resultList || !data.resultList.length) {
    throw new Error("TEFAS fon verisi bulunamadi: " + kod);
  }

  return data.resultList;
}

function fonVerileriniDuzelt_(kod) {
  const liste = tefasFonGetir_(kod);

  function tarihOku(v) {
    if (v instanceof Date) return v;

    const s = String(v || "");
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);

    if (m) {
      return new Date(+m[1], +m[2] - 1, +m[3]);
    }

    m = s.match(/^(\d{2})[./](\d{2})[./](\d{4})/);

    if (m) {
      return new Date(+m[3], +m[2] - 1, +m[1]);
    }

    return new Date(s);
  }

  const veriler = liste.map(function(x) {
    return {
      tarih: tarihOku(x.tarih || x.TARIH),
      fiyat: Number(x.fiyat || x.FIYAT),
      ad: x.fonUnvan || x.FONUNVAN || kod
    };
  }).filter(function(x) {
    return !isNaN(x.tarih.getTime()) &&
      isFinite(x.fiyat) && x.fiyat > 0;
  }).sort(function(a, b) {
    return a.tarih - b.tarih;
  });

  if (veriler.length < 2) {
    throw new Error(kod + ": Yeterli fiyat verisi yok.");
  }

  return veriler;
}

/* 7. FON ANALIZI */

function fonAnaliz_(kod) {
  const v = fonVerileriniDuzelt_(kod);
  const son = v[v.length - 1];
  const onceki5 = v[Math.max(0, v.length - 6)];
  const onceki20 = v[Math.max(0, v.length - 21)];

  const getiri5 = (son.fiyat / onceki5.fiyat - 1) * 100;
  const getiri20 = (son.fiyat / onceki20.fiyat - 1) * 100;

  let zirve = v[0].fiyat;
  let enBuyukDusme = 0;
  const gunluk = [];

  for (let i = 0; i < v.length; i++) {
    zirve = Math.max(zirve, v[i].fiyat);

    enBuyukDusme = Math.min(
      enBuyukDusme,
      (v[i].fiyat / zirve - 1) * 100
    );

    if (i > 0) {
      gunluk.push((v[i].fiyat / v[i - 1].fiyat - 1) * 100);
    }
  }

  const ort = gunluk.reduce(function(a, b) {
    return a + b;
  }, 0) / Math.max(1, gunluk.length);

  const varyans = gunluk.reduce(function(a, b) {
    return a + Math.pow(b - ort, 2);
  }, 0) / Math.max(1, gunluk.length);

  const oynaklik = Math.sqrt(varyans);

  const bugun = new Date();
  const sonGun = new Date(
    son.tarih.getFullYear(),
    son.tarih.getMonth(),
    son.tarih.getDate()
  );

  const bugunGun = new Date(
    bugun.getFullYear(),
    bugun.getMonth(),
    bugun.getDate()
  );

  const veriYasi = Math.floor(
    (bugunGun.getTime() - sonGun.getTime()) / 86400000
  );

  const trend20 = Math.max(0, Math.min(100, 50 + getiri20 * 2));
  const trend5 = Math.max(0, Math.min(100, 50 + getiri5 * 3));

  const dusus = Math.max(0, Math.min(
    100, 100 - Math.abs(enBuyukDusme) * 3
  ));

  const risk = Math.max(0, Math.min(100, 100 - oynaklik * 15));

  const puan = Math.round(
    trend20 * 0.40 + trend5 * 0.20 +
    dusus * 0.25 + risk * 0.15
  );

  return {
    kod: kod,
    ad: son.ad,
    fiyat: son.fiyat,
    tarih: son.tarih,
    getiri5: getiri5,
    getiri20: getiri20,
    dusme: enBuyukDusme,
    oynaklik: oynaklik,
    puan: puan,
    veriYasi: veriYasi
  };
}

function tekFonRaporu_(kod) {
  const f = fonAnaliz_(kod);

  let durum = "BEKLE / DAHA FAZLA INCELE";

  if (f.veriYasi > 7 || f.veriYasi < 0) {
    durum = "VERI ESKI - KARAR VERME";
  } else if (f.puan >= 70) {
    durum = "INCELEME ADAYI";
  }

  return "FON ANALIZI: " + f.kod + "\n" +
    f.ad + "\n\n" +
    "Son fiyat: " + f.fiyat + " TL\n" +
    "Son veri: " + f.tarih.toLocaleDateString("tr-TR") + "\n" +
    "Veri yasi: " + f.veriYasi + " gun\n" +
    "5 gozlem getirisi: " + f.getiri5.toFixed(2) + "%\n" +
    "20 gozlem getirisi: " + f.getiri20.toFixed(2) + "%\n" +
    "En buyuk dusus: " + f.dusme.toFixed(2) + "%\n" +
    "Oynaklik: " + f.oynaklik.toFixed(2) + "%\n" +
    "Deneysel puan: " + f.puan + "/100\n" +
    "Durum: " + durum + "\n\n" +
    "Puan garanti veya alim-satim tavsiyesi degildir.";
}

function fonRaporu_() {
  let rapor = "FON TAKIP RAPORU\n\n";

  FONLAR.forEach(function(kod) {
    try {
      const f = fonAnaliz_(kod);

      rapor += kod + " - " + f.ad + "\n" +
        "Puan: " + f.puan + "/100\n" +
        "5 gozlem: " + f.getiri5.toFixed(2) + "%\n" +
        "20 gozlem: " + f.getiri20.toFixed(2) + "%\n" +
        "En buyuk dusus: " + f.dusme.toFixed(2) + "%\n" +
        "Veri yasi: " + f.veriYasi + " gun\n\n";
    } catch (e) {
      rapor += kod + ": " + e.message + "\n\n";
    }
  });

  rapor += "Puanlar deneysel gostergelerdir; alim tavsiyesi degildir.";

  return rapor;
}

/* 8. GUNLUK RAPOR */

function gunlukRapor_() {
  const m = getMarketData_();
  const fon = fonRaporu_();

  const prompt =
    "Turkce kisa piyasa raporu yaz. Kesin tahmin ve kazanc garantisi verme. " +
    "Yalnizca asagidaki verileri yorumla.\n\n" +
    "Ons altin: " + m.ons + " USD\n" +
    "USD/TRY: " + m.usdtry + "\n" +
    "Teorik gram: " + m.gram + " TL\n\n" +
    fon;

  return "EYUP YATIRIM ASISTANI - GUNLUK RAPOR\n\n" +
    "Ons: " + m.ons.toFixed(2) + " USD\n" +
    "USD/TRY: " + m.usdtry.toFixed(4) + "\n" +
    "Teorik gram: " + m.gram.toFixed(2) + " TL\n\n" +
    askGemini_(prompt) + "\n\n" +
    "Gercek alim-satim emri gonderilmedi.";
}

/* 9. OTOMATIK TAKIP */

function setupAutomation() {
  if (!chatId_()) {
    throw new Error(
      "Once Telegram botuna /start yaz ve botun cevap verdigini kontrol et."
    );
  }

  ScriptApp.getProjectTriggers().forEach(function(t) {
    const fn = t.getHandlerFunction();

    if (fn === "autoMarketCheck" || fn === "dailyMarketReport") {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger("autoMarketCheck")
    .timeBased()
    .everyMinutes(15)
    .create();

  ScriptApp.newTrigger("dailyMarketReport")
    .timeBased()
    .atHour(9)
    .everyDays(1)
    .inTimezone("Europe/Istanbul")
    .create();

  sendSavedMessage_(
    "Otomatik takip kuruldu.\n" +
    "Altin kontrolu: Yaklasik 15 dakikada bir.\n" +
    "Gunluk rapor: Sabah 09.00 civari.\n" +
    "Fon raporu icin /fonlar yaz.\n" +
    "Gercek al-sat emirleri kapali."
  );
}

function autoMarketCheck() {
  const props = PropertiesService.getScriptProperties();

  try {
    const m = getMarketData_();
    const onceki = Number(props.getProperty("AUTO_LAST_ONS") || 0);

    if (onceki > 0) {
      const degisim = (m.ons - onceki) / onceki * 100;

      if (Math.abs(degisim) >= 1) {
        sendSavedMessage_(
          "ALTIN FIYAT UYARISI\n\n" +
          "Ons degisimi: " + degisim.toFixed(2) + "%\n" +
          "Ons: " + m.ons.toFixed(2) + " USD\n" +
          "Teorik gram: " + m.gram.toFixed(2) + " TL\n\n" +
          "Bu fiyat uyarisi, alim-satim sinyali degildir."
        );
      }
    }

    props.setProperty("AUTO_LAST_ONS", String(m.ons));
  } catch (e) {
    console.error("Otomatik kontrol: " + e.message);
  }
}

function dailyMarketReport() {
  try {
    sendSavedMessage_(gunlukRapor_());
  } catch (e) {
    console.error("Gunluk rapor: " + e.message);
  }
}

/* 10. BAGLANTI TESTLERI */

function testTelegram() {
  const response = UrlFetchApp.fetch(
    "https://api.telegram.org/bot" + telegramToken_() + "/getMe",
    { muteHttpExceptions: true }
  );

  Logger.log(response.getContentText());
}

function testAltin() {
  const m = getMarketData_();

  sendSavedMessage_(
    "TEST BASARILI\n" +
    "Ons: " + m.ons.toFixed(2) + " USD\n" +
    "Teorik gram: " + m.gram.toFixed(2) + " TL"
  );
}

function testFon() {
  sendSavedMessage_(fonRaporu_());
}

function testGemini() {
  const result = askGemini_("Kendini bir cumlede tanit.");
  Logger.log(result);
  sendSavedMessage_(result);
}

function alvesTestBurkut() {
  const apiKey = PropertiesService
    .getScriptProperties()
    .getProperty("BURKUT_API_KEY");

  if (!apiKey) {
    throw new Error(
      "BURKUT_API_KEY bulunamadi. Proje ayarlarini kontrol et."
    );
  }

  Logger.log("API anahtari bulundu. Anahtar gizli tutuldu.");
}

function testTelegramTokenCheck() {
  const token = telegramToken_();

  Logger.log("Token bulundu: " + Boolean(token));
  Logger.log("Token uzunlugu: " + token.length);
}

/* 11. WEB PANELI */


function doGet() {
  return HtmlService
    .createHtmlOutputFromFile("index")
    .setTitle("ALVES AGENT")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}


function alvesAgentStatus() {
  return {
    ok: true,
    name: "ALVES AGENT",
    message: "Sunucu baglantisi basarili.",
    time: new Date().toISOString()
  };
}

/************************************************************
 * ALVES HUB V2
 * Urun • Stok • Siparis • Satis • Kar • Gorev • Yatirim
 ************************************************************/

var ALVES_HUB_V2 = {
  VERSION: "2.0.0",
  PROPERTY_KEY: "ALVES_HUB_V2_SPREADSHEET_ID",
  SHEETS: {
    products: "HUB_Products",
    orders: "HUB_Orders",
    tasks: "HUB_Tasks",
    investments: "HUB_Investments",
    logs: "HUB_Logs"
  }
};

function alvesHubInitV2() {
  var ss = alvesHubGetSpreadsheetV2_();

  Object.keys(ALVES_HUB_V2.SHEETS).forEach(function(key) {
    alvesHubGetSheetV2_(key);
  });

  alvesHubLogV2_("SYSTEM", "Kurulum kontrol edildi.");

  return {
    ok: true,
    version: ALVES_HUB_V2.VERSION,
    spreadsheetName: ss.getName(),
    spreadsheetUrl: ss.getUrl(),
    message: "ALVES HUB V2 hazir."
  };
}

function alvesHubApiV2(action, payload) {
  try {
    payload = payload || {};

    if (typeof action !== "string" || !action) {
      throw new Error("Islem adi belirtilmedi.");
    }

    var result;

    switch (action) {
      case "init":
        result = alvesHubInitV2();
        break;

      case "dashboard":
        result = alvesHubDashboardV2_();
        break;

      case "listProducts":
        result = alvesHubListV2_("products");
        break;

      case "saveProduct":
        result = alvesHubSaveProductV2_(payload);
        break;

      case "deleteProduct":
        result = alvesHubDeleteV2_("products", payload.id);
        break;

      case "listOrders":
        result = alvesHubListV2_("orders");
        break;

      case "saveOrder":
        result = alvesHubSaveOrderV2_(payload);
        break;

      case "updateOrderStatus":
        result = alvesHubUpdateOrderStatusV2_(payload.id, payload.status);
        break;

      case "deleteOrder":
        result = alvesHubDeleteV2_("orders", payload.id);
        break;

      case "listTasks":
        result = alvesHubListV2_("tasks");
        break;

      case "saveTask":
        result = alvesHubSaveV2_("tasks", payload);
        break;

      case "updateTaskStatus":
        result = alvesHubUpdateStatusV2_("tasks", payload.id, payload.status);
        break;

      case "listInvestments":
        result = alvesHubListV2_("investments");
        break;

      case "saveInvestment":
        result = alvesHubSaveV2_("investments", payload);
        break;

      case "deleteInvestment":
        result = alvesHubDeleteV2_("investments", payload.id);
        break;

      case "report":
        result = alvesHubReportV2_();
        break;

      case "productResearch":
        result = alvesHubProductResearchV2_(payload.query);
        break;

      case "getLogs":
        result = alvesHubListV2_("logs");
        break;

      default:
        throw new Error("Bilinmeyen islem: " + action);
    }

    return {
      ok: true,
      version: ALVES_HUB_V2.VERSION,
      data: result
    };

  } catch (error) {
    try {
      alvesHubLogV2_("ERROR", String(action) + ": " + error.message);
    } catch (ignored) {}

    return {
      ok: false,
      error: error.message || String(error)
    };
  }
}

/* VERI TABANI */

function alvesHubGetSpreadsheetV2_() {
  var properties = PropertiesService.getScriptProperties();
  var id = properties.getProperty(ALVES_HUB_V2.PROPERTY_KEY);

  if (id) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (error) {
      throw new Error(
        "Kayitli ALVES HUB tablosu acilamadi. " +
        "Script Properties ayarini kontrol et."
      );
    }
  }

  var ss = SpreadsheetApp.create("ALVES HUB V2 Veri Deposu");

  properties.setProperty(ALVES_HUB_V2.PROPERTY_KEY, ss.getId());

  return ss;
}

function alvesHubGetSheetV2_(key) {
  var sheetName = ALVES_HUB_V2.SHEETS[key];

  if (!sheetName) {
    throw new Error("Gecersiz veri bolumu: " + key);
  }

  var ss = alvesHubGetSpreadsheetV2_();
  var sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(["id", "createdAt", "updatedAt", "data"]);
    sheet.setFrozenRows(1);
  }

  return sheet;
}

function alvesHubListV2_(key) {
  var sheet = alvesHubGetSheetV2_(key);
  var lastRow = sheet.getLastRow();

  if (lastRow < 2) return [];

  var rows = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
  var results = [];

  rows.forEach(function(row) {
    if (!row[0]) return;

    try {
      var item = JSON.parse(String(row[3]));
      item.id = String(row[0]);
      item.createdAt = row[1];
      item.updatedAt = row[2];
      results.push(item);
    } catch (error) {
      // Hatali bir kayit diger kayitlarin okunmasini engellemez.
    }
  });

  return results;
}

function alvesHubSaveV2_(key, payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Kaydedilecek veri gecersiz.");
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var sheet = alvesHubGetSheetV2_(key);
    var id = payload.id ? String(payload.id) : Utilities.getUuid();
    var lastRow = sheet.getLastRow();
    var foundRow = 0;

    if (lastRow >= 2) {
      var ids = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();

      for (var i = 0; i < ids.length; i++) {
        if (ids[i][0] === id) {
          foundRow = i + 2;
          break;
        }
      }
    }

    var now = new Date().toISOString();
    var createdAt = foundRow
      ? sheet.getRange(foundRow, 2).getValue()
      : now;

    var data = {};

    Object.keys(payload).forEach(function(field) {
      if (
        field !== "id" &&
        field !== "createdAt" &&
        field !== "updatedAt"
      ) {
        data[field] = payload[field];
      }
    });

    var row = [id, createdAt, now, JSON.stringify(data)];

    if (foundRow) {
      sheet.getRange(foundRow, 1, 1, 4).setValues([row]);
    } else {
      sheet.appendRow(row);
    }

    data.id = id;
    data.createdAt = createdAt;
    data.updatedAt = now;

    return data;

  } finally {
    lock.releaseLock();
  }
}

function alvesHubDeleteV2_(key, id) {
  if (!id) {
    throw new Error("Silinecek kayit ID'si eksik.");
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var sheet = alvesHubGetSheetV2_(key);
    var lastRow = sheet.getLastRow();

    if (lastRow < 2) {
      return { deleted: false, message: "Kayit bulunamadi." };
    }

    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();

    for (var i = ids.length - 1; i >= 0; i--) {
      if (ids[i][0] === String(id)) {
        sheet.deleteRow(i + 2);
        return { deleted: true, id: String(id) };
      }
    }

    return { deleted: false, message: "Kayit bulunamadi." };

  } finally {
    lock.releaseLock();
  }
}

/* URUN VE STOK */

function alvesHubValidateProductV2_(product) {
  if (!product.name || !String(product.name).trim()) {
    throw new Error("Urun adi zorunludur.");
  }

  var cost = Number(product.cost || 0);
  var price = Number(product.salePrice || 0);
  var stock = Number(product.stock || 0);

  if (
    !Number.isFinite(cost) ||
    !Number.isFinite(price) ||
    !Number.isFinite(stock) ||
    cost < 0 ||
    price < 0 ||
    stock < 0
  ) {
    throw new Error("Maliyet, satis fiyati ve stok negatif olamaz.");
  }

  product.cost = cost;
  product.salePrice = price;
  product.stock = stock;
  product.unitProfit = roundV2_(price - cost);
  product.marginPercent = price > 0
    ? Math.round(((price - cost) / price) * 10000) / 100
    : 0;

  return product;
}

function alvesHubSaveProductV2_(payload) {
  var product = {};

  Object.keys(payload || {}).forEach(function(key) {
    product[key] = payload[key];
  });

  alvesHubValidateProductV2_(product);

  return alvesHubSaveV2_("products", product);
}

/* SIPARISLER */

function alvesHubSaveOrderV2_(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Siparis verisi gecersiz.");
  }

  var order = {};

  Object.keys(payload).forEach(function(key) {
    order[key] = payload[key];
  });

  if (!order.customerName) order.customerName = "Belirtilmedi";
  if (!order.status) order.status = "Bekliyor";

  var allowedStatuses = [
    "Bekliyor",
    "Hazirlaniyor",
    "Kargoda",
    "Tamamlandi",
    "Iptal",
    "Hazırlanıyor",
    "Tamamlandı",
    "İptal"
  ];

  if (allowedStatuses.indexOf(order.status) === -1) {
    throw new Error("Siparis durumu gecersiz.");
  }

  order.total = Number(order.total || 0);
  order.costTotal = Number(order.costTotal || 0);

  if (
    !Number.isFinite(order.total) ||
    !Number.isFinite(order.costTotal) ||
    order.total < 0 ||
    order.costTotal < 0
  ) {
    throw new Error("Siparis tutarlari gecersiz.");
  }

  order.profit = roundV2_(order.total - order.costTotal);

  return alvesHubSaveV2_("orders", order);
}

function alvesHubUpdateOrderStatusV2_(id, status) {
  var allowedStatuses = [
    "Bekliyor",
    "Hazirlaniyor",
    "Kargoda",
    "Tamamlandi",
    "Iptal",
    "Hazırlanıyor",
    "Tamamlandı",
    "İptal"
  ];

  if (allowedStatuses.indexOf(status) === -1) {
    throw new Error("Siparis durumu gecersiz.");
  }

  var orders = alvesHubListV2_("orders");
  var found = null;

  for (var i = 0; i < orders.length; i++) {
    if (orders[i].id === String(id)) {
      found = orders[i];
      break;
    }
  }

  if (!found) throw new Error("Siparis bulunamadi.");

  found.status = status;

  return alvesHubSaveV2_("orders", found);
}

/* GOREV DURUMU */

function alvesHubUpdateStatusV2_(key, id, status) {
  if (!id || !status) {
    throw new Error("Kayit ID'si ve durum zorunludur.");
  }

  var records = alvesHubListV2_(key);

  for (var i = 0; i < records.length; i++) {
    if (records[i].id === String(id)) {
      records[i].status = String(status);
      return alvesHubSaveV2_(key, records[i]);
    }
  }

  throw new Error("Kayit bulunamadi.");
}

/* PANEL OZETI VE RAPORLAR */

function alvesHubDashboardV2_() {
  var products = alvesHubListV2_("products");
  var orders = alvesHubListV2_("orders");
  var tasks = alvesHubListV2_("tasks");
  var investments = alvesHubListV2_("investments");

  var stockCount = 0;
  var stockCostValue = 0;
  var completedOrders = 0;
  var salesTotal = 0;
  var profitTotal = 0;
  var openTasks = 0;

  products.forEach(function(p) {
    stockCount += Number(p.stock || 0);
    stockCostValue += Number(p.stock || 0) * Number(p.cost || 0);
  });

  orders.forEach(function(o) {
    if (o.status === "Tamamlandı" || o.status === "Tamamlandi") {
      completedOrders++;
      salesTotal += Number(o.total || 0);
      profitTotal += Number(
        o.profit != null
          ? o.profit
          : Number(o.total || 0) - Number(o.costTotal || 0)
      );
    }
  });

  tasks.forEach(function(t) {
    if (
      t.status !== "Tamamlandı" &&
      t.status !== "Tamamlandi" &&
      t.status !== "İptal" &&
      t.status !== "Iptal"
    ) {
      openTasks++;
    }
  });

  return {
    productCount: products.length,
    stockUnitCount: stockCount,
    stockCostValue: roundV2_(stockCostValue),
    orderCount: orders.length,
    completedOrders: completedOrders,
    salesTotal: roundV2_(salesTotal),
    profitTotal: roundV2_(profitTotal),
    openTasks: openTasks,
    investmentRecordCount: investments.length,
    generatedAt: new Date().toISOString()
  };
}

function alvesHubReportV2_() {
  var summary = alvesHubDashboardV2_();
  var orders = alvesHubListV2_("orders");
  var monthly = {};

  orders.forEach(function(order) {
    if (
      order.status !== "Tamamlandı" &&
      order.status !== "Tamamlandi"
    ) return;

    var date = order.updatedAt || order.createdAt;
    var monthKey;

    if (date instanceof Date) {
      monthKey = Utilities.formatDate(
        date,
        "Europe/Istanbul",
        "yyyy-MM"
      );
    } else {
      monthKey = date ? String(date).substring(0, 7) : "Tarih yok";
    }

    if (!monthly[monthKey]) {
      monthly[monthKey] = {
        month: monthKey,
        sales: 0,
        profit: 0,
        orderCount: 0
      };
    }

    monthly[monthKey].sales += Number(order.total || 0);
    monthly[monthKey].profit += Number(
      order.profit != null
        ? order.profit
        : Number(order.total || 0) - Number(order.costTotal || 0)
    );
    monthly[monthKey].orderCount++;
  });

  var months = Object.keys(monthly).sort();

  var monthRows = months.map(function(key) {
    monthly[key].sales = roundV2_(monthly[key].sales);
    monthly[key].profit = roundV2_(monthly[key].profit);
    return monthly[key];
  });

  return {
    summary: summary,
    monthly: monthRows
  };
}

function roundV2_(number) {
  return Math.round((Number(number) + Number.EPSILON) * 100) / 100;
}

/* URUN ARASTIRMA */

function alvesHubProductResearchV2_(query) {
  query = String(query || "").trim();

  if (!query) {
    throw new Error("Arastirilacak urun adini yaz.");
  }

  var encoded = encodeURIComponent(query);

  return {
    query: query,
    searches: [
      {
        source: "Google",
        url: "https://www.google.com/search?q=" + encoded
      },
      {
        source: "Google Shopping",
        url: "https://www.google.com/search?tbm=shop&q=" + encoded
      },
      {
        source: "Trendyol",
        url: "https://www.trendyol.com/sr?q=" + encoded
      },
      {
        source: "Hepsiburada",
        url: "https://www.hepsiburada.com/ara?q=" + encoded
      }
    ],
    note: "Bunlar arastirma baglantilaridir; fiyatlar otomatik toplanmaz."
  };
}

/* ISLEM KAYDI */

function alvesHubLogV2_(type, message) {
  var sheet = alvesHubGetSheetV2_("logs");
  var now = new Date().toISOString();

  sheet.appendRow([
    Utilities.getUuid(),
    now,
    now,
    JSON.stringify({
      type: String(type || "INFO"),
      message: String(message || "")
    })
  ]);

  var lastRow = sheet.getLastRow();
  var maxRows = 1001;

  if (lastRow > maxRows) {
    sheet.deleteRows(2, lastRow - maxRows);
  }
}

function alvesHubOpenDataUrlV2() {
  var ss = alvesHubGetSpreadsheetV2_();
  var url = ss.getUrl();

  Logger.log("ALVES HUB VERI DOSYASI: " + url);

  return url;
}

/* ==========================================
   ALVES SOCIAL ENGINE V1
========================================== */

function alvesSocialInitV1() {
  var ss = alvesHubGetSpreadsheetV2_();

  var definitions = [
    {
      name: "social_content",
      headers: [
        "id", "createdAt", "topic", "language", "platform",
        "format", "title", "script", "description", "status"
      ]
    },
    {
      name: "social_queue",
      headers: [
        "id", "createdAt", "platform", "contentId", "videoUrl",
        "scheduledAt", "status", "publishId", "error"
      ]
    },
    {
      name: "social_analytics",
      headers: [
        "id", "createdAt", "platform", "contentId",
        "views", "likes", "comments", "recordedAt"
      ]
    }
  ];

  var results = [];

  definitions.forEach(function(definition) {
    var sheet = ss.getSheetByName(definition.name);

    if (!sheet) sheet = ss.insertSheet(definition.name);

    if (sheet.getLastRow() === 0) {
      sheet.appendRow(definition.headers);
      sheet.setFrozenRows(1);
    }

    results.push({
      sheet: definition.name,
      ready: true,
      rows: Math.max(0, sheet.getLastRow() - 1)
    });
  });

  alvesHubLogV2_(
    "SOCIAL",
    "ALVES Social Engine V1 veri yapisi kontrol edildi."
  );

  return {
    ok: true,
    message: "Sosyal medya modulu veri yapisi hazir.",
    spreadsheetUrl: ss.getUrl(),
    sheets: results
  };
}

function alvesSocialStatusV1() {
  var ss = alvesHubGetSpreadsheetV2_();

  var names = [
    "social_content",
    "social_queue",
    "social_analytics"
  ];

  var results = names.map(function(name) {
    var sheet = ss.getSheetByName(name);

    return {
      sheet: name,
      ready: !!sheet,
      rows: sheet ? Math.max(0, sheet.getLastRow() - 1) : 0
    };
  });

  return {
    ok: results.every(function(item) {
      return item.ready;
    }),
    module: "ALVES Social Engine V1",
    sheets: results
  };
}

function alvesSocialTestV1() {
  var init = alvesSocialInitV1();
  var status = alvesSocialStatusV1();

  return {
    ok: init.ok && status.ok,
    message: status.ok
      ? "Sosyal medya modulu temel testi basarili."
      : "Bazi sosyal medya tablolari hazir degil.",
    status: status
  };
}

/* ==========================================
   ALVES SHORTS ENGINE V1
========================================== */



function alvesShortsAskGeminiV1_(prompt) {
  var apiKey = PropertiesService.getScriptProperties()
    .getProperty("GEMINI_API_KEY");

  if (!apiKey) {
    throw new Error("GEMINI_API_KEY bulunamadi.");
  }

  // Önce mevcut ayarlı modeli kullan.
  var primaryModel =
    (typeof GEMINI_MODEL !== "undefined" && GEMINI_MODEL)
      ? GEMINI_MODEL
      : "gemini-3.8-flash";

  // Ana model başarısız olursa alternatiflere geç.
  var models = [
  primaryModel,
  "gemini-3.8-flash",
  "gemini-3.5-flash"
];

  // Tekrarlanan model isimlerini kaldır.
  models = models.filter(function(model, index) {
    return models.indexOf(model) === index;
  });

  var payload = {
    contents: [{
      role: "user",
      parts: [{ text: String(prompt || "") }]
    }],
    generationConfig: {
  temperature: 0.7,
  maxOutputTokens: 8192
  }
  };
  var retryable = [429, 500, 502, 503, 504];
  var lastError = "";

  // Her model için en fazla 2 deneme.
  for (var m = 0; m < models.length; m++) {
    var model = models[m];

    var url =
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(model) +
      ":generateContent?key=" +
      encodeURIComponent(apiKey);

    Logger.log("ALVES Gemini modeli deneniyor: " + model);

    for (var attempt = 1; attempt <= 2; attempt++) {
      try {
        var response = UrlFetchApp.fetch(url, {
          method: "post",
          contentType: "application/json",
          payload: JSON.stringify(payload),
          muteHttpExceptions: true
        });

        var status = response.getResponseCode();
        var raw = response.getContentText();

        if (status >= 200 && status < 300) {
          var data = JSON.parse(raw);

          var parts =
            data.candidates &&
            data.candidates[0] &&
            data.candidates[0].content &&
            data.candidates[0].content.parts;

          if (parts && parts.length) {
            var answer = parts.map(function(part) {
              return part.text || "";
            }).join("\n").trim();

            if (answer) {
              Logger.log(
                "ALVES yanıt aldı. Kullanılan model: " + model
              );
              return answer;
            }
          }

          lastError = model + " bos yanit dondurdu.";
          break;
        }

        lastError =
          "Model: " + model +
          " | HTTP " + status +
          " | " + raw.substring(0, 500);

        // Geçici hata değilse bu modeli bırak.
        if (retryable.indexOf(status) === -1) {
          Logger.log(lastError);
          break;
        }

        // Aynı modelde ikinci denemeden önce bekle.
        if (attempt < 2) {
          var waitMs = 2000 * Math.pow(2, attempt - 1);

          Logger.log(
            model + " gecici hata: " + status +
            ". " + (waitMs / 1000) +
            " saniye beklenecek."
          );

          Utilities.sleep(waitMs);
        }

      } catch (error) {
        lastError = String(error.message || error);
        Logger.log(
          "Model hatasi (" + model + "): " + lastError
        );
        break;
      }
    }

    Logger.log(
      "Model yanit vermedi. Siradaki modele geciliyor."
    );
  }

  throw new Error(
    "ALVES Gemini modellerinin hicbirinden yanit alamadi. " +
    lastError
  );
}


function alvesChatV1(message, history) {
  message = String(message || "").trim();

  if (!message) {
    throw new Error("Mesaj bos olamaz.");
  }

  if (message.length > 3000) {
    throw new Error("Mesaj en fazla 3000 karakter olabilir.");
  }

  history = Array.isArray(history) ? history.slice(-8) : [];

  var conversation = history.map(function(item) {
    var role = item && item.role === "assistant"
      ? "ALVES"
      : "KULLANICI";
    var content = String(item && item.content || "").substring(0, 1500);
    return role + ": " + content;
  }).join("\n");

  var prompt =
    "Sen ALVES'sin. Kullanıcının kişisel yapay zeka asistanısın. " +
    "Türkçe konuş. Samimi, doğal, zeki ve anlaşılır ol. " +
    "Robot gibi resmi konuşma. Kullanıcıyla gerçek bir sohbet yürüt. " +
    "Sorulara doğrudan cevap ver. Gereksiz uzun konuşma. " +
    "Kullanıcı sana selam verirse doğal karşılık ver. " +
    "Bilmediğin bilgileri uydurma. İnternetten araştırma yaptığını " +
    "iddia etme. Kullanıcının onayı olmadan satın alma, sipariş, " +
    "ödeme veya yatırım işlemi yaptığını söyleme. " +
    "Uzman ajanların görevlerini gerektiğinde açıkla; ancak bu sohbet " +
    "fonksiyonunda kendiliğinden görev çalıştırdığını iddia etme.\n\n" +
    "ÖNCEKİ SOHBET:\n" + (conversation || "Henüz sohbet geçmişi yok.") +
    "\n\nKULLANICININ YENİ MESAJI:\n" + message +
    "\n\nALVES olarak doğal bir cevap ver.";

  return alvesShortsAskGeminiV1_(prompt);
}

function alvesShortsGenerateV1(topic) {
  topic = String(topic || "").trim();

  if (topic.length > 300) {
    throw new Error("Konu en fazla 300 karakter olabilir.");
  }

  if (!topic) {
    topic = "Ilgi cekici, genel izleyiciye uygun bir YouTube Shorts fikri sec.";
  }

  var prompt =
    "Sen ALVES AGENT icin calisan yaratici bir YouTube Shorts icerik " +
    "editorusun. Turkce yaz. Finansal tavsiye verme. Gercek olmayan " +
    "istatistikleri, trendleri veya olaylari gercekmis gibi sunma. " +
    "Kullanici canli trend arastirmasi istemedi; dogrulanmamis trend " +
    "iddialari uretme.\n\n" +
    "Konu/istek: " + topic + "\n\n" +
    "30-45 saniyelik, dikey videoya uygun bir Shorts icerigi hazirla. " +
    "Ilk 2 saniyede guclu bir giris olsun. Ardindan kisa, anlasilir " +
    "anlatim ve dogal bir kapanis gelsin. Abartili veya yaniltici " +
    "tiklama tuzagi kullanma.\n\n" +
    "Yalnizca gecerli JSON dondur. Markdown kod blogu kullanma. " +
    "Su alanlari uret:\n" +
    "{\n" +
    ' "topic": "Kisa konu",\n' +
    ' "title": "Video basligi",\n' +
    ' "script": "Seslendirme metni ve sahne yonergeleri",\n' +
    ' "description": "YouTube aciklamasi",\n' +
    ' "hashtags": "#etiket1 #etiket2 #etiket3"\n' +
    "}\n\n" +
    "Baslik kisa olsun. Senaryo Turkce ve yaklasik 30-45 saniyelik olsun.";

  var answer = alvesShortsAskGeminiV1_(prompt);
  var content;

  try {
    var cleaned = answer
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    var start = cleaned.indexOf("{");
    var end = cleaned.lastIndexOf("}");

    if (start < 0 || end <= start) {
      throw new Error("JSON bulunamadi.");
    }

    content = JSON.parse(cleaned.substring(start, end + 1));
  } catch (err) {
    throw new Error(
      "Icerik yaniti okunamadi. Tekrar deneyebilirsin. Ayrinti: " +
      err.message
    );
  }

  content.topic = String(content.topic || topic).substring(0, 500);
  content.title = String(content.title || "").substring(0, 500);
  content.script = String(content.script || "");
  content.description = String(content.description || "");
  content.hashtags = String(content.hashtags || "");

  if (!content.title || !content.script) {
    throw new Error("Baslik veya senaryo bos geldi. Tekrar dene.");
  }

  alvesSocialInitV1();

  var ss = alvesHubGetSpreadsheetV2_();
  var sheet = ss.getSheetByName("social_content");

  if (!sheet) {
    throw new Error("social_content sayfasi olusturulamadi.");
  }

  var id = "SHORTS-" + new Date().getTime();
  var now = new Date();

  sheet.appendRow([
    id,
    now,
    content.topic,
    "tr",
    "youtube",
    "shorts",
    content.title,
    content.script,
    content.description + "\n\n" + content.hashtags,
    "DRAFT"
  ]);

  alvesHubLogV2_(
    "shorts_generate",
    "YouTube Shorts taslagi olusturuldu: " + id
  );

  return {
    ok: true,
    id: id,
    topic: content.topic,
    title: content.title,
    script: content.script,
    description: content.description,
    hashtags: content.hashtags,
    status: "DRAFT"
  };
}

function alvesShortsListV1() {
  alvesSocialInitV1();

  var ss = alvesHubGetSpreadsheetV2_();
  var sheet = ss.getSheetByName("social_content");

  if (!sheet || sheet.getLastRow() < 2) {
    return { ok: true, items: [] };
  }

  var values = sheet.getDataRange().getValues();
  var items = [];

  for (var i = values.length - 1; i >= 1 && items.length < 20; i--) {
    var row = values[i];

    if (
      String(row[4]).toLowerCase() !== "youtube" ||
      String(row[5]).toLowerCase() !== "shorts"
    ) continue;

    items.push({
      id: String(row[0] || ""),
      createdAt: row[1] instanceof Date
        ? row[1].toISOString()
        : String(row[1] || ""),
      topic: String(row[2] || ""),
      title: String(row[6] || ""),
      script: String(row[7] || ""),
      description: String(row[8] || ""),
      status: String(row[9] || "DRAFT")
    });
  }

  return { ok: true, items: items };
}

/* ==========================================
   ALVES VIDEO ENGINE V1 - TASLAK AKTARIMI
========================================== */

function alvesVideoListDraftsV1() {
  var result = alvesShortsListV1();

  if (!result || !result.ok) {
    throw new Error("Shorts kayitlari alinamadi.");
  }

  return {
    ok: true,
    count: result.items.length,
    items: result.items.map(function(item) {
      return {
        id: item.id,
        title: item.title,
        script: item.script,
        description: item.description,
        status: item.status
      };
    })
  };
}

function alvesVideoGetDraftV1(id) {
  id = String(id || "").trim();

  if (!id) {
    throw new Error("Icerik kimligi gerekli.");
  }

  var result = alvesVideoListDraftsV1();

  var item = result.items.find(function(entry) {
    return entry.id === id;
  });

  if (!item) {
    throw new Error("Istenen Shorts taslagi bulunamadi.");
  }

  return {
    ok: true,
    item: item
  };
}

/* ==========================================
   ALVES AGENT - SHOTSTACK BAGLANTISI
   Sandbox ortaminda test renderi
========================================== */

function alvesShotstackTestRender() {
  var apiKey = PropertiesService.getScriptProperties()
    .getProperty("SHOTSTACK_API_KEY");

  if (!apiKey || !apiKey.trim()) {
    throw new Error(
      "SHOTSTACK_API_KEY bulunamadi. Proje Ayarlari > " +
      "Komut dosyasi ozelliklerini kontrol et."
    );
  }

  var url = "https://api.shotstack.io/edit/stage/render";

  // Basit, 5 saniyelik dikey test videosu.
  // Bu test yapay zeka gorseli veya ses uretmez.
  var edit = {
    timeline: {
      background: "#101827",
      tracks: [
        {
          clips: [
            {
              asset: {
                type: "text",
                text: "ALVES AGENT\nVIDEO TESTI BASARILI",
                font: {
                  family: "Arial",
                  size: 52,
                  color: "#ffffff"
                },
                alignment: {
                  horizontal: "center",
                  vertical: "center"
                },
                width: 900,
                height: 500
              },
              start: 0,
              length: 5,
              position: "center"
            }
          ]
        }
      ]
    },
    output: {
      format: "mp4",
      resolution: "preview",
      aspectRatio: "9:16"
    }
  };

  var response = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: {
      "x-api-key": apiKey,
      "Accept": "application/json"
    },
    payload: JSON.stringify(edit),
    muteHttpExceptions: true
  });

  var statusCode = response.getResponseCode();
  var responseText = response.getContentText();
  var result;

  try {
    result = JSON.parse(responseText);
  } catch (e) {
    throw new Error(
      "Shotstack gecerli JSON dondurmedi. HTTP " +
      statusCode + ": " + responseText.substring(0, 500)
    );
  }

  if (
    statusCode < 200 ||
    statusCode >= 300 ||
    !result.response ||
    !result.response.id
  ) {
    throw new Error(
      "Shotstack istegi basarisiz. HTTP " +
      statusCode + ": " + responseText.substring(0, 1000)
    );
  }

  var renderId = result.response.id;

  PropertiesService.getScriptProperties()
    .setProperty("ALVES_SHOTSTACK_LAST_RENDER_ID", renderId);

  Logger.log("Shotstack istegi kabul edildi.");
  Logger.log("Render ID: " + renderId);
  Logger.log(
    "Durum kontrolu icin alvesShotstackCheckRender fonksiyonunu calistir."
  );

  return {
    success: true,
    message: "Video olusturma istegi kabul edildi.",
    renderId: renderId
  };
}

/* Son gonderilen test videosunun durumunu kontrol et */

function alvesShotstackCheckRender() {
  var props = PropertiesService.getScriptProperties();

  var apiKey = props.getProperty("SHOTSTACK_API_KEY");
  var renderId = props.getProperty("ALVES_SHOTSTACK_LAST_RENDER_ID");

  if (!apiKey || !apiKey.trim()) {
    throw new Error("SHOTSTACK_API_KEY bulunamadi.");
  }

  if (!renderId) {
    throw new Error(
      "Henuz Render ID yok. Once alvesShotstackTestRender fonksiyonunu calistir."
    );
  }

  var url =
    "https://api.shotstack.io/edit/stage/render/" +
    encodeURIComponent(renderId);

  var response = UrlFetchApp.fetch(url, {
    method: "get",
    headers: {
      "x-api-key": apiKey,
      "Accept": "application/json"
    },
    muteHttpExceptions: true
  });

  var statusCode = response.getResponseCode();
  var responseText = response.getContentText();

  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(
      "Durum kontrolu basarisiz. HTTP " +
      statusCode + ": " + responseText.substring(0, 1000)
    );
  }

  var result = JSON.parse(responseText);
  var video = result.response || {};
  var videoStatus = video.status || "bilinmiyor";

  Logger.log("Render ID: " + renderId);
  Logger.log("Video durumu: " + videoStatus);

  if (videoStatus === "done" && video.url) {
    Logger.log("Test videosu hazir: " + video.url);

    return {
      success: true,
      status: videoStatus,
      videoUrl: video.url
    };
  }

  if (videoStatus === "failed") {
    Logger.log(
      "Hata ayrintisi: " + (video.error || "Ayrinti verilmedi.")
    );
  }

  return {
    success: videoStatus !== "failed",
    status: videoStatus,
    message: videoStatus === "failed"
      ? (video.error || "Video olusturulamadi.")
      : "Video henuz hazir degil. Biraz sonra tekrar kontrol et."
  };
}
/************************************************************
 ALVES VIDEO ENGINE V2
 - Genel kategorilerde dikey video taslagi
 - Gemini ile senaryo ve sahne planlama
 - Shotstack ile AI gorsel + ses + MP4 render
 - Mevcut anahtarlar kullanilir
 - Otomatik sosyal medya paylasimi yapmaz
************************************************************/

var ALVES_VIDEO_V2 = {
  VERSION: "2.0.0",
  PROPERTY_LAST_RENDER: "ALVES_VIDEO_V2_LAST_RENDER_ID",
  PROPERTY_LAST_META: "ALVES_VIDEO_V2_LAST_META",
  STAGE_URL: "https://api.shotstack.io/edit/stage",
  MAX_SCENES: 4,
  SCENE_SECONDS: 6
};

/**
 * Ana fonksiyon.
 *
 * Ornek:
 * alvesVideoCreateV2({
 *   topic: "Uzay hakkinda ilginc bilgiler",
 *   category: "bilgi",
 *   audioMode: "both"
 * });
 *
 * audioMode:
 *   "voice" = yapay zeka seslendirmesi
 *   "music" = yapay zeka muzik
 *   "both"  = seslendirme + muzik
 *   "none"  = sessiz video
 */
function alvesVideoBuildPlanV2_(topic, category) {
  var prompt =
    "Sen ALVES AGENT video editorusun. Turkce yanit ver.\n" +
    "Kategori: " + category + "\n" +
    "Konu: " + topic + "\n\n" +
    "Dikey 9:16 sosyal medya videosu icin 4 sahne hazirla. " +
    "Video yaklasik 24 saniye sursun. " +
    "Sahne yazilari kisa ve okunabilir olsun. " +
    "visualPrompt alanlari gorsel uretimi icin somut, " +
    "fotogercekci veya konuya uygun, telifli karakter taklidi " +
    "icermeyen Ingilizce gorsel tarifleri olsun. " +
    "Senaryo dogal Turkce olsun. Finans konusunda kesin kazanc " +
    "iddiasi veya kisisel yatirim tavsiyesi verme. " +
    "Gercek olay, istatistik veya kaynak uydurma.\n\n" +
    "Yalnizca gecerli JSON dondur:\n" +
    "{\n" +
    ' "title":"Kisa video basligi",\n' +
    ' "script":"Tam seslendirme metni",\n' +
    ' "narration":"Seslendirilecek yalnizca anlatim metni",\n' +
    ' "scenes":[\n' +
    '  {"text":"Ekran yazisi","visualPrompt":"English image prompt"},\n' +
    '  {"text":"Ekran yazisi","visualPrompt":"English image prompt"},\n' +
    '  {"text":"Ekran yazisi","visualPrompt":"English image prompt"},\n' +
    '  {"text":"Ekran yazisi","visualPrompt":"English image prompt"}\n' +
    ' ]\n' +
    "}";

  var answer = alvesShortsAskGeminiV1_(prompt);
  var cleaned = answer
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  var start = cleaned.indexOf("{");
  var end = cleaned.lastIndexOf("}");

  if (start < 0 || end <= start) {
    throw new Error("Gemini video plani gecerli JSON degil.");
  }

  var plan = JSON.parse(cleaned.substring(start, end + 1));

  if (!Array.isArray(plan.scenes) || !plan.scenes.length) {
    throw new Error("Gemini sahne listesi olusturmadi.");
  }

  plan.scenes = plan.scenes.slice(0, ALVES_VIDEO_V2.MAX_SCENES)
    .map(function(scene) {
      return {
        text: String(scene.text || "").substring(0, 180),
        visualPrompt: String(
          scene.visualPrompt || scene.text || topic
        ).substring(0, 1000)
      };
    });

  plan.title = String(plan.title || topic).substring(0, 200);
  plan.script = String(plan.script || "");
  plan.narration = String(plan.narration || plan.script);

  if (!plan.script && !plan.narration) {
    throw new Error("Gemini senaryo metni bos.");
  }

  return plan;
}

/**
 * Shotstack hesabinda kullanilabilir modelleri getirir.
 */
function alvesVideoGetModelsV2_(apiKey) {
  var url = ALVES_VIDEO_V2.STAGE_URL + "/models?expand=options";

  var response = UrlFetchApp.fetch(url, {
    method: "get",
    headers: {
      "x-api-key": apiKey,
      "Accept": "application/json"
    },
    muteHttpExceptions: true
  });

  var status = response.getResponseCode();
  var raw = response.getContentText();

  if (status < 200 || status >= 300) {
    throw new Error(
      "Shotstack model listesi alinamadi. HTTP " +
      status + ": " + raw.substring(0, 700)
    );
  }

  var data = JSON.parse(raw);
  var models = data.models ||
    (data.response && data.response.models) ||
    [];

  if (!Array.isArray(models) || !models.length) {
    throw new Error(
      "Shotstack model listesi bos. Hesap veya API erisimini kontrol et."
    );
  }

  return models;
}

/**
 * Istenen tipte ve hesapta kullanilabilir model secer.
 * Tercih kelimeleri varsa isim/aciklamada arar.
 */
function alvesVideoChooseModelV2_(models, type, preferredWords) {
  var available = models.filter(function(model) {
    return model.type === type && model.available === true;
  });

  if (!available.length) return null;

  var words = preferredWords || [];

  if (words.length) {
    for (var i = 0; i < words.length; i++) {
      var match = available.find(function(model) {
        var text = (
          String(model.model || "") + " " +
          String(model.name || "") + " " +
          String(model.description || "")
        ).toLowerCase();

        return text.indexOf(words[i].toLowerCase()) >= 0;
      });

      if (match) return match;
    }

    return null;
  }

  return available[0];
}

/**
 * Son render'in durumunu kontrol eder.
 * Video hazirsa videoUrl alaninda baglanti dondurur.
 */

function alvesVideoCreateV2(options) {
  options = options || {};

  var topic = String(options.topic || "").trim();
  var category = String(options.category || "genel").trim();
  var audioMode = String(options.audioMode || "both").toLowerCase();
  var aspectRatio = String(options.aspectRatio || "9:16").trim();
  var duration = Number(options.duration || 15);

  if (!topic) {
    throw new Error("Video konusu yazilmali.");
  }
  if (topic.length > 500) {
    throw new Error("Video konusu en fazla 500 karakter olabilir.");
  }
  if (["voice", "music", "both", "none"].indexOf(audioMode) < 0) {
    throw new Error("audioMode voice, music, both veya none olmali.");
  }
  if (["9:16", "16:9"].indexOf(aspectRatio) < 0) {
    throw new Error("aspectRatio 9:16 veya 16:9 olmali.");
  }
  if ([15, 30, 60].indexOf(duration) < 0) {
    throw new Error("duration 15, 30 veya 60 saniye olmali.");
  }

  var props = PropertiesService.getScriptProperties();
  var apiKey = props.getProperty("SHOTSTACK_API_KEY");

  if (!apiKey || !apiKey.trim()) {
    throw new Error("SHOTSTACK_API_KEY ayari bulunamadi.");
  }

  // 1. Senaryo ve sahneler.
  var plan = alvesVideoBuildPlanV2_(topic, category);

  if (!plan.scenes || !plan.scenes.length) {
    throw new Error("Video icin sahne olusturulamadi.");
  }

  var scenes = plan.scenes.slice(0, ALVES_VIDEO_V2.MAX_SCENES);
  var sceneSeconds = duration / scenes.length;

  // 2. Kullanilabilir Shotstack modelleri.
  var models = alvesVideoGetModelsV2_(apiKey);
  var imageModel = alvesVideoChooseModelV2_(models, "image", []);
  var voiceModel = alvesVideoChooseModelV2_(
    models, "audio", ["tts", "speech", "voice", "polly"]
  );
  var musicModel = alvesVideoChooseModelV2_(
    models, "audio", ["music"]
  );

  if (!imageModel) {
    throw new Error("Kullanilabilir AI gorsel modeli bulunamadi.");
  }
  if ((audioMode === "voice" || audioMode === "both") && !voiceModel) {
    throw new Error("Kullanilabilir seslendirme modeli bulunamadi.");
  }
  if ((audioMode === "music" || audioMode === "both") && !musicModel) {
    throw new Error("Kullanilabilir muzik modeli bulunamadi.");
  }

  // 3. Goruntu ve ekran yazilari.
  var sceneClips = [];
  var textClips = [];

  scenes.forEach(function(scene, index) {
    var start = index * sceneSeconds;
    var length = sceneSeconds;

    sceneClips.push({
      asset: {
        type: "image",
        prompt: String(scene.visualPrompt || scene.text || topic)
          .substring(0, 1000),
        model: imageModel.model
      },
      start: start,
      length: length,
      fit: "cover",
      effect: index % 2 === 0 ? "zoomIn" : "zoomOut",
      transition: { in: "fade", out: "fade" }
    });

    textClips.push({
      asset: {
        type: "text",
        text: String(scene.text || "").substring(0, 180),
        width: aspectRatio === "9:16" ? 900 : 1600,
        height: aspectRatio === "9:16" ? 300 : 220,
        font: {
          family: "Arial",
          size: aspectRatio === "9:16" ? 42 : 48,
          color: "#ffffff"
        },
        background: {
          color: "#101827",
          opacity: 0.65,
          padding: 20,
          borderRadius: 8
        },
        alignment: {
          horizontal: "center",
          vertical: "center"
        }
      },
      start: start,
      length: length,
      position: "center",
      transition: { in: "fade", out: "fade" }
    });
  });

  var tracks = [
    { clips: sceneClips },
    { clips: textClips }
  ];

  // 4. Seslendirme ve muzik.
  if (audioMode === "voice" || audioMode === "both") {
    tracks.push({
      clips: [{
        asset: {
          type: "audio",
          prompt: String(plan.narration || plan.script || topic)
            .substring(0, 4000),
          model: voiceModel.model
        },
        start: 0,
        length: duration
      }]
    });
  }

  if (audioMode === "music" || audioMode === "both") {
    tracks.push({
      clips: [{
        asset: {
          type: "audio",
          prompt:
            "Instrumental background music for a Turkish short video. " +
            "Topic: " + topic +
            ". No vocals. No copyrighted song imitation. " +
            "Suitable, polished, modern mood.",
          model: musicModel.model
        },
        start: 0,
        length: duration
      }]
    });
  }

  // 5. Shotstack render istegi.
  var edit = {
    timeline: {
      background: "#101827",
      tracks: tracks
    },
    output: {
      format: "mp4",
      resolution: "preview",
      aspectRatio: aspectRatio,
      fps: 25
    }
  };

  var response = UrlFetchApp.fetch(
    ALVES_VIDEO_V2.STAGE_URL + "/render",
    {
      method: "post",
      contentType: "application/json",
      headers: {
        "x-api-key": apiKey,
        "Accept": "application/json"
      },
      payload: JSON.stringify(edit),
      muteHttpExceptions: true
    }
  );

  var httpStatus = response.getResponseCode();
  var raw = response.getContentText();
  var data;

  try {
    data = JSON.parse(raw);
  } catch (e) {
    throw new Error(
      "Shotstack JSON yaniti okunamadi. HTTP " +
      httpStatus + ": " + raw.substring(0, 1500)
    );
  }

  var renderId = data && data.response && data.response.id;

  if (httpStatus < 200 || httpStatus >= 300 || !renderId) {
    throw new Error(
      "Render istegi basarisiz. HTTP " + httpStatus +
      ": " + raw.substring(0, 2000)
    );
  }

  var meta = {
    renderId: renderId,
    topic: topic,
    category: category,
    audioMode: audioMode,
    aspectRatio: aspectRatio,
    duration: duration,
    title: plan.title || topic,
    script: plan.script || "",
    narration: plan.narration || plan.script || "",
    sceneCount: scenes.length,
    imageModel: imageModel.model,
    voiceModel:
      audioMode === "voice" || audioMode === "both"
        ? voiceModel.model : "",
    musicModel:
      audioMode === "music" || audioMode === "both"
        ? musicModel.model : "",
    createdAt: new Date().toISOString()
  };

  props.setProperty(
    ALVES_VIDEO_V2.PROPERTY_LAST_RENDER, renderId
  );
  props.setProperty(
    ALVES_VIDEO_V2.PROPERTY_LAST_META, JSON.stringify(meta)
  );

  try {
    alvesHubLogV2_(
      "VIDEO_V2",
      "Render baslatildi: " + renderId +
      " | " + topic + " | " + duration + " sn | " + aspectRatio
    );
  } catch (ignored) {}

  return {
    ok: true,
    version: ALVES_VIDEO_V2.VERSION,
    status: data.response.status || "queued",
    renderId: renderId,
    title: meta.title,
    topic: topic,
    audioMode: audioMode,
    aspectRatio: aspectRatio,
    duration: duration,
    sceneCount: scenes.length,
    message: "Render istegi kabul edildi. Durum icin alvesVideoCheckV2 calistir."
  };
}
function alvesVideoCreateTestV2() {
  try {
    var result = alvesVideoCreateV2({
      topic: "Teknoloji ve yapay zekânın geleceği",
      audioMode: "both",
      aspectRatio: "9:16",
      duration: 15
    });

    Logger.log("ALVES VIDEO SONUCU:");
    Logger.log(JSON.stringify(result, null, 2));

    return result;

  } catch (error) {
    Logger.log("ALVES VIDEO HATASI:");
    Logger.log(error.message);
    throw error;
  }
}
function alvesVideoCheckV2() {
  var props = PropertiesService.getScriptProperties();

  var apiKey = props.getProperty("SHOTSTACK_API_KEY");
  var renderId = props.getProperty(
    ALVES_VIDEO_V2.PROPERTY_LAST_RENDER
  );

  if (!apiKey) {
    throw new Error("SHOTSTACK_API_KEY bulunamadi.");
  }

  if (!renderId) {
    throw new Error("Kontrol edilecek Render ID bulunamadi.");
  }

  var url =
    ALVES_VIDEO_V2.STAGE_URL +
    "/render/" +
    encodeURIComponent(renderId);

  var response = UrlFetchApp.fetch(url, {
    method: "get",
    headers: {
      "x-api-key": apiKey,
      "Accept": "application/json"
    },
    muteHttpExceptions: true
  });

  var httpStatus = response.getResponseCode();
  var raw = response.getContentText();

  var data;

  try {
    data = JSON.parse(raw);
  } catch (e) {
    throw new Error("Shotstack yaniti okunamadi: " + raw);
  }

  if (httpStatus < 200 || httpStatus >= 300) {
    throw new Error(
      "Video kontrol hatasi HTTP " +
      httpStatus + ": " + raw.substring(0, 1500)
    );
  }

 var result = data.response || data;

  Logger.log("SHOTSTACK TAM HATA YANITI:");
Logger.log(JSON.stringify(result, null, 2));

  var status = result.status || "unknown";
  var videoUrl = result.url || "";

  var output = {
    ok: true,
    renderId: renderId,
    status: status,
    videoUrl: videoUrl,
    message: status === "done"
      ? "Video hazir."
      : status === "failed"
        ? "Video render islemi basarisiz."
        : "Video henuz hazirlaniyor."
  };

  Logger.log("ALVES VIDEO KONTROL SONUCU:");
  Logger.log(JSON.stringify(output, null, 2));

  return output;
}

/* =========================================================
   ALVES AGENT CORE V1
   Merkez + 6 uzman ajan + görev kayıt sistemi
   Mevcut Code.gs kodlarını değiştirmez.
========================================================= */

var ALVES_AGENT_CORE_V1 = {
  VERSION: "1.0.0",
  TASK_SHEET: "agent_tasks",
  LOG_SHEET: "agent_logs",
  AGENTS: [
    {id:"manager", name:"Merkez Yönetici", role:"Görev dağıtımı ve koordinasyon"},
    {id:"research", name:"Araştırma Ajanı", role:"Türkiye ve global pazar araştırması"},
    {id:"sourcing", name:"Tedarik Ajanı", role:"Tedarikçi, fiyat, MOQ, stok ve kargo analizi"},
    {id:"finance", name:"Finans Ajanı", role:"Maliyet, net kâr ve kârlılık analizi"},
    {id:"product", name:"Ürün Ajanı", role:"Ürün ve stok değerlendirmesi"},
    {id:"order", name:"Sipariş Ajanı", role:"Sipariş ve satış analizi"},
    {id:"marketing", name:"Pazarlama Ajanı", role:"İçerik ve pazarlama stratejisi"},
    {id:"report", name:"Raporlama Ajanı", role:"Sonuç ve performans raporları"}
  ]
};
 

/* İlk kurulum */
function alvesGetFinalReportV1() {
  var taskId = "AG-50941AAC";

  var ss = alvesHubGetSpreadsheetV2_();
  var sheet = ss.getSheetByName(ALVES_AGENT_CORE_V1.TASK_SHEET);

  if (!sheet) {
    throw new Error("Agent görev tablosu bulunamadı.");
  }

  var data = sheet.getDataRange().getValues();

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === taskId) {
      var result = String(data[i][7] || "");

      Logger.log(JSON.stringify({
        id: taskId,
        status: data[i][6],
        resultLength: result.length,
        result: result
      }, null, 2));

      return;
    }
  }

  Logger.log("Rapor görevi bulunamadı: " + taskId);
}
/* Güvenli tablo erişimi */
function alvesGetFinalReportV1() {
  var taskId = "AG-50941AAC";
  var sheet = alvesAgentCoreSheetV1_("TASKS");
  var data = sheet.getDataRange().getValues();

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === taskId) {
      var result = String(data[i][7] || "");

      Logger.log(JSON.stringify({
        id: taskId,
        status: data[i][5],
        resultLength: result.length,
        result: result
      }, null, 2));

      return;
    }
  }

  Logger.log("Rapor görevi bulunamadı: " + taskId);
}

/* Sistem kayıtları */
function alvesAgentCoreLogV1_(agentId, event, message) {
  var ss = alvesHubGetSpreadsheetV2_();
  var name = ALVES_AGENT_CORE_V1.LOG_SHEET;
  var sh = ss.getSheetByName(name);

  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(["id", "createdAt", "agentId", "event", "message"]);
    sh.setFrozenRows(1);
  }

  sh.appendRow([
    Utilities.getUuid(),
    new Date().toISOString(),
    String(agentId || "system"),
    String(event || "INFO"),
    String(message || "")
  ]);

  if (sh.getLastRow() > 1001) {
    sh.deleteRows(2, sh.getLastRow() - 1001);
  }
}

/* Ajan listesini getir */
function alvesAgentCoreAgentsV1() {
  return {
    ok:true,
    version:ALVES_AGENT_CORE_V1.VERSION,
    agents:ALVES_AGENT_CORE_V1.AGENTS
  };
}

/* Görev oluştur */
function alvesAgentCreateTaskV1(agentId,title,input) {
  agentId = String(agentId || "").trim();
  title = String(title || "").trim();
  input = String(input || "").trim();

  var agent = ALVES_AGENT_CORE_V1.AGENTS.find(function(a) {
    return a.id === agentId;
  });

  if (!agent) throw new Error("Geçersiz ajan.");
  if (!title) throw new Error("Görev başlığı zorunlu.");
  if (!input) throw new Error("Görev açıklaması zorunlu.");
  if (input.length > 12000) throw new Error("Görev metni çok uzun.");

  alvesAgentCoreInitV1();

  var id = "AG-" + Utilities.getUuid().substring(0,8).toUpperCase();
  var now = new Date().toISOString();

  var sh = alvesAgentCoreSheetV1_(ALVES_AGENT_CORE_V1.TASK_SHEET);
  sh.appendRow([
    id,now,agent.id,agent.name,title,input,
    "BEKLIYOR","","",""
  ]);

  alvesAgentCoreLogV1_(agent.id,"TASK_CREATED",title+" ["+id+"]");

  return {
    ok:true,
    taskId:id,
    agent:agent.name,
    status:"BEKLIYOR",
    message:"Görev kuyruğa eklendi."
  };
}

/* Görev çalıştır */

function alvesAgentRunTaskV1(taskId) {
  taskId = String(taskId || "").trim();
  if (!taskId) throw new Error("Görev ID gerekli.");

  var lock = LockService.getScriptLock();
  var sh, rowIndex = -1, task = null, agent = null;

  // 1. Görevi güvenli şekilde al ve çalışıyor olarak işaretle.
  lock.waitLock(20000);

  try {
    sh = alvesAgentCoreSheetV1_(ALVES_AGENT_CORE_V1.TASK_SHEET);
    var values = sh.getDataRange().getValues();

    for (var i = 1; i < values.length; i++) {
      if (String(values[i][0]) === taskId) {
        rowIndex = i + 1;
        task = {
          id: String(values[i][0]),
          agentId: String(values[i][2]),
          agentName: String(values[i][3]),
          title: String(values[i][4]),
          input: String(values[i][5]),
          status: String(values[i][6])
        };
        break;
      }
    }

    if (!task) throw new Error("Görev bulunamadı.");

    if (task.status === "TAMAMLANDI") {
      return {
        ok: true,
        message: "Bu görev zaten tamamlandı.",
        taskId: taskId
      };
    }

    if (task.status === "CALISIYOR") {
      throw new Error("Görev zaten çalışıyor.");
    }

    agent = ALVES_AGENT_CORE_V1.AGENTS.find(function(a) {
      return a.id === task.agentId;
    });

    if (!agent) throw new Error("Görev ajanı bulunamadı.");

    sh.getRange(rowIndex, 7).setValue("CALISIYOR");
    sh.getRange(rowIndex, 9).setValue("");
    alvesAgentCoreLogV1_(agent.id, "TASK_STARTED", task.title);

  } finally {
    lock.releaseLock();
  }

  // 2. Ajanın görev prompt'unu hazırla.
  var prompt =
    "Sen ALVES AI sisteminde çalışan uzman bir ajansın.\n" +
    "Ajan: " + agent.name + "\n" +
    "Uzmanlık: " + agent.role + "\n" +
    "Görev: " + task.title + "\n\n" +
    "Kullanıcı girdisi:\n" + task.input + "\n\n" +
    "Türkçe, açık, uygulanabilir ve dürüst yanıt ver. " +
    "Doğrulanmamış fiyat, veri, kaynak veya araştırmayı gerçekmiş gibi " +
    "sunma. Veri yoksa bunu belirt. Finansal kesin kazanç iddiası yapma. " +
    "Gerçek dünyada satın alma, satış, yayınlama veya para transferi yapma. " +
    "Sadece analiz ve sonuç üret.";

  // 3. Gemini geçici hatalarında otomatik tekrar dene.
  var answer = null;
  var lastError = null;
  var maxAttempts = 1;

  for (var attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      answer = alvesShortsAskGeminiV1_(prompt);
      if (!answer) throw new Error("Gemini boş yanıt döndürdü.");
      lastError = null;
      break;

    } catch (error) {
      lastError = error;
      var errorText = String(error.message || error);

      var temporaryError =
        /503|429|500|502|504|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|timed out|timeout|temporary|network/i
        .test(errorText);

      if (!temporaryError || attempt === maxAttempts) {
        break;
      }

      var waitSeconds = Math.pow(2, attempt);
      alvesAgentCoreLogV1_(
        agent.id,
        "GEMINI_RETRY",
        "Deneme " + attempt + "/" + maxAttempts +
        ". " + waitSeconds + " saniye beklenecek. " + errorText
      );

      Utilities.sleep(waitSeconds * 1000);
    }
  }

  // 4. Sonuçları tabloya kaydet.
  lock.waitLock(20000);

  try {
    var currentSh = alvesAgentCoreSheetV1_(
      ALVES_AGENT_CORE_V1.TASK_SHEET
    );
    var currentData = currentSh.getDataRange().getValues();
    var currentRow = -1;

    for (var j = 1; j < currentData.length; j++) {
      if (String(currentData[j][0]) === taskId) {
        currentRow = j + 1;
        break;
      }
    }

    if (currentRow === -1) {
      throw new Error("Görev sonucu kaydedilemedi: Görev bulunamadı.");
    }

    if (lastError) {
      var finalError = String(lastError.message || lastError);
      var retryable =
        /503|429|500|502|504|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|timed out|timeout|temporary|network/i
        .test(finalError);

      currentSh.getRange(currentRow, 7).setValue(
        retryable ? "BEKLIYOR" : "HATA"
      );
      currentSh.getRange(currentRow, 9).setValue(finalError);
      currentSh.getRange(currentRow, 10).setValue(
        new Date().toISOString()
      );

      alvesAgentCoreLogV1_(
        agent.id,
        retryable ? "TASK_RETRY_PENDING" : "TASK_ERROR",
        finalError
      );

      if (retryable) {
        return {
          ok: false,
          taskId: taskId,
          agent: agent.name,
          status: "BEKLIYOR",
          message: "Gemini geçici olarak yanıt vermedi. Görev korunuyor. Daha sonra yeniden çalıştırabilirsin.",
          error: finalError
        };
      }

      throw new Error(finalError);
    }

    currentSh.getRange(currentRow, 8).setValue(answer);
    currentSh.getRange(currentRow, 7).setValue("TAMAMLANDI");
    currentSh.getRange(currentRow, 9).setValue("");
    currentSh.getRange(currentRow, 10).setValue(
      new Date().toISOString()
    );

    alvesAgentCoreLogV1_(
      agent.id,
      "TASK_COMPLETED",
      task.title
    );

    return {
      ok: true,
      taskId: taskId,
      agent: agent.name,
      status: "TAMAMLANDI",
      result: answer
    };

  } finally {
    lock.releaseLock();
  }
}


/* Görev listesi */
function alvesAgentCoreTasksV1(limit) {
  limit = Math.max(1,Math.min(Number(limit||30),100));

  var sh = alvesAgentCoreSheetV1_(ALVES_AGENT_CORE_V1.TASK_SHEET);
  var values = sh.getDataRange().getValues();
  var items=[];

  for(var i=values.length-1;i>=1 && items.length<limit;i--){
    var r=values[i];
    items.push({
      id:String(r[0]),
      createdAt:String(r[1]),
      agentId:String(r[2]),
      agentName:String(r[3]),
      title:String(r[4]),
      input:String(r[5]),
      status:String(r[6]),
      result:String(r[7]||""),
      error:String(r[8]||""),
      completedAt:String(r[9]||"")
    });
  }

  return {ok:true,items:items};
}

/* Son kayıtlar */
function alvesAgentCoreLogsV1(limit) {
  limit=Math.max(1,Math.min(Number(limit||30),100));

  var sh=alvesAgentCoreSheetV1_(ALVES_AGENT_CORE_V1.LOG_SHEET);
  var values=sh.getDataRange().getValues();
  var items=[];

  for(var i=values.length-1;i>=1 && items.length<limit;i--){
    var r=values[i];
    items.push({
      id:String(r[0]),
      createdAt:String(r[1]),
      agentId:String(r[2]),
      event:String(r[3]),
      message:String(r[4])
    });
  }

  return {ok:true,items:items};
}

/* Ajan merkezi durum özeti */
function alvesAgentCoreStatusV1() {
  alvesAgentCoreInitV1();

  var tasks=alvesAgentCoreTasksV1(100).items;
  var counts={BEKLIYOR:0,CALISIYOR:0,TAMAMLANDI:0,HATA:0};

  tasks.forEach(function(t){
    if(counts[t.status]!==undefined) counts[t.status]++;
  });

  return {
    ok:true,
    version:ALVES_AGENT_CORE_V1.VERSION,
    agentCount:ALVES_AGENT_CORE_V1.AGENTS.length,
    taskCounts:counts,
    agents:ALVES_AGENT_CORE_V1.AGENTS,
    recentTasks:tasks.slice(0,10),
    generatedAt:new Date().toISOString()
  };
}

/* =====================================================
   ALVES SOURCING API V1
   Teklif kaydetme, maliyet hesaplama ve karşılaştırma
===================================================== */

function alvesSourcingSheetV1_() {
  var ss = alvesHubGetSpreadsheetV2_();
  var sh = ss.getSheetByName("ALVES_Sourcing_Offers");

  if (!sh) {
    sh = ss.insertSheet("ALVES_Sourcing_Offers");
    sh.appendRow(["id", "createdAt", "data"]);
    sh.setFrozenRows(1);
  }

  return sh;
}

function alvesSourcingRatesV1_() {
  var response = UrlFetchApp.fetch(
    "https://open.er-api.com/v6/latest/USD",
    { muteHttpExceptions: true }
  );

  if (response.getResponseCode() !== 200) {
    throw new Error("Döviz kuru servisine ulaşılamadı.");
  }

  var result = JSON.parse(response.getContentText());

  if (result.result !== "success" || !result.rates) {
    throw new Error("Döviz kuru verisi geçersiz.");
  }

  return result.rates;
}

function alvesSourcingConvertV1_(amount, currency, rates, buffer) {
  amount = Number(amount || 0);
  currency = String(currency || "TRY").toUpperCase();

  if (currency === "TRY") return amount * (1 + buffer / 100);

  if (!rates[currency] || !rates.TRY) {
    throw new Error("Desteklenmeyen para birimi: " + currency);
  }

  return amount * (rates.TRY / rates[currency]) *
    (1 + buffer / 100);
}

function alvesSourcingCalculateV1_(p, rates) {
  var quantity = Number(p.quantity || 1);
  var unitPrice = Number(p.unitPrice || 0);
  var buffer = Number(p.fxBufferPct || 0);

  if (quantity < 1 || unitPrice <= 0) {
    throw new Error("Adet ve birim fiyat geçerli olmalıdır.");
  }

  var goods = alvesSourcingConvertV1_(
    unitPrice * quantity, p.currency, rates, buffer
  );

  var freight = alvesSourcingConvertV1_(
    p.shippingForeign, p.currency, rates, buffer
  );

  var insurance = alvesSourcingConvertV1_(
    p.insuranceForeign, p.currency, rates, buffer
  );

  var customsBase = goods + freight + insurance;

  var customs = customsBase *
    Number(p.customsDutyPct || 0) / 100;

  var vat = (customsBase + customs) *
    Number(p.vatPct || 0) / 100;

  var paymentFee = customsBase *
    Number(p.paymentFeePct || 0) / 100;

  var total =
    customsBase +
    customs +
    vat +
    paymentFee +
    Number(p.domesticShippingTL || 0) +
    Number(p.customsFixedTL || 0) +
    Number(p.brokerFeeTL || 0) +
    Number(p.otherFeesTL || 0);

  return {
    currency: p.currency,
    quantity: quantity,
    exchangeBufferPct: buffer,
    goodsCostTL: Math.round(goods * 100) / 100,
    shippingTL: Math.round(freight * 100) / 100,
    insuranceTL: Math.round(insurance * 100) / 100,
    customsTL: Math.round(customs * 100) / 100,
    vatTL: Math.round(vat * 100) / 100,
    paymentFeeTL: Math.round(paymentFee * 100) / 100,
    domesticShippingTL: Number(p.domesticShippingTL || 0),
    customsFixedTL: Number(p.customsFixedTL || 0),
    brokerFeeTL: Number(p.brokerFeeTL || 0),
    otherFeesTL: Number(p.otherFeesTL || 0),
    totalCostTL: Math.round(total * 100) / 100,
    unitLandedCostTL: Math.round(total / quantity * 100) / 100
  };
}

function alvesSourcingApiV1(action, payload) {
  try {
    payload = payload || {};

    if (action === "getRates") {
      var rates = alvesSourcingRatesV1_();

      return {
        ok: true,
        data: {
          USDTRY: rates.TRY,
          EURTRY: rates.TRY / rates.EUR,
          CNYTRY: rates.TRY / rates.CNY,
          updatedAt: new Date().toISOString()
        }
      };
    }

    if (action === "previewOffer") {
      var previewRates = alvesSourcingRatesV1_();
      return {
        ok: true,
        data: alvesSourcingCalculateV1_(payload, previewRates)
      };
    }

    if (action === "saveOffer") {
      if (!payload.productName || !payload.supplierName ||
          !payload.productUrl) {
        throw new Error("Ürün, tedarikçi ve ilan bağlantısı zorunludur.");
      }

      if (!payload.stockAvailable || !payload.supplierVerified) {
        throw new Error("Stok ve tedarikçi kontrolü tamamlanmalıdır.");
      }

      var saveRates = alvesSourcingRatesV1_();
      var calculation = alvesSourcingCalculateV1_(payload, saveRates);
      var sh = alvesSourcingSheetV1_();

      var id = "SRC-" + Utilities.getUuid().substring(0, 8).toUpperCase();

      var record = Object.assign({}, payload, {
        id: id,
        calculation: calculation,
        savedAt: new Date().toISOString()
      });

      sh.appendRow([
        id,
        new Date().toISOString(),
        JSON.stringify(record)
      ]);

      return {
        ok: true,
        data: {
          id: id,
          message: "Tedarik teklifi kaydedildi.",
          calculation: calculation
        }
      };
    }

    if (action === "listOffers") {
      var listSheet = alvesSourcingSheetV1_();
      var last = listSheet.getLastRow();
      var items = [];

      if (last >= 2) {
        var rows = listSheet.getRange(2, 1, last - 1, 3).getValues();

        rows.forEach(function(row) {
          try {
            items.push(JSON.parse(String(row[2])));
          } catch (e) {}
        });
      }

      return { ok: true, data: { items: items } };
    }

    if (action === "compareOffers") {
      var productName = String(payload.productName || "")
        .trim().toLocaleLowerCase("tr-TR");

      var compareQuantity = Number(payload.quantity || 1);

      if (!productName) {
        throw new Error("Karşılaştırılacak ürün adını yaz.");
      }

      var compareSheet = alvesSourcingSheetV1_();
      var compareLast = compareSheet.getLastRow();
      var offers = [];

      if (compareLast >= 2) {
        var compareRows = compareSheet
          .getRange(2, 1, compareLast - 1, 3)
          .getValues();

        compareRows.forEach(function(row) {
          try {
            var item = JSON.parse(String(row[2]));

            if (
              String(item.productName || "")
                .trim().toLocaleLowerCase("tr-TR") !== productName
            ) return;

            if (
              !item.stockAvailable ||
              !item.supplierVerified ||
              Number(item.moq || 1) > compareQuantity
            ) return;

            var adjusted = Object.assign({}, item, {
              quantity: compareQuantity
            });

            var rates = alvesSourcingRatesV1_();
            var calculation = alvesSourcingCalculateV1_(adjusted, rates);

            offers.push({
              id: item.id,
              source: item.source,
              supplierName: item.supplierName,
              productName: item.productName,
              productUrl: item.productUrl,
              calculation: calculation,
              deliveryDays: item.deliveryDays,
              rating: item.rating
            });
          } catch (e) {}
        });
      }

      offers.sort(function(a, b) {
        return a.calculation.totalCostTL - b.calculation.totalCostTL;
      });

      return {
        ok: true,
        data: {
          productName: payload.productName,
          quantity: compareQuantity,
          offerCount: offers.length,
          bestOffer: offers.length ? offers[0] : null,
          offers: offers,
          note: offers.length
            ? "Teklifler kayıtlı bilgilere göre sıralandı. Satın almadan önce fiyat ve stok tekrar doğrulanmalıdır."
            : "Bu ürün için uygun kayıtlı teklif bulunamadı."
        }
      };
    }

    if (action === "listApprovals") {
      return {
        ok: true,
        data: {
          items: [],
          note: "Satın alma onay akışı henüz etkinleştirilmedi."
        }
      };
    }

    throw new Error("Bilinmeyen tedarik işlemi: " + action);

  } catch (error) {
    return {
      ok: false,
      error: error.message || String(error)
    };
  }
}
function alvesAgentCreateSourcingTestV1() {
  var result = alvesAgentCreateTaskV1(
    "sourcing",
    "ALVES AI tedarik ajanı testi",
    "Türkiye ve global pazarda düşük maliyetle satılabilecek 3 ürün fikri belirle. Her ürün için tahmini tedarik maliyeti, olası satış fiyatı, kargo ve gümrük risklerini değerlendir. Doğrulanmamış fiyatları kesin bilgi gibi sunma."
  );

  Logger.log(JSON.stringify(result, null, 2));
  return result;
}
function alvesAgentRunSourcingTestV1() {
  var result = alvesAgentRunTaskV1("AG-68EA5728");

  Logger.log(JSON.stringify(result, null, 2));

  return result;
}
function alvesAgentCreateFinanceTestV1() {
  var result = alvesAgentCreateTaskV1(
    "finance",
    "ALVES AI finans ajanı testi",
    "Bir ürünün alış maliyeti 100 TL, kargo 25 TL, paketleme 10 TL, pazaryeri komisyonu satış fiyatının yüzde 15'i ve satış fiyatı 250 TL. Net kârı, kâr marjını ve başabaş satış fiyatını hesapla. İşlem adımlarını göster."
  );

  Logger.log(JSON.stringify(result, null, 2));
  return result;
}
function alvesAgentRunFinanceTestV1() {
  var result = alvesAgentRunTaskV1("AG-D2B40FA9");

  Logger.log(JSON.stringify(result, null, 2));
  return result;
}

function alvesAgentCreateResearchTestV1() {
  var result = alvesAgentCreateTaskV1(
    "research",
    "ALVES AI ürün araştırma testi",
    "Türkiye ve global pazarda düşük başlangıç sermayesiyle satılabilecek 5 fiziksel ürün araştır. Her ürün için hedef müşteri, talep potansiyeli, rekabet, tahmini tedarik maliyeti, olası satış fiyatı ve riskleri belirt. Türkiye ve global pazarları ayrı değerlendir. Gerçek zamanlı araştırma yapmadıysan bunu açıkça belirt; tahminleri doğrulanmış veri gibi sunma. En mantıklı 2 ürünü gerekçeleriyle seç."
  );

  Logger.log(JSON.stringify(result, null, 2));
  return result;
}
function alvesAgentRunResearchTestV1() {
  var result = alvesAgentRunTaskV1("AG-CEDF8DFA");

  Logger.log(JSON.stringify(result, null, 2));
  return result;
}

/* ==========================================
   ALVES AI - AJANLAR ARASI GÖREV AKIŞI V1
   Araştırma -> Tedarik -> Finans -> Rapor
========================================== */

function alvesAgentStartProductWorkflowV1() {
  var workflowId =
    "WF-" + Utilities.getUuid().substring(0, 8).toUpperCase();

  PropertiesService.getScriptProperties().setProperty(
    "ALVES_ACTIVE_PRODUCT_WORKFLOW_V1",
    workflowId
  );

  var task = alvesAgentCreateTaskV1(
    "research",
    "ALVES_PIPELINE|" + workflowId + "|RESEARCH",
    "Türkiye ve global pazarda düşük başlangıç sermayesiyle " +
    "test edilebilecek 5 fiziksel ürün fırsatı araştır. " +
    "Hedef müşteri, talep, rekabet, tahmini maliyet, satış fiyatı " +
    "ve riskleri değerlendir. En iyi 2 ürünü seç. " +
    "Canlı veri erişimin yoksa bunu açıkça belirt. " +
    "Tahminleri doğrulanmış bilgi gibi sunma."
  );

  return {
    ok: true,
    workflowId: workflowId,
    status: "BASLADI",
    firstAgent: task.agent,
    taskId: task.taskId,
    message: "ALVES AI ürün araştırma akışı başlatıldı."
  };
}


/* Sıradaki ajanı çalıştır ve sonucu sonraki ajana aktar */
function alvesAgentRunNextProductWorkflowStepV1() {
  var props = PropertiesService.getScriptProperties();
  var workflowId = props.getProperty(
    "ALVES_ACTIVE_PRODUCT_WORKFLOW_V1"
  );

  if (!workflowId) {
    throw new Error(
      "Aktif iş akışı bulunamadı. Önce başlangıç fonksiyonunu çalıştır."
    );
  }

  var prefix = "ALVES_PIPELINE|" + workflowId + "|";
  var taskData = alvesAgentCoreTasksV1(100);
  var tasks = taskData.items || [];

  var workflowTasks = tasks.filter(function(task) {
    return String(task.title || "").indexOf(prefix) === 0;
  });

  var pendingTask = null;

  for (var i = 0; i < workflowTasks.length; i++) {
    if (workflowTasks[i].status === "BEKLIYOR") {
      pendingTask = workflowTasks[i];
      break;
    }
  }

  if (!pendingTask) {
    var running = workflowTasks.find(function(task) {
      return task.status === "CALISIYOR";
    });

    if (running) {
      return {
        ok: true,
        status: "CALISIYOR",
        message: "Bir görev halen çalışıyor.",
        taskId: running.id
      };
    }

    var failed = workflowTasks.find(function(task) {
      return task.status === "HATA";
    });

    if (failed) {
      return {
        ok: false,
        status: "HATA",
        taskId: failed.id,
        message: "Bir aşama hata verdi. Hata: " + failed.error
      };
    }

    return {
      ok: false,
      status: "GOREV_BULUNAMADI",
      message: "Bekleyen iş akışı görevi bulunamadı."
    };
  }

  // Mevcut görevi çalıştır.
  var execution = alvesAgentRunTaskV1(pendingTask.id);

  // Görev tamamlanmadıysa sonraki ajana geçme.
  if (!execution.ok || execution.status !== "TAMAMLANDI") {
    return execution;
  }

  var previousResult = String(execution.result || "");

  // Sonraki ajana aktarılacak metni sınırla.
  if (previousResult.length > 10000) {
    previousResult = previousResult.substring(0, 10000) +
      "\n[Önceki sonuç uzun olduğu için kısaltıldı.]";
  }

  var nextTask = null;
  var nextAgentId = "";
  var nextTitle = "";
  var nextInput = "";

  // ARAŞTIRMA -> TEDARİK
  if (pendingTask.agentId === "research") {
    nextAgentId = "sourcing";
    nextTitle = prefix + "SOURCING";

    nextInput =
      "Araştırma Ajanının tamamladığı sonuç aşağıdadır:\n\n" +
      previousResult +
      "\n\nBu sonuçları temel alarak en iyi ürün fırsatlarını " +
      "tedarik açısından değerlendir. Tedarik maliyeti, MOQ, " +
      "stok, kargo, teslimat, gümrük ve satıcı güvenilirliğini " +
      "incele. Gerçek tedarikçi veya canlı fiyat doğrulaması " +
      "yapmadıysan bunu açıkça belirt. Uydurma teklif üretme.";
  }

  // TEDARİK -> FİNANS
  else if (pendingTask.agentId === "sourcing") {
    nextAgentId = "finance";
    nextTitle = prefix + "FINANCE";

    nextInput =
      "Tedarik Ajanının tamamladığı analiz aşağıdadır:\n\n" +
      previousResult +
      "\n\nBu verilerle en mantıklı ürünlerin finansal " +
      "fizibilitesini yap. Birim maliyet, kargo, paketleme, " +
      "komisyon, tahmini vergi ve diğer giderleri ayrı göster. " +
      "Net kâr, kâr marjı, başabaş fiyatı ve başlangıç sermayesi " +
      "hesapla. Bilinmeyen giderleri açıkça belirt; kesin kazanç " +
      "vaat etme.";
  }

  // FİNANS -> YÖNETİCİ RAPORU
  else if (pendingTask.agentId === "finance") {
    nextAgentId = "report";
    nextTitle = prefix + "REPORT";

    nextInput =
      "Finans Ajanının tamamladığı analiz aşağıdadır:\n\n" +
      previousResult +
      "\n\nYönetici raporu hazırla. Ürün fırsatlarını, " +
      "maliyetleri, net kâr tahminlerini, riskleri ve veri " +
      "güvenilirliğini özetle. En mantıklı ürünleri sırala. " +
      "Hangi bilgilerin doğrulanması gerektiğini belirt. " +
      "Kullanıcıya uygulanabilir bir sonraki adım öner. " +
      "Satın alma veya ödeme gerçekleştirme.";
  }

  // RAPOR TAMAMLANDI
  else if (pendingTask.agentId === "report") {
    props.deleteProperty("ALVES_ACTIVE_PRODUCT_WORKFLOW_V1");

    return {
      ok: true,
      workflowId: workflowId,
      status: "TAMAMLANDI",
      finalReport: previousResult,
      message: "Bütün ajan aşamaları tamamlandı."
    };
  }

  else {
    throw new Error(
      "Bu iş akışında tanımlanmamış ajan: " + pendingTask.agentId
    );
  }

  // Sonraki görev oluşturulur.
  nextTask = alvesAgentCreateTaskV1(
    nextAgentId,
    nextTitle,
    nextInput
  );

  return {
    ok: true,
    workflowId: workflowId,
    completedAgent: execution.agent,
    completedTaskId: pendingTask.id,
    nextAgent: nextTask.agent,
    nextTaskId: nextTask.taskId,
    status: "SONRAKI_AJAN_HAZIR",
    message: execution.agent +
      " tamamlandı. Sonuç sonraki ajana aktarıldı."
  };
}


/* İş akışının durumunu görüntüle */
function alvesAgentProductWorkflowStatusV1() {
  var workflowId = PropertiesService.getScriptProperties()
    .getProperty("ALVES_ACTIVE_PRODUCT_WORKFLOW_V1");

  if (!workflowId) {
    var emptyResult = {
      ok: true,
      status: "AKTIF_AKIS_YOK"
    };

    console.log(JSON.stringify(emptyResult, null, 2));
    return emptyResult;
  }

  var prefix = "ALVES_PIPELINE|" + workflowId + "|";
  var data = alvesAgentCoreTasksV1(100);

  var items = (data.items || []).filter(function(task) {
    return String(task.title || "").indexOf(prefix) === 0;
  });

  var result = {
    ok: true,
    workflowId: workflowId,
    tasks: items
  };

  console.log(JSON.stringify(result, null, 2));
  return result;
}
function alvesAgentPipelineStartV1() {
  var props = PropertiesService.getScriptProperties();

  var pipelineId = "ALVES-PIPE-" + Utilities.getUuid().slice(0, 8);

  var pipeline = {
    id: pipelineId,
    status: "BASLADI",
    currentStep: "research",
    steps: ["research", "sourcing", "finance", "manager"],
    createdAt: new Date().toISOString()
  };

  props.setProperty("ALVES_PIPELINE_ID", pipelineId);
  props.setProperty("ALVES_PIPELINE_STATUS", "BASLADI");
  props.setProperty("ALVES_PIPELINE_DATA", JSON.stringify(pipeline));

  console.log(JSON.stringify(pipeline, null, 2));

  return {
    ok: true,
    message: "ALVES AI iş akışı oluşturuldu.",
    pipeline: pipeline
  };
}

/**
 * ALVES AI - Çoklu Ajan İş Akışı
 * Araştırma → Tedarik → Finans → Yönetici
 * Mevcut görev sistemini kullanır.
 */

function alvesAgentPipelineRunV1() {
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty("ALVES_PIPELINE_DATA");

  if (!raw) {
    throw new Error("Aktif pipeline bulunamadı. Önce alvesAgentPipelineStartV1 çalıştır.");
  }

  var pipeline = JSON.parse(raw);

  if (pipeline.status === "TAMAMLANDI") {
    return {
      ok: true,
      message: "Bu iş akışı zaten tamamlanmış.",
      pipelineId: pipeline.id
    };
  }

  var stages = [
    {
      id: "research",
      title: "ALVES AI - Pazar ve Ürün Araştırması",
      input: "Türkiye ve global pazarda düşük başlangıç sermayesiyle satılabilecek 5 fiziksel ürün belirle. Hedef müşteri, talep, rekabet, tahmini maliyet, satış fiyatı ve riskleri değerlendir. Canlı araştırma yapmadıysan açıkça belirt."
    },
    {
      id: "sourcing",
      title: "ALVES AI - Tedarik Analizi",
      input: "Araştırma ajanının ürünlerini tedarik açısından değerlendir. MOQ, ürün maliyeti, kargo, teslimat, gümrük ve tedarikçi güvenilirliğini incele. Gerçek veriler ile tahminleri ayır."
    },
    {
      id: "finance",
      title: "ALVES AI - Finans ve Net Kâr Analizi",
      input: "Önceki ajanların bulgularını kullan. Ürün başına toplam maliyet, komisyon, kargo, vergi, net kâr, kâr marjı ve başabaş fiyatını hesapla. Eksik verileri belirt."
    },
    {
      id: "manager",
      title: "ALVES AI - Yönetici Karar Raporu",
      input: "Önceki ajanların tüm sonuçlarını birleştir. En mantıklı ürünleri sırala. Sermaye ihtiyacı, riskler ve sonraki adımları içeren karar raporu hazırla."
    }
  ];

  var results = [];

  for (var i = 0; i < stages.length; i++) {
    var stage = stages[i];

    var taskInput = stage.input;

    if (i > 0) {
      taskInput += "\n\nÖNCEKİ AJANLARIN SONUÇLARI:\n";

      results.forEach(function(item) {
        taskInput += "\n--- " + item.agent + " ---\n";
        taskInput += item.result + "\n";
      });
    }

    var created = alvesAgentCreateTaskV1(
      stage.id,
      stage.title,
      taskInput
    );

    var executed = alvesAgentRunTaskV1(created.taskId);

    if (!executed || executed.status !== "TAMAMLANDI") {
      pipeline.status = "BEKLIYOR";
      pipeline.currentStep = stage.id;
      pipeline.lastTaskId = created.taskId;
      pipeline.results = results;

      props.setProperty(
        "ALVES_PIPELINE_DATA",
        JSON.stringify(pipeline)
      );
      props.setProperty("ALVES_PIPELINE_STATUS", "BEKLIYOR");

      return {
        ok: false,
        message: "Ajan görevi tamamlanamadı. Pipeline beklemeye alındı.",
        pipelineId: pipeline.id,
        failedAgent: stage.id,
        taskId: created.taskId,
        result: executed
      };
    }

    results.push({
      agent: stage.id,
      taskId: created.taskId,
      result: String(executed.result || "")
    });

    pipeline.currentStep = stages[i + 1]
      ? stages[i + 1].id
      : "TAMAMLANDI";

    pipeline.results = results;

    props.setProperty(
      "ALVES_PIPELINE_DATA",
      JSON.stringify(pipeline)
    );
  }

  pipeline.status = "TAMAMLANDI";
  pipeline.currentStep = "TAMAMLANDI";
  pipeline.completedAt = new Date().toISOString();

  props.setProperty(
    "ALVES_PIPELINE_DATA",
    JSON.stringify(pipeline)
  );

  props.setProperty("ALVES_PIPELINE_STATUS", "TAMAMLANDI");

  console.log(JSON.stringify({
    ok: true,
    pipelineId: pipeline.id,
    status: pipeline.status,
    results: results
  }, null, 2));

  return {
    ok: true,
    message: "Dört ajanlı iş akışı tamamlandı.",
    pipelineId: pipeline.id,
    status: pipeline.status,
    results: results
  };
}
function alvesAgentPipelineInspectV1() {
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty("ALVES_PIPELINE_DATA");

  if (!raw) {
    console.log("Pipeline verisi bulunamadı.");
    return null;
  }

  var pipeline = JSON.parse(raw);

  var result = {
    pipelineId: pipeline.id,
    status: pipeline.status,
    currentStep: pipeline.currentStep,
    completedAgents: (pipeline.results || []).map(function(item) {
      return {
        agent: item.agent,
        taskId: item.taskId,
        resultLength: String(item.result || "").length
      };
    }),
    lastTaskId: pipeline.lastTaskId || null
  };

  console.log(JSON.stringify(result, null, 2));
  return result;
}
function alvesAgentPipelineTaskCheckV1() {
  var taskId = "AG-FBBF8A75";

  var sh = alvesAgentCoreSheetV1_(
    ALVES_AGENT_CORE_V1.TASK_SHEET
  );

  var data = sh.getDataRange().getValues();

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === taskId) {
      var result = {
        taskId: taskId,
        agent: data[i][3],
        title: data[i][4],
        status: data[i][6],
        output: String(data[i][7] || "").substring(0, 1500),
        error: data[i][8]
      };

      console.log(JSON.stringify(result, null, 2));
      return result;
    }
  }

  throw new Error("Görev bulunamadı: " + taskId);
}

function alvesRepairResearchTaskV1() {
  var workflowId = PropertiesService.getScriptProperties()
    .getProperty("ALVES_ACTIVE_PRODUCT_WORKFLOW_V1");

  if (workflowId !== "WF-7DC096B2") {
    throw new Error("Aktif iş akışı beklenen iş akışı değil. İşlem durduruldu.");
  }

  var result = alvesAgentCreateTaskV1(
    "research",
    "ALVES_PIPELINE|" + workflowId + "|RESEARCH",
    "Türkiye ve global pazarda düşük başlangıç sermayesiyle test edilebilecek 5 fiziksel ürün fırsatı araştır. Hedef müşteri, talep, rekabet, tahmini maliyet, satış fiyatı ve riskleri değerlendir. En iyi 2 ürünü seç. Türkiye ve global pazarları karşılaştır. Canlı veri erişimin yoksa bunu açıkça belirt. Tahminleri doğrulanmış bilgi gibi sunma. Her ürün için ayrıntılı, uygulanabilir ve kapsamlı bir rapor hazırla."
  );

  console.log(JSON.stringify(result, null, 2));
  return result;
}
function alvesRunNewResearchV1() {
  return alvesAgentRunTaskV1("AG-7E6A0859");
}

function alvesCheckResearchLengthV1() {
  var tasks = alvesAgentCoreTasksV1(100).items || [];

  var task = tasks.find(function(t) {
    return t.id === "AG-7E6A0859";
  });

  if (!task) throw new Error("Araştırma görevi bulunamadı.");

  var result = String(task.result || "");

  var check = {
    taskId: task.id,
    status: task.status,
    characterCount: result.length,
    beginning: result.substring(0, 300),
    ending: result.substring(Math.max(0, result.length - 800))
  };

  Logger.log(JSON.stringify(check, null, 2));
  return check;
}


function alvesRepairSourcingTaskV1() {
  var workflowId = PropertiesService.getScriptProperties()
    .getProperty("ALVES_ACTIVE_PRODUCT_WORKFLOW_V1");

  if (workflowId !== "WF-7DC096B2") {
    throw new Error("Beklenen iş akışı aktif değil.");
  }

  // Mevcut görev tablosuna ALVES'in kendi bağlantısıyla eriş.
  var sheet = alvesAgentCoreSheetV1_(
    ALVES_AGENT_CORE_V1.TASK_SHEET
  );

  var values = sheet.getDataRange().getValues();

  var sourcingId = "AG-B0C2FA77";
  var oldFinanceId = "AG-8CDEBBCB";

  var sourcingRow = -1;
  var financeRow = -1;

  for (var i = 1; i < values.length; i++) {
    var id = String(values[i][0]);

    if (id === sourcingId) {
      sourcingRow = i + 1;
    }

    if (id === oldFinanceId) {
      financeRow = i + 1;
    }
  }

  if (sourcingRow === -1) {
    throw new Error("Yeni tedarik görevi bulunamadı.");
  }

  var sourcingStatus = String(
    sheet.getRange(sourcingRow, 7).getValue()
  );

  if (sourcingStatus !== "BEKLIYOR") {
    throw new Error(
      "Tedarik görevi beklenen durumda değil: " + sourcingStatus
    );
  }

  if (financeRow !== -1) {
    var financeTitle = String(
      sheet.getRange(financeRow, 5).getValue()
    );

    if (financeTitle.indexOf(
      "ALVES_PIPELINE|" + workflowId + "|FINANCE"
    ) === -1) {
      throw new Error("Eski finans görevi doğrulanamadı.");
    }

    sheet.getRange(financeRow, 7).setValue("IPTAL");
  }

  var result = {
    ok: true,
    workflowId: workflowId,
    sourcingTask: sourcingId,
    sourcingStatus: sourcingStatus,
    oldFinanceTask: oldFinanceId,
    oldFinanceCancelled: financeRow !== -1
  };

  Logger.log(JSON.stringify(result, null, 2));
  return result;
}


function alvesCheckSourcingTasksV1() {
  var tasks = alvesAgentCoreTasksV1(100).items || [];

  var result = tasks
    .filter(function(t) {
      return String(t.title || "").indexOf(
        "ALVES_PIPELINE|WF-7DC096B2|SOURCING"
      ) !== -1;
    })
    .map(function(t) {
      return {
        id: t.id,
        status: t.status,
        title: t.title
      };
    });

  Logger.log(JSON.stringify(result, null, 2));
  return result;
}
function alvesCheckFinanceTaskV1() {
  var tasks = alvesAgentCoreTasksV1(100).items || [];

  var task = tasks.find(function(t) {
    return t.id === "AG-A49B1930";
  });

  if (!task) throw new Error("Finans görevi bulunamadı.");

  var result = {
    id: task.id,
    status: task.status,
    resultLength: task.result.length,
    resultBeginning: task.result.substring(0, 500),
    error: task.error,
    completedAt: task.completedAt
  };

  Logger.log(JSON.stringify(result, null, 2));
  return result;
}
function alvesRepairStuckFinanceTaskV1() {
  var taskId = "AG-A49B1930";
  var lock = LockService.getScriptLock();

  lock.waitLock(20000);

  try {
    var sh = alvesAgentCoreSheetV1_(
      ALVES_AGENT_CORE_V1.TASK_SHEET
    );

    var data = sh.getDataRange().getValues();
    var row = -1;

    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === taskId) {
        row = i + 1;
        break;
      }
    }

    if (row === -1) {
      throw new Error("Finans görevi bulunamadı.");
    }

    var status = String(sh.getRange(row, 7).getValue());
    var result = String(sh.getRange(row, 8).getValue() || "");
    var error = String(sh.getRange(row, 9).getValue() || "");

    if (status !== "CALISIYOR" || result || error) {
      throw new Error(
        "Görev beklenen durumda değil. Hiçbir değişiklik yapılmadı."
      );
    }

    sh.getRange(row, 7).setValue("BEKLIYOR");

    var response = {
      ok: true,
      taskId: taskId,
      oldStatus: status,
      newStatus: "BEKLIYOR",
      message: "Mevcut finans görevi korundu ve yeniden çalıştırılabilir."
    };

    Logger.log(JSON.stringify(response, null, 2));
    return response;

  } finally {
    lock.releaseLock();
  }
}
function alvesRepairReportTaskV1() {
  var taskId = "AG-50941AAC";
  var lock = LockService.getScriptLock();

  lock.waitLock(20000);

  try {
    var sh = alvesAgentCoreSheetV1_(
      ALVES_AGENT_CORE_V1.TASK_SHEET
    );

    var data = sh.getDataRange().getValues();
    var row = -1;

    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === taskId) {
        row = i + 1;
        break;
      }
    }

    if (row === -1) {
      throw new Error("Raporlama görevi bulunamadı.");
    }

    var status = String(sh.getRange(row, 7).getValue());
    var result = String(sh.getRange(row, 8).getValue() || "");

    if (status !== "CALISIYOR" || result) {
      throw new Error(
        "Görev beklenen durumda değil. Değişiklik yapılmadı."
      );
    }

    var shortInput =
      "ALVES AI YÖNETİCİ RAPORU HAZIRLA.\n\n" +
      "İki ürünün finansal simülasyonunu karşılaştır:\n\n" +
      "1) KİŞİSELLEŞTİRİLMİŞ EVCİL HAYVAN AKSESUARI:\n" +
      "Ürün+ambalaj: 108 TL. Kargo: 70 TL. " +
      "Komisyon: 81 TL. Ödeme: 13,50 TL. " +
      "Reklam: 90 TL. İade/fire: 22,50 TL. " +
      "Satış: 450 TL. Tahmini toplam gider: 385 TL. " +
      "Tahmini net kâr: 65 TL. Marj: %14,4. " +
      "30 adet test için tahmini sermaye: 10.000-15.000 TL.\n\n" +
      "2) KEÇE/SENTETİK DERİ MASA MATI:\n" +
      "Ürün+ambalaj: 187,50 TL. Kargo: 105 TL. " +
      "Komisyon: 99 TL. Ödeme: 16,50 TL. " +
      "Reklam: 110 TL. İade/fire: 27,50 TL. " +
      "Satış: 550 TL. Tahmini toplam gider: 545,50 TL. " +
      "Tahmini net kâr: 4,50 TL. Marj: %0,8. " +
      "30 adet test için tahmini sermaye: 14.000-18.000 TL.\n\n" +
      "ÖNEMLİ: Bunlar canlı teklifler değildir. " +
      "Hesaplarda 1 USD yaklaşık 36 TL varsayımı kullanılmıştır; " +
      "bu kur güncel kabul edilmemelidir. Vergiler, gerçek " +
      "komisyonlar, iade ve diğer işletme giderleri doğrulanmalıdır.\n\n" +
      "Görev: Ürünleri mantıklılık sırasına koy. Maliyetleri, " +
      "tahmini net kârları, riskleri ve veri güvenilirliğini açıkla. " +
      "Doğrulanması gereken bilgileri listele. Kullanıcıya " +
      "satın alma yapmadan uygulanabilir bir sonraki adım öner. " +
      "Kısa, anlaşılır ve karar odaklı rapor yaz. " +
      "Para transferi, satın alma veya ödeme gerçekleştirme.";

    sh.getRange(row, 6).setValue(shortInput);
    sh.getRange(row, 7).setValue("BEKLIYOR");
    sh.getRange(row, 9).setValue("");
    sh.getRange(row, 10).setValue("");

    var response = {
      ok: true,
      taskId: taskId,
      status: "BEKLIYOR",
      message: "Rapor girdisi kısaltıldı. Mevcut görev korundu."
    };

    Logger.log(JSON.stringify(response, null, 2));
    return response;

  } finally {
    lock.releaseLock();
  }
}
function alvesCheckReportTaskV1() {
  var task = (alvesAgentCoreTasksV1(100).items || [])
    .find(function(t) {
      return t.id === "AG-50941AAC";
    });

  if (!task) throw new Error("Rapor görevi bulunamadı.");

  var result = {
    id: task.id,
    status: task.status,
    resultLength: task.result.length,
    error: task.error,
    completedAt: task.completedAt
  };

  Logger.log(JSON.stringify(result, null, 2));
  return result;
}

function alvesRunReportTaskDirectV1() {
  var taskId = "AG-50941AAC";
  var lock = LockService.getScriptLock();

  var taskInput = "";
  var row = -1;

  // Görevi bul ve güvenli şekilde sahiplen.
  lock.waitLock(20000);

  try {
    var sh = alvesAgentCoreSheetV1_(
      ALVES_AGENT_CORE_V1.TASK_SHEET
    );

    var data = sh.getDataRange().getValues();

    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === taskId) {
        row = i + 1;
        taskInput = String(data[i][5] || "");
        break;
      }
    }

    if (row === -1) {
      throw new Error("Raporlama görevi bulunamadı.");
    }

    var currentStatus = String(sh.getRange(row, 7).getValue());
    var existingResult = String(sh.getRange(row, 8).getValue() || "");

    if (existingResult) {
      throw new Error("Görevde zaten kayıtlı sonuç var. Koruma nedeniyle durduruldu.");
    }

    if (
      currentStatus !== "BEKLIYOR" &&
      currentStatus !== "CALISIYOR"
    ) {
      throw new Error("Beklenmeyen görev durumu: " + currentStatus);
    }

    sh.getRange(row, 7).setValue("CALISIYOR");
    sh.getRange(row, 9).setValue("");
    
  } finally {
    lock.releaseLock();
  }

  // Yalnızca raporlama için tek Gemini isteği.
  try {
    var apiKey = PropertiesService.getScriptProperties()
      .getProperty("GEMINI_API_KEY");

    if (!apiKey) {
      throw new Error("GEMINI_API_KEY bulunamadı.");
    }

    var model = "gemini-3.5-flash";

    var url =
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      model +
      ":generateContent?key=" +
      encodeURIComponent(apiKey);

    var payload = {
      contents: [{
        role: "user",
        parts: [{
          text:
            "Sen ALVES AI yönetici raporlama ajanısın. " +
            "Aşağıdaki verilerden kısa, anlaşılır ve profesyonel " +
            "bir yönetici raporu hazırla. Ürünleri mantıklılık " +
            "sırasına koy. Maliyetleri, tahmini net kârları, " +
            "riskleri ve doğrulanması gereken bilgileri belirt. " +
            "Sonunda uygulanabilir bir sonraki adım öner. " +
            "Canlı veri olmayan rakamları kesinmiş gibi sunma. " +
            "Satın alma veya ödeme gerçekleştirme.\n\n" +
            taskInput
        }]
      }],
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 3000
      }
    };

    Logger.log("ALVES özel raporlama isteği başlatıldı.");

    var response = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });

    var httpStatus = response.getResponseCode();
    var raw = response.getContentText();

    if (httpStatus < 200 || httpStatus >= 300) {
      throw new Error(
        "Gemini HTTP " + httpStatus + ": " + raw.substring(0, 700)
      );
    }

    var json = JSON.parse(raw);
    var parts =
      json.candidates &&
      json.candidates[0] &&
      json.candidates[0].content &&
      json.candidates[0].content.parts;

    var answer = parts
      ? parts.map(function(p) {
          return p.text || "";
        }).join("\n").trim()
      : "";

    if (!answer) {
      throw new Error("Gemini boş rapor döndürdü.");
    }

    // Sonucu mevcut göreve kaydet.
    lock.waitLock(20000);

    try {
      var saveSh = alvesAgentCoreSheetV1_(
        ALVES_AGENT_CORE_V1.TASK_SHEET
      );

      var saveData = saveSh.getDataRange().getValues();
      var saveRow = -1;

      for (var j = 1; j < saveData.length; j++) {
        if (String(saveData[j][0]).trim() === taskId) {
          saveRow = j + 1;
          break;
        }
      }

      if (saveRow === -1) {
        throw new Error("Sonuç kaydedilecek görev bulunamadı.");
      }

      saveSh.getRange(saveRow, 8).setValue(answer);
      saveSh.getRange(saveRow, 7).setValue("TAMAMLANDI");
      saveSh.getRange(saveRow, 9).setValue("");
      saveSh.getRange(saveRow, 10).setValue(
        new Date().toISOString()
      );

    } finally {
      lock.releaseLock();
    }

    Logger.log(JSON.stringify({
      ok: true,
      taskId: taskId,
      status: "TAMAMLANDI",
      resultLength: answer.length
    }));

    return {
      ok: true,
      taskId: taskId,
      status: "TAMAMLANDI",
      resultLength: answer.length
    };

  } catch (error) {
    var errorText = String(error.message || error);

    var retryable =
      /429|500|502|503|504|UNAVAILABLE|RESOURCE_EXHAUSTED|timeout|network/i
      .test(errorText);

    lock.waitLock(20000);

    try {
      var errorSh = alvesAgentCoreSheetV1_(
        ALVES_AGENT_CORE_V1.TASK_SHEET
      );

      var errorData = errorSh.getDataRange().getValues();

      for (var k = 1; k < errorData.length; k++) {
        if (String(errorData[k][0]).trim() === taskId) {
          errorSh.getRange(k + 1, 7).setValue(
            retryable ? "BEKLIYOR" : "HATA"
          );

          errorSh.getRange(k + 1, 9).setValue(errorText);
          errorSh.getRange(k + 1, 10).setValue(
            new Date().toISOString()
          );
          break;
        }
      }

    } finally {
      lock.releaseLock();
    }

    Logger.log("ALVES raporlama hatası: " + errorText);

    return {
      ok: false,
      taskId: taskId,
      status: retryable ? "BEKLIYOR" : "HATA",
      error: errorText
    };
  }
}
function alvesGetFinalReportV1() {
  var taskId = "AG-50941AAC";
  var ss = alvesHubGetSpreadsheetV2_();
  var sheet = ss.getSheetByName(ALVES_AGENT_CORE_V1.TASK_SHEET);

  if (!sheet) {
    throw new Error("Görev tablosu bulunamadı: " + ALVES_AGENT_CORE_V1.TASK_SHEET);
  }

  var data = sheet.getDataRange().getValues();

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === taskId) {
      var result = String(data[i][7] || "");

      Logger.log("RAPOR DURUMU: " + data[i][6]);
      Logger.log("RAPOR UZUNLUĞU: " + result.length);
      Logger.log("TAM RAPOR:\n" + result);

      return;
    }
  }

  Logger.log("Rapor görevi bulunamadı: " + taskId);
}

/* =====================================================
   ALVES LIVE SOURCING ENGINE V1
   Tedarikçi arama, teklif kaydı ve aday yönetimi
   Mevcut modüllere dokunmaz.
===================================================== */

function alvesLiveSourcingEngineV1(action, payload) {
  try {
    payload = payload || {};

    var sheet = alvesLiveSourcingSheetV1_();

    if (action === "status") {
      return {
        ok: true,
        module: "ALVES LIVE SOURCING ENGINE V1",
        status: "ACTIVE",
        storage: "READY",
        automaticSupplierAPIs: "NOT_CONNECTED",
        message: "Tedarik modülü hazır. Otomatik veri bağlantıları ayrıca kurulacak."
      };
    }

    if (action === "search") {
      var query = String(payload.query || "").trim();

      if (!query) {
        throw new Error("Aranacak ürün adını yaz.");
      }

      var q = encodeURIComponent(query);

      return {
        ok: true,
        query: query,
        sources: [
          {
            name: "Alibaba",
            url: "https://www.alibaba.com/trade/search?SearchText=" + q
          },
          {
            name: "AliExpress",
            url: "https://www.aliexpress.com/w/wholesale-" + q + ".html"
          },
          {
            name: "1688",
            url: "https://s.1688.com/selloffer/offer_search.htm?keywords=" + q
          },
          {
            name: "Google",
            url: "https://www.google.com/search?q=" + q
          },
          {
            name: "Türkiye Toptancıları",
            url: "https://www.google.com/search?q=" +
              encodeURIComponent(query + " Türkiye toptan fiyat")
          }
        ],
        message: "Tedarikçi arama bağlantıları oluşturuldu."
      };
    }

    if (action === "saveCandidate") {
      var item = {
        id: "ALS-" + Utilities.getUuid().substring(0, 8).toUpperCase(),
        productName: String(payload.productName || "").trim(),
        supplierName: String(payload.supplierName || "").trim(),
        source: String(payload.source || "").trim(),
        productUrl: String(payload.productUrl || "").trim(),
        currency: String(payload.currency || "USD").toUpperCase(),
        unitPrice: Number(payload.unitPrice || 0),
        moq: Number(payload.moq || 1),
        stock: String(payload.stock || "BELİRTİLMEDİ"),
        deliveryDays: Number(payload.deliveryDays || 0),
        verification: "MANUEL_KONTROL_BEKLİYOR",
        savedAt: new Date().toISOString()
      };

      if (
        !item.productName ||
        !item.supplierName ||
        !item.productUrl ||
        item.unitPrice <= 0
      ) {
        throw new Error("Ürün, tedarikçi, bağlantı ve fiyat zorunludur.");
      }

      sheet.appendRow([
        item.id,
        item.savedAt,
        item.productName,
        item.supplierName,
        item.source,
        item.productUrl,
        item.currency,
        item.unitPrice,
        item.moq,
        item.stock,
        item.deliveryDays,
        item.verification,
        JSON.stringify(item)
      ]);

      return {
        ok: true,
        data: item,
        message: "Tedarikçi adayı kaydedildi."
      };
    }

    if (action === "listCandidates") {
      var lastRow = sheet.getLastRow();
      var items = [];

      if (lastRow > 1) {
        var rows = sheet.getRange(2, 1, lastRow - 1, 13).getValues();

        rows.forEach(function(row) {
          try {
            items.push(JSON.parse(String(row[12])));
          } catch (e) {}
        });
      }

      return {
        ok: true,
        data: {
          count: items.length,
          items: items
        }
      };
    }

    throw new Error("Geçersiz işlem: " + action);

  } catch (error) {
    return {
      ok: false,
      error: error.message
    };
  }
}

function alvesLiveSourcingSheetV1_() {
  var ss = alvesHubGetSpreadsheetV2_();
  var name = "ALVES_Live_Sourcing_V1";
  var sheet = ss.getSheetByName(name);

  if (!sheet) {
    sheet = ss.insertSheet(name);

    sheet.appendRow([
      "ID",
      "Kayıt Tarihi",
      "Ürün",
      "Tedarikçi",
      "Kaynak",
      "Ürün Bağlantısı",
      "Para Birimi",
      "Birim Fiyat",
      "MOQ",
      "Stok",
      "Teslimat Günü",
      "Doğrulama Durumu",
      "JSON Veri"
    ]);
  }

  return sheet;
}
function testAlvesLiveSourcingV1() {
  var result = alvesLiveSourcingEngineV1("status", {});
  Logger.log(JSON.stringify(result, null, 2));
}
function testAlvesLiveSourcingSearchV1() {
  var result = alvesLiveSourcingEngineV1("search", {
    query: "kişiye özel evcil hayvan tasması"
  });

  Logger.log(JSON.stringify(result, null, 2));
}

/* =====================================================
   ALVES SUPPLIER INTELLIGENCE V1
   Ayrı karşılaştırma modülü
===================================================== */

function alvesSupplierIntelligenceV1(action, payload) {
  try {
    payload = payload || {};

    if (action === "status") {
      return {
        ok: true,
        module: "ALVES SUPPLIER INTELLIGENCE V1",
        status: "ACTIVE"
      };
    }

    if (action === "compare") {
      var productName = String(payload.productName || "").trim();

      if (!productName) {
        throw new Error("Ürün adını gir.");
      }

      var sheet = alvesLiveSourcingSheetV1_();
      var lastRow = sheet.getLastRow();
      var candidates = [];

      if (lastRow > 1) {
        var rows = sheet.getRange(2, 1, lastRow - 1, 13).getValues();
        var target = alvesSI_NormalizeV1_(productName);

        rows.forEach(function(row) {
          try {
            var item = JSON.parse(String(row[12] || "{}"));

            if (alvesSI_NormalizeV1_(item.productName) === target) {
              candidates.push(item);
            }
          } catch (e) {}
        });
      }

      if (!candidates.length) {
        throw new Error("Bu ürün için kayıtlı tedarikçi bulunamadı.");
      }

      var rates = alvesSI_GetRatesV1_();

      var comparisons = candidates.map(function(item) {
        var currency = String(item.currency || "USD").toUpperCase();
        var rate = rates[currency];

        if (!rate || !isFinite(rate)) {
          throw new Error("Kur bulunamadı: " + currency);
        }

        var unitPrice = Number(item.unitPrice || 0);
        var moq = Math.max(1, Number(item.moq || 1));
        var days = Number(item.deliveryDays || 0);
        var unitTL = unitPrice * rates.TRY / rate;
        var risks = [];

        if (item.verification !== "DOĞRULANDI") {
          risks.push("Tedarikçi doğrulanmadı");
        }

        if (!item.stock || item.stock === "BELİRTİLMEDİ") {
          risks.push("Stok bilgisi eksik");
        }

        if (days <= 0) {
          risks.push("Teslimat süresi eksik");
        }

        return {
          id: item.id,
          productName: item.productName,
          supplierName: item.supplierName,
          source: item.source,
          productUrl: item.productUrl,
          currency: currency,
          originalUnitPrice: unitPrice,
          unitPriceTL: Math.round(unitTL * 100) / 100,
          moq: moq,
          minimumOrderTL: Math.round(unitTL * moq * 100) / 100,
          deliveryDays: days,
          stock: item.stock,
          verification: item.verification,
          risks: risks,
          riskLevel: risks.length >= 3 ? "YÜKSEK" :
                     risks.length >= 1 ? "ORTA" : "DÜŞÜK"
        };
      });

      comparisons.sort(function(a, b) {
        return a.unitPriceTL - b.unitPriceTL;
      });

      comparisons.forEach(function(item, index) {
        item.rank = index + 1;
      });

      return {
        ok: true,
        productName: productName,
        candidateCount: comparisons.length,
        exchangeRateDate: rates.date,
        comparisons: comparisons,
        bestCandidate: comparisons[0],
        warning: "Kargo, gümrük, vergi ve diğer masraflar dahil değildir."
      };
    }

    throw new Error("Geçersiz işlem: " + action);

  } catch (error) {
    return {
      ok: false,
      error: error.message
    };
  }
}


/* Döviz kurları */

function alvesSI_GetRatesV1_() {
  var response = UrlFetchApp.fetch(
    "https://open.er-api.com/v6/latest/USD",
    { muteHttpExceptions: true }
  );

  if (response.getResponseCode() !== 200) {
    throw new Error("Döviz kuru servisine ulaşılamadı.");
  }

  var data = JSON.parse(response.getContentText());

  if (data.result !== "success" || !data.rates) {
    throw new Error("Döviz kuru verisi geçersiz.");
  }

  return {
    USD: 1,
    TRY: Number(data.rates.TRY),
    EUR: Number(data.rates.EUR),
    CNY: Number(data.rates.CNY),
    date: data.time_last_update_utc
  };
}


/* Ürün adını standartlaştırma */

function alvesSI_NormalizeV1_(value) {
  return String(value || "")
    .toLocaleLowerCase("tr-TR")
    .trim()
    .replace(/\s+/g, " ");
}


/* TEST FONKSİYONLARI */

function testAlvesSupplierIntelligenceStatusV1() {
  var result = alvesSupplierIntelligenceV1("status", {});
  Logger.log(JSON.stringify(result, null, 2));
}

function testAlvesSupplierIntelligenceCompareV1() {
  var result = alvesSupplierIntelligenceV1("compare", {
    productName: "kişiye özel evcil hayvan tasması"
  });
  Logger.log(JSON.stringify(result, null, 2));
}

/* =====================================================
   ALVES PROFIT INTELLIGENCE V1
   Bağımsız kâr hesaplama motoru
===================================================== */

function alvesProfitIntelligenceV1(action, payload) {
  try {
    payload = payload || {};

    if (action === "status") {
      return {
        ok: true,
        module: "ALVES PROFIT INTELLIGENCE V1",
        status: "ACTIVE"
      };
    }

    if (action !== "calculate") {
      throw new Error("Geçersiz işlem: " + action);
    }

    var p = {
      productCost: Number(payload.productCost || 0),
      shippingCost: Number(payload.shippingCost || 0),
      customsCost: Number(payload.customsCost || 0),
      taxCost: Number(payload.taxCost || 0),
      packagingCost: Number(payload.packagingCost || 0),
      otherCost: Number(payload.otherCost || 0),
      sellingPrice: Number(payload.sellingPrice || 0),
      marketplaceRate: Number(payload.marketplaceRate || 0),
      paymentRate: Number(payload.paymentRate || 0),
      advertisingCost: Number(payload.advertisingCost || 0),
      returnReserve: Number(payload.returnReserve || 0),
      quantity: Number(payload.quantity || 1)
    };

    Object.keys(p).forEach(function(key) {
      if (!isFinite(p[key]) || p[key] < 0) {
        throw new Error("Geçersiz değer: " + key);
      }
    });

    if (p.sellingPrice <= 0) {
      throw new Error("Satış fiyatı sıfırdan büyük olmalı.");
    }

    if (p.quantity < 1 || p.quantity % 1 !== 0) {
      throw new Error("Adet en az 1 ve tam sayı olmalı.");
    }

    if (
      p.marketplaceRate > 100 ||
      p.paymentRate > 100 ||
      p.marketplaceRate + p.paymentRate >= 100
    ) {
      throw new Error("Komisyon oranları geçersiz.");
    }

    var revenue = p.sellingPrice * p.quantity;

    var productTotal = p.productCost * p.quantity;
    var packagingTotal = p.packagingCost * p.quantity;
    var advertisingTotal = p.advertisingCost * p.quantity;
    var returnTotal = p.returnReserve * p.quantity;

    var marketplaceFee =
      revenue * p.marketplaceRate / 100;

    var paymentFee =
      revenue * p.paymentRate / 100;

    var totalCost =
      productTotal +
      packagingTotal +
      p.shippingCost +
      p.customsCost +
      p.taxCost +
      p.otherCost +
      advertisingTotal +
      returnTotal +
      marketplaceFee +
      paymentFee;

    var netProfit = revenue - totalCost;

    var profitMargin =
      (netProfit / revenue) * 100;

    var fixedUnitCost =
      p.productCost +
      p.packagingCost +
      (p.shippingCost + p.customsCost +
       p.taxCost + p.otherCost) / p.quantity +
      p.advertisingCost +
      p.returnReserve;

    var feeRate =
      (p.marketplaceRate + p.paymentRate) / 100;

    var breakEvenPrice =
      fixedUnitCost / (1 - feeRate);

    return {
      ok: true,
      module: "ALVES PROFIT INTELLIGENCE V1",
      currency: "TRY",
      quantity: p.quantity,
      revenue: alvesProfitRoundV1_(revenue),
      costs: {
        product: alvesProfitRoundV1_(productTotal),
        shipping: p.shippingCost,
        customs: p.customsCost,
        tax: p.taxCost,
        packaging: alvesProfitRoundV1_(packagingTotal),
        other: p.otherCost,
        marketplaceFee: alvesProfitRoundV1_(marketplaceFee),
        paymentFee: alvesProfitRoundV1_(paymentFee),
        advertising: alvesProfitRoundV1_(advertisingTotal),
        returnReserve: alvesProfitRoundV1_(returnTotal),
        total: alvesProfitRoundV1_(totalCost)
      },
      netProfit: alvesProfitRoundV1_(netProfit),
      unitNetProfit: alvesProfitRoundV1_(netProfit / p.quantity),
      profitMargin: alvesProfitRoundV1_(profitMargin),
      breakEvenPrice: alvesProfitRoundV1_(breakEvenPrice),
      profitable: netProfit > 0,
      warning:
        "Sonuç girilen maliyet ve oranlara dayalı tahmindir. " +
        "Vergi, gümrük ve komisyon tutarlarını doğrulamadan " +
        "gerçek net kâr olarak kabul etme."
    };

  } catch (error) {
    return {
      ok: false,
      error: error.message
    };
  }
}


function alvesProfitRoundV1_(value) {
  return Math.round(value * 100) / 100;
}


/* TEST FONKSİYONLARI */

function testAlvesProfitStatusV1() {
  var result = alvesProfitIntelligenceV1("status", {});
  Logger.log(JSON.stringify(result, null, 2));
}


function testAlvesProfitCalculateV1() {
  var result = alvesProfitIntelligenceV1("calculate", {
    productCost: 126.67,
    shippingCost: 60,
    customsCost: 0,
    taxCost: 0,
    packagingCost: 18,
    otherCost: 0,
    sellingPrice: 450,
    marketplaceRate: 15,
    paymentRate: 2,
    advertisingCost: 30,
    returnReserve: 15,
    quantity: 1
  });

  Logger.log(JSON.stringify(result, null, 2));
}

/* =====================================================
   ALVES PRODUCT INTELLIGENCE V2
   Tedarikçi + maliyet + kârlılık analiz motoru
===================================================== */

function alvesProductIntelligenceV2(action, payload) {
  try {
    payload = payload || {};

    if (action === "status") {
      return {
        ok: true,
        module: "ALVES PRODUCT INTELLIGENCE V2",
        status: "ACTIVE",
        integrations: [
          "LIVE SOURCING V1",
          "SUPPLIER INTELLIGENCE V1",
          "PROFIT INTELLIGENCE V1"
        ]
      };
    }

    if (action !== "analyze") {
      throw new Error("Geçersiz işlem: " + action);
    }

    var productName = String(payload.productName || "").trim();

    if (!productName) {
      throw new Error("Ürün adını gir.");
    }

    var sellingPrice = Number(payload.sellingPrice || 0);

    if (!isFinite(sellingPrice) || sellingPrice <= 0) {
      throw new Error("Geçerli bir satış fiyatı gir.");
    }

    var sheet = alvesLiveSourcingSheetV1_();
    var lastRow = sheet.getLastRow();

    if (lastRow < 2) {
      throw new Error("Henüz kayıtlı tedarikçi adayı yok.");
    }

    var rows = sheet.getRange(2, 1, lastRow - 1, 13).getValues();
    var target = alvesSI_NormalizeV1_(productName);
    var rates = alvesSI_GetRatesV1_();
    var results = [];

    rows.forEach(function(row) {
      try {
        var item = JSON.parse(String(row[12] || "{}"));

        if (alvesSI_NormalizeV1_(item.productName) !== target) {
          return;
        }

        var currency = String(item.currency || "USD").toUpperCase();
        var rate = rates[currency];

        if (!rate || !isFinite(rate)) {
          return;
        }

        var unitPrice = Number(item.unitPrice || 0);
        var moq = Math.max(1, Math.floor(Number(item.moq || 1)));

        if (!isFinite(unitPrice) || unitPrice < 0) {
          return;
        }

        var unitCostTL = unitPrice * rates.TRY / rate;

        var profitResult = alvesProfitIntelligenceV1(
          "calculate",
          {
            productCost: unitCostTL,
            sellingPrice: sellingPrice,
            quantity: moq,

            shippingCost: Number(payload.shippingCost || 0),
            customsCost: Number(payload.customsCost || 0),
            taxCost: Number(payload.taxCost || 0),
            packagingCost: Number(payload.packagingCost || 0),
            otherCost: Number(payload.otherCost || 0),

            marketplaceRate: Number(payload.marketplaceRate || 0),
            paymentRate: Number(payload.paymentRate || 0),
            advertisingCost: Number(payload.advertisingCost || 0),
            returnReserve: Number(payload.returnReserve || 0)
          }
        );

        if (!profitResult.ok) {
          return;
        }

        var risks = [];

        if (item.verification !== "DOĞRULANDI") {
          risks.push("Tedarikçi doğrulanmadı");
        }

        if (!item.stock || item.stock === "BELİRTİLMEDİ") {
          risks.push("Stok bilgisi doğrulanmadı");
        }

        if (Number(item.deliveryDays || 0) <= 0) {
          risks.push("Teslimat süresi bilinmiyor");
        }

        if (!item.productUrl) {
          risks.push("Ürün bağlantısı eksik");
        }

        var riskPenalty = risks.length * 5;

        var score = profitResult.profitMargin - riskPenalty;

        results.push({
          productName: item.productName,
          supplierName: item.supplierName || "İsimsiz tedarikçi",
          source: item.source || "Belirtilmedi",
          productUrl: item.productUrl || "",
          currency: currency,
          originalUnitPrice: unitPrice,
          unitCostTL: alvesProfitRoundV1_(unitCostTL),
          moq: moq,
          minimumProductOrderTL:
            alvesProfitRoundV1_(unitCostTL * moq),
          deliveryDays: Number(item.deliveryDays || 0),
          verification: item.verification || "BELİRTİLMEDİ",
          riskLevel:
            risks.length >= 3 ? "YÜKSEK" :
            risks.length >= 1 ? "ORTA" : "DÜŞÜK",
          risks: risks,
          estimatedNetProfit: profitResult.netProfit,
          estimatedUnitProfit: profitResult.unitNetProfit,
          estimatedMargin: profitResult.profitMargin,
          breakEvenPrice: profitResult.breakEvenPrice,
          profitable: profitResult.profitable,
          score: alvesProfitRoundV1_(score)
        });

      } catch (candidateError) {
        // Hatalı tek bir kayıt diğer adayların analizini durdurmaz.
      }
    });

    if (!results.length) {
      throw new Error(
        "Bu ürün için analiz edilebilir kayıt bulunamadı. " +
        "Ürün adını kayıtlı adayla aynı yaz ve para birimini kontrol et."
      );
    }

    results.sort(function(a, b) {
      return b.score - a.score;
    });

    results.forEach(function(item, index) {
      item.rank = index + 1;
    });

    return {
      ok: true,
      module: "ALVES PRODUCT INTELLIGENCE V2",
      productName: productName,
      candidateCount: results.length,
      exchangeRateDate: rates.date,
      sellingPrice: sellingPrice,
      results: results,
      bestCandidate: results[0],
      warning:
        "Kârlılık tahminidir. Kargo, gümrük, vergi ve diğer giderler " +
        "yalnızca girilen tutarlar üzerinden hesaplanır. " +
        "Tedarikçi doğrulaması otomatik yapılmaz.",
      purchaseEnabled: false
    };

  } catch (error) {
    return {
      ok: false,
      error: error.message
    };
  }
}


/* TEST FONKSİYONLARI */

function testAlvesProductIntelligenceStatusV2() {
  var result = alvesProductIntelligenceV2("status", {});
  Logger.log(JSON.stringify(result, null, 2));
}


function testAlvesProductIntelligenceAnalyzeV2() {
  var result = alvesProductIntelligenceV2(
    "analyze",
    {
      productName: "kişiye özel evcil hayvan tasması",
      sellingPrice: 450,
      shippingCost: 60,
      customsCost: 0,
      taxCost: 0,
      packagingCost: 18,
      otherCost: 0,
      marketplaceRate: 15,
      paymentRate: 2,
      advertisingCost: 30,
      returnReserve: 15
    }
  );

  Logger.log(JSON.stringify(result, null, 2));
}

/* =====================================================
   ALVES AI PRODUCT DISCOVERY V1
   Ürün keşfi ve araştırma koordinasyon motoru
===================================================== */

function alvesProductDiscoveryV1(action, payload) {
  try {
    payload = payload || {};

    if (action === "status") {
      return {
        ok: true,
        module: "ALVES AI PRODUCT DISCOVERY V1",
        status: "ACTIVE",
        connectedModules: [
          "LIVE SOURCING V1",
          "SUPPLIER INTELLIGENCE V1",
          "PROFIT INTELLIGENCE V1",
          "PRODUCT INTELLIGENCE V2"
        ]
      };
    }

    if (action !== "discover") {
      throw new Error("Geçersiz işlem: " + action);
    }

    var ideas = [];

    if (Array.isArray(payload.ideas)) {
      ideas = payload.ideas;
    } else if (payload.productName) {
      ideas = [payload.productName];
    }

    ideas = ideas
      .map(function(value) {
        return String(value || "").trim();
      })
      .filter(function(value, index, array) {
        return value && array.indexOf(value) === index;
      })
      .slice(0, 10);

    if (!ideas.length) {
      throw new Error("En az bir ürün fikri gir.");
    }

    var results = [];

    ideas.forEach(function(productName) {
      var encoded = encodeURIComponent(productName);

      var sources = [
        {
          name: "Alibaba",
          market: "GLOBAL",
          url: "https://www.alibaba.com/trade/search?SearchText=" + encoded
        },
        {
          name: "AliExpress",
          market: "GLOBAL",
          url: "https://www.aliexpress.com/w/wholesale-" + encoded.replace(/%20/g, "-") + ".html"
        },
        {
          name: "1688",
          market: "GLOBAL",
          url: "https://s.1688.com/selloffer/offer_search.htm?keywords=" + encoded
        },
        {
          name: "Amazon Türkiye",
          market: "TURKEY",
          url: "https://www.amazon.com.tr/s?k=" + encoded
        },
        {
          name: "Trendyol",
          market: "TURKEY",
          url: "https://www.trendyol.com/sr?q=" + encoded
        },
        {
          name: "Hepsiburada",
          market: "TURKEY",
          url: "https://www.hepsiburada.com/ara?q=" + encoded
        },
        {
          name: "Google Trends",
          market: "TREND",
          url: "https://trends.google.com/trends/explore?geo=TR&q=" + encoded
        },
        {
          name: "Google",
          market: "RESEARCH",
          url: "https://www.google.com/search?q=" + encoded
        }
      ];

      var analysis = null;
      var sellingPrice = Number(payload.sellingPrice || 0);

      if (sellingPrice > 0) {
        analysis = alvesProductIntelligenceV2(
          "analyze",
          {
            productName: productName,
            sellingPrice: sellingPrice,
            shippingCost: Number(payload.shippingCost || 0),
            customsCost: Number(payload.customsCost || 0),
            taxCost: Number(payload.taxCost || 0),
            packagingCost: Number(payload.packagingCost || 0),
            otherCost: Number(payload.otherCost || 0),
            marketplaceRate: Number(payload.marketplaceRate || 0),
            paymentRate: Number(payload.paymentRate || 0),
            advertisingCost: Number(payload.advertisingCost || 0),
            returnReserve: Number(payload.returnReserve || 0)
          }
        );
      }

      results.push({
        productName: productName,
        researchStatus: "RESEARCH_LINKS_READY",
        sources: sources,
        supplierAnalysis: analysis,
        supplierAnalysisStatus: analysis
          ? (analysis.ok ? "ANALYZED" : "NO_SAVED_SUPPLIER_OFFERS")
          : "WAITING_FOR_SELLING_PRICE",
        liveMarketDataConnected: false,
        automaticPurchaseEnabled: false
      });
    });

    return {
      ok: true,
      module: "ALVES AI PRODUCT DISCOVERY V1",
      ideaCount: results.length,
      results: results,
      message:
        "Ürün araştırma kaynakları hazırlandı. " +
        "Tedarikçi ve kârlılık analizi için kayıtlı teklifler kullanılabilir.",
      warning:
        "Bağlantılar araştırma sayfalarını açar; canlı fiyat, satış hacmi, " +
        "stok veya talep verisi otomatik olarak çekilmemektedir.",
      purchaseEnabled: false
    };

  } catch (error) {
    return {
      ok: false,
      error: error.message
    };
  }
}


/* TEST FONKSİYONLARI */

function testAlvesProductDiscoveryStatusV1() {
  var result = alvesProductDiscoveryV1("status", {});
  Logger.log(JSON.stringify(result, null, 2));
}


function testAlvesProductDiscoveryV1() {
  var result = alvesProductDiscoveryV1(
    "discover",
    {
      ideas: [
        "kişiye özel evcil hayvan tasması",
        "minimalist masa düzenleyici",
        "araç içi telefon tutucu"
      ]
    }
  );

  Logger.log(JSON.stringify(result, null, 2));
}
