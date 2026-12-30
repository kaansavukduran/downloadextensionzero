# Download Extension Zero

Firefox’ta bir fotoğrafa veya videoya tıklayarak indirme seçeneklerini aç. Araç çubuğundaki panel, açık sekmede görünen ve doğrudan indirilebilen medya dosyalarını da listeler.

## Firefox’a geçici olarak yükle

Firefox 140 veya üzeri gerekir.

1. Bu depoyu indirip klasörü aç. ZIP paketini kullanıyorsan önce paketi bir klasöre çıkar.
2. Firefox adres çubuğuna `about:debugging#/runtime/this-firefox` yaz.
3. **Geçici Eklenti Yükle…** düğmesine tıkla. Depodan yüklerken `extension/manifest.json`, açılmış paketten yüklerken `manifest.json` dosyasını seç.
4. Bir gönderi veya web sayfası aç. Firefox’un yapboz simgesinden **Download Extension Zero**’yu seç.
5. Panelde bir dosyanın yanındaki **İndir** düğmesini kullan. Sayfadan seçmek için **Sayfadan medya seç**’e tıkla, fotoğrafa veya videoya tıkla ve açılan pencerede **İndir**’i seç.
6. Dosyayı Firefox’un indirme listesinde bul. Seçim modunu kapatmak için sayfadaki pencerede veya araç çubuğu panelinde **Seçimi bitir**’e tıkla. Sayfadaki pencere kapalıyken Escape de seçim modunu bitirir.

Geçici kurulum Firefox kapandığında kaldırılır. Kalıcı kurulum için Mozilla tarafından imzalanmış paket gerekir.

## Hangi dosyalar indirilebilir?

| Site | Uzantının sunduğu seçenekler |
| --- | --- |
| Instagram | Görünen gönderi fotoğrafları ve sayfanın doğrudan sunduğu video dosyaları. |
| X | Gönderi fotoğrafları ve oynatıcıya tek dosya olarak sunulan videolar. |
| Reddit | Gönderi fotoğrafları ve doğrudan video dosyaları. Reddit sesi ayrı sunuyorsa indirilen video sessiz olabilir. |
| YouTube | Sayfa tarafından sunulan önizleme resmi ve kendi yüklemelerini indirmek için YouTube Studio bağlantısı. |
| Diğer siteler | Sayfadaki HTML fotoğrafları ve doğrudan dosya olarak verilen MP4, WebM ve benzeri videolar. |

HLS, DASH, DRM ve ayrı ses/video parçalarıyla sunulan oynatma akışları bu sürümde desteklenmiyor. Bu nedenle bazı Reels, X, Reddit veya YouTube videolarında video dosyası çıkmaz. Kaydetme iznin olan içeriklerde kullan.

## İzinler

Uzantı araç çubuğundan açıldığında Firefox o sekmeye geçici erişim verir. Uzantı medya bağlantılarını yerel olarak işler ve seçtiğin dosyayı Firefox’un indirme yöneticisine gönderir. Arayüz Firefox diline göre Türkçe veya İngilizce açılır.

## Geliştirme

Uzantı çalışma sırasında ek bağımlılık gerektirmez. Mozilla’nın araçlarıyla manifesti denetlemek ve dağıtım için imzasız ZIP üretmek için:

```sh
npx web-ext lint --source-dir extension
npx web-ext build --source-dir extension --artifacts-dir dist
```
