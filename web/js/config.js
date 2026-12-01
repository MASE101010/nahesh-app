/*
 * הגדרות מרכזיות של "נחש את המילה".
 * כל מה שקשור לכלכלת המשחק ולתדירות פרסומות נמצא כאן, בלי לגעת בשאר הקוד.
 * מזהי AdMob עצמם מוגדרים בצד האנדרואיד (android/admob.properties).
 */
window.NAHESH_CONFIG = {
  version: "1.0.0",

  // כלכלת רמזים
  startingHints: 3,          // רמזים במתנה בהתקנה
  streakRewardEvery: 3,      // כל X ניצחונות ברצף = רמז חינם
  maxHints: 99,
  rewardedHintsPerDay: 20,   // תקרת רמזים מפרסומות ביום
  eliminateCount: 4,         // כמה אותיות שגויות "ניקוי מקלדת" מסמן

  // פרסומות
  interstitialEvery: 5,          // פרסומת מעבר אחרי כל X מילים שהסתיימו
  interstitialMinSeconds: 30,    // מרווח מינימלי בין פרסומות מעבר
  interstitialGraceWords: 3,     // בלי פרסומות מעבר במילים הראשונות של שחקן חדש
  allowSaveStreak: true,         // ניסיון שביעי בצפייה בפרסומת כשנכשלים
  // בדפדפן (גרסת מחשב): "mock" = חלון פרסומת לדוגמה לבדיקות
  //                     "free" = הפרס ניתן מיד (מומלץ כשמעלים את גרסת הווב לאוויר)
  //                     "off"  = אין אפשרות לצפות בפרסומת
  webAds: "mock",

  // קישורים
  storeUrl: "https://play.google.com/store/apps/details?id=com.sapirproductions.nahesh",
  privacyUrl: "privacy.html",
  shareTitle: "נחש את המילה"
};
