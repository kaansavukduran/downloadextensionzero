# Download Extension Zero

Firefox’ta fotoğrafları, doğrudan video dosyalarını ve desteklenen video akışlarını indir. Akışın ses ve görüntü kanalları ayrı sunuluyorsa uzantı bunları tek MP4 dosyasında birleştirir. İşlem videoyu oynatmadan dosya aktarımı üzerinden yapılır.

## Firefox’a yükle ve kullan

Masaüstünde Firefox 140 veya üzeri gerekir. Sürüm ZIP’ini kullanıyorsan önce bir klasöre çıkar.

1. Firefox adres çubuğuna `about:debugging#/runtime/this-firefox` yaz.
2. **Geçici Eklenti Yükle…** düğmesini seç. ZIP’ten çıkardıysan `manifest.json`, depoyu klonladıysan `extension/manifest.json` dosyasını aç. Bir önceki sürüm yüklüyse mevcut eklentiyi kaldırıp yeni paketi yükle.
3. Gönderiyi ayrı sekmede aç. Firefox’un yapboz simgesinden **Download Extension Zero**’yu seç ve **Sayfadan medya seç**’e tıkla.
4. Fotoğrafa veya videoya tıkla, ardından **İndir**’i seç. Akış dosyası için Firefox bir hazırlama sekmesi açar. **Sesli MP4 indirildi** mesajı görünene kadar o sekmeyi açık tut.
5. Dosyayı Firefox’un indirme listesinde bul. Seçim modunu kapatmak için **Seçimi bitir**’e tıkla.

Video listelenmiyorsa gönderinin kendisini aç ve oynatıcının yüklenmesini bekle. Bazı oynatıcılar akış adresini yüklemek için ilk oynatma tıklamasını ister. Ardından uzantıda **Yeniden tara**’yı seç veya videoyu yeniden seç.

Geçici kurulum Firefox kapandığında kaldırılır. Kalıcı kurulum için Mozilla tarafından imzalanmış paket gerekir.

## Site desteği

| Site | Kullanılan kaynak |
| --- | --- |
| Instagram Reels | Sayfanın seçili gönderi için yayımladığı video dosyaları ve uygun DASH kaynakları. |
| X | Oynatıcının seçili gönderi için yüklediği doğrudan dosyalar ve HLS listeleri. |
| Reddit | Oynatıcının yayımladığı HLS ve DASH kaynakları. Ayrı ses kanalı alınabiliyorsa görüntüyle tek MP4 olarak kaydedilir. |
| YouTube | Görünen önizleme görseli ve kendi yüklemelerin için YouTube Studio bağlantısı. İzleme sayfasındaki videonun doğrudan indirilmesi desteklenmiyor. |
| Diğer siteler | Görünen fotoğraflar ve sayfanın doğrudan sunduğu MP4, WebM ve benzeri dosyalar. |

Akıştan MP4 üretimi, tamamlanmış ve şifresiz HLS listelerini ve her kanalı tek MP4 kaynağına işaret eden DASH listelerini destekler. Canlı yayınlarda, desteklenmeyen akış biçimlerinde veya ses kanalı bulunmadığında uzantı ilgili durumu gösterir. Birleştirme için kodlanmış medya sınırı 400 MiB’dir. Kaydetme iznin olan içeriklerde kullan.

## İzinler ve kaynak kod

Uzantı açık sekmeyi Firefox araç çubuğundan kullanıldığında okur. Tarayıcı yalnızca listelenen Instagram, X ve Reddit medya sunucularına akış dosyalarını almak için bağlanır. Aktarma sekmesi dosyaları cihazda birleştirir ve sonucu Firefox’un indirme yöneticisine ekler.

Birleştirme için [Mediabunny 1.66.8](https://www.npmjs.com/package/mediabunny/v/1.66.8) kullanılır. Paketlenmiş kütüphane ile MPL 2.0 lisans metni `extension/vendor/` klasöründedir. Aynı sürümün kaynak kodu yayımlanan npm paketinde bulunur. [Mediabunny 1.66.8 kaynak paketi](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz)

```sh
npx web-ext lint --source-dir extension
npx web-ext build --source-dir extension --artifacts-dir dist
```
