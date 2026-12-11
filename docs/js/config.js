// Beállítások – ezt a fájlt kell szerkeszteni üzembe helyezéskor.
window.CONFIG = {
  // A Cloudflare Worker alap URL-je (pl. "https://mezoberenybol-api.xyz.workers.dev").
  // Üresen hagyva az oldal DEMÓ módban fut (adatok csak a böngészőben, localStorage-ban).
  API_BASE: "https://mbzbl.andrasg.workers.dev",
  // A város nyilvános Facebook-oldalának URL-je (pl. "https://www.facebook.com/<oldalnev>").
  FB_PAGE_URL: "https://www.facebook.com/mezoberenyvarosonkormanyzata",
  MAP_CENTER: [46.8236, 21.0239],   // Mezőberény
  MAP_ZOOM: 14,
  MAP_BOUNDS: [[46.70, 20.85], [46.95, 21.20]]
};
