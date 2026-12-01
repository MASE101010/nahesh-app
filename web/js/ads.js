/*
 * שכבת גשר אחידה בין המשחק לבין הפלטפורמה.
 * המשחק קורא רק לפונקציות כאן, וכל פלטפורמה מממשת אותן:
 *   אנדרואיד: window.AndroidBridge   (Kotlin, AdMob)
 *   iOS:      window.webkit.messageHandlers.nahesh   (Swift, AdMob)
 *   דפדפן:    חלון "פרסומת לדוגמה" לבדיקות, או כלום
 *
 * הצד הנייטיבי מדווח חזרה דרך:
 *   window.NaheshAds._resolve(requestId, success)   סיום פרסומת מתגמלת
 *   window.NaheshAds._setState({ rewardedReady, privacyOptions })
 */
(function () {
  "use strict";

  const cfg = window.NAHESH_CONFIG;
  const android = window.AndroidBridge || null;
  const ios = (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.nahesh) || null;
  const platform = android ? "android" : ios ? "ios" : "web";

  const pending = new Map();
  let seq = 0;
  let lastInterstitial = 0;

  // מצב שהצד הנייטיבי מעדכן. ב-iOS אין קריאה סינכרונית, ולכן מחזיקים עותק כאן.
  const nativeState = {
    rewardedReady: false,
    privacyOptions: false
  };

  function callNative(method, payload) {
    try {
      if (android && typeof android[method] === "function") {
        return payload === undefined ? android[method]() : android[method](payload);
      }
      if (ios) {
        ios.postMessage({ method: method, payload: payload === undefined ? "" : String(payload) });
        return true;
      }
    } catch (e) {
      console.warn("native call failed", method, e);
    }
    return null;
  }

  function webMockRewarded() {
    return new Promise((resolve) => {
      if (cfg.webAds === "free") return resolve(true);
      if (cfg.webAds !== "mock") return resolve(false);
      const root = document.getElementById("modal-root");
      const overlay = document.createElement("div");
      overlay.className = "overlay";
      overlay.style.zIndex = 80;
      overlay.innerHTML =
        '<div class="modal ad-mock" role="dialog" aria-label="פרסומת">' +
        "<h2>פרסומת</h2>" +
        '<div class="ad-box">כאן תוצג פרסומת וידאו</div>' +
        '<div class="ad-count" id="ad-count">3</div>' +
        '<div class="modal-buttons"><button class="btn btn-quiet" id="ad-skip">סגירה בלי פרס</button></div>' +
        "</div>";
      root.appendChild(overlay);
      let n = 3;
      const timer = setInterval(() => {
        n -= 1;
        const el = overlay.querySelector("#ad-count");
        if (n > 0) { el.textContent = n; return; }
        clearInterval(timer);
        overlay.remove();
        resolve(true);
      }, 1000);
      overlay.querySelector("#ad-skip").onclick = () => {
        clearInterval(timer);
        overlay.remove();
        resolve(false);
      };
    });
  }

  const Ads = {
    platform: platform,
    isNative: platform !== "web",
    busy: false,

    /** פרסומת מתגמלת. מחזירה Promise<boolean>: האם השחקן זכאי לפרס */
    showRewarded: function (placement) {
      if (this.busy) return Promise.resolve(false);
      this.busy = true;
      const self = this;
      const done = function (ok) { self.busy = false; return ok; };
      if (platform === "web") return webMockRewarded().then(done);
      const id = "r" + (++seq);
      return new Promise(function (resolve) {
        pending.set(id, resolve);
        callNative("showRewarded", JSON.stringify({ id: id, placement: placement }));
        // רשת ביטחון: אם הצד הנייטיבי לא ענה בכלל
        setTimeout(function () {
          if (pending.has(id)) { pending.delete(id); resolve(false); }
        }, 120000);
      }).then(done);
    },

    /** האם פרסומת מתגמלת טעונה ומוכנה */
    isRewardedReady: function () {
      if (platform === "web") return cfg.webAds === "mock" || cfg.webAds === "free";
      if (android && typeof android.isRewardedReady === "function") return !!android.isRewardedReady();
      return !!nativeState.rewardedReady;
    },

    /** פרסומת מעבר, נקראת בסיום מילה. התדירות נשלטת מכאן */
    maybeInterstitial: function (wordsFinished) {
      if (platform === "web") return;
      if (wordsFinished <= cfg.interstitialGraceWords) return;
      if (wordsFinished % cfg.interstitialEvery !== 0) return;
      const now = Date.now();
      if (now - lastInterstitial < cfg.interstitialMinSeconds * 1000) return;
      lastInterstitial = now;
      callNative("showInterstitial");
    },

    setBannerVisible: function (visible) {
      callNative("setBannerVisible", visible ? "true" : "false");
    },

    /* ---- נקראות מהצד הנייטיבי ---- */
    _resolve: function (id, success) {
      const fn = pending.get(id);
      if (!fn) return;
      pending.delete(id);
      fn(success === true || success === "true");
    },

    _setState: function (s) {
      if (!s) return;
      if ("rewardedReady" in s) nativeState.rewardedReady = !!s.rewardedReady;
      if ("privacyOptions" in s) nativeState.privacyOptions = !!s.privacyOptions;
    }
  };

  window.NaheshAds = Ads;

  /* ---------------- כלים נייטיביים נוספים ---------------- */
  window.NaheshNative = {
    platform: platform,

    vibrate: function (ms) {
      if (platform === "android") return callNative("vibrate", String(ms));
      if (platform === "ios") return callNative("vibrate", String(ms));
      if (navigator.vibrate) navigator.vibrate(ms);
    },

    share: function (text) {
      if (platform === "android" || platform === "ios") {
        callNative("share", text);
        return Promise.resolve(true);
      }
      if (navigator.share) return navigator.share({ text: text }).then(function () { return true; }).catch(function () { return false; });
      if (navigator.clipboard) return navigator.clipboard.writeText(text).then(function () { return "copied"; }).catch(function () { return false; });
      return Promise.resolve(false);
    },

    rateApp: function () {
      if (platform === "android" || platform === "ios") return callNative("rateApp");
      window.open(cfg.storeUrl, "_blank");
    },

    canRate: platform !== "web",

    /** האם להציג כפתור "הגדרות פרסומות ופרטיות" (דרישת הסכמה באירופה) */
    privacyOptionsRequired: function () {
      if (android && typeof android.isPrivacyOptionsRequired === "function") return !!android.isPrivacyOptionsRequired();
      return !!nativeState.privacyOptions;
    },

    showPrivacyOptions: function () { callNative("showPrivacyOptions"); },

    /**
     * מראה מתמיד נייטיבי. ב-iOS, localStorage ב-WKWebView עלול להימחק,
     * ולכן הצד הנייטיבי שומר עותק ומזריק אותו בטעינה כ-window.NAHESH_SAVED.
     */
    hasStorageMirror: platform === "ios" || !!window.NAHESH_SAVED,
    storageSave: function (key, jsonValue) { callNative("storageSet", JSON.stringify({ k: key, v: jsonValue })); },
    storageClear: function () { callNative("storageClear"); }
  };
})();
