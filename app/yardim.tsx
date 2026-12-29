import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Badge, Card, GradientCard, KeyValueRow, Screen, SectionTitle, StackHeader, type IconName } from '@/components/ui';
import { colors, font, radius, spacing, type } from '@/lib/theme';

interface FaqItem {
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    question: 'Kadromu ne zamana kadar değiştirebilirim?',
    answer: 'Her hafta Perşembe günü saat 15:00’a (Helsinki saati) kadar kadronu kaydedebilir, futbolcu ve kaptan değişikliklerini yapabilir ve kadronu onaylayabilirsin. Süre dolduğunda sistem kadronu otomatik olarak kilitler.'
  },
  {
    question: 'Aynı futbolcuyu başka bir yönetici de seçebilir mi?',
    answer: 'Evet. Bir futbolcu aynı hafta tüm yöneticiler tarafından seçilebilir. Yalnızca kendi kadronda aynı futbolcuyu iki kez seçemezsin.',
  },
  {
    question: 'Kadrom eksik kalırsa ne olur?',
    answer: 'Tam 7 futbolcu ve 1 kaptan seçmeden kadronu tamamlayamazsın. Süre dolduğunda yine de eksik kalan kadrolar otomatik tamamlanmaz ve o hafta için fantasy puanı kazanamaz.',
  },
  {
    question: 'Kaptan seçimi puanı nasıl etkiler?',
    answer: 'Kaptanının temel puanı 1,5 ile çarpılır. Kaptanın maçta oynamazsa puanı sıfır olur; kaptan çarpanı sıfır puanı artırmaz.',
  },
  {
    question: 'Beraberlikte galibiyet bonusu var mı?',
    answer: 'Hayır. Beraberlikte iki takım da galibiyet bonusu almaz. Oyuncular yalnızca gol ve asist puanlarını kazanır. Beraberlikte “Haftanın Şampiyonu” ödülü verilmez.',
  },
  {
    question: 'Oynamayan oyuncu puan alır mı?',
    answer: 'Hayır. Maçta fiilen oynamayan oyuncu sıfır puan alır. Galibiyet bonusu da yalnızca kazanan takımda oynayan oyunculara verilir.',
  },
  {
    question: 'Rakiplerimin kadrosunu ne zaman görebilirim?',
    answer: 'Kadro kilidi uygulanana kadar yalnızca kendi kadronu görürsün. Perşembe 15:00’te kilit uygulandığında tamamlanmış tüm kadrolar aynı anda görünür olur.',
  },
  {
    question: 'Eşit puanda sıralama nasıl belirlenir?',
    answer: 'Eşit puana sahip yöneticiler aynı sırayı paylaşır. Örneğin 125, 118, 118 ve 110 puanlı dört yöneticinin sıralaması 1, 2, 2, 4 şeklindedir. Atılan gol gibi ek kriterler kullanılmaz.',
  },
  {
    question: 'Maç istatistiklerini kim girer?',
    answer: 'Yalnızca lig yöneticisi resmi katılım, gol, asist ve skor bilgilerini girer. İstatistikler yönetici onayından sonra yayınlanır; onaylanan bir maçın puanları gerekirse yeniden hesaplanabilir ve bu işlem geçmişe kaydedilir.',
  },
  {
    question: 'Bildirim izni zorunlu mu?',
    answer: 'Hayır. Push bildirimleri için izin yalnızca sen Profilim ekranından istediğinde sorulur. İzin vermezsen uygulama içi bildirimleri görmeye devam edersin.',
  },
  {
    question: 'Hesabımı nasıl kapatırım?',
    answer: 'Profilim ekranındaki “Hesabımı Devre Dışı Bırak” bölümünden hesabını kapatabilirsin. Hesabın lige erişimini kaybeder; yeniden açmak için lig yöneticisiyle iletişime geçmen gerekir. Geçmiş kadroların ve puanların korunur.',
  },
  {
    question: 'Resmi kadrolar açıklanmadan kadro oluşturabilir miyim?',
    answer: 'Evet. Resmi kadroların açıklanmasını beklemen gerekmez. Mevcut listedeki 26 aktif oyuncu arasından 7 kişilik kadronu oluşturup Perşembe 15.00’a (Helsinki) kadar onaylayabilirsin.',
  },
  {
    question: 'Maçlar ne zaman oynanır?',
    answer: 'Maçlar Cuma akşamı 21.00-22.00 arasında (Helsinki saati) oynanır.',
  },
];

const SECTION_CARDS: Array<{ icon: IconName; title: string; lines: string[] }> = [
  {
    icon: 'phone-portrait-outline',
    title: 'Nasıl Oynanır?',
    lines: [
      '1. Giriş kodunla giriş yap ve lige katıl.',
      '2. Resmi kadroları beklemeden her hafta mevcut 26 aktif futbolcudan tam 7 tanesini seç.',
      '3. Kadrondan bir futbolcuyu kaptan yap.',
      '4. Kadronu Perşembe 15:00’a (Helsinki) kadar tamamla.',
      '5. Cuma 21.00-22.00 arasında oynanan maç sonrası yönetici istatistikleri onayladığında puanlarını, sıralamanı ve ödülleri gör.',
    ],
  },
  {
    icon: 'shirt-outline',
    title: 'Kadro Kuralları',
    lines: [
      'Kadro tam 7 farklı futbolcudan oluşur; kaptan bu 7 oyuncudan biri olmalıdır.',
      'Aynı futbolcu kendi kadronda yalnızca bir kez yer alabilir.',
      'Farklı yöneticiler aynı futbolcuyu seçebilir; seçimler arasında çakışma kısıtı yoktur.',
      'Mevkiler (kaleci, defans, orta saha, forvet) yalnızca saha görünümünü düzenler; mevki zorunluluğu yoktur.',
      'Sanal bütçe yoktur. Önemli olan doğru seçimler ve kaptan tercihidir.',
    ],
  },
  {
    icon: 'lock-closed-outline',
    title: 'Kadro Kilidi ve Gizlilik',
    lines: [
      'Kadro son tarihi her hafta Perşembe 15:00:00 Europe/Helsinki saatidir. Yaz saati uygulaması otomatik hesaplanır.',
      'Kilit anına kadar diğer yöneticilerin kadroları hem uygulamada hem sunucuda gizlidir.',
      'Kilit anında tamamlanmış kadroların değiştirilemez anlık görüntüleri alınır ve hepsi aynı anda görünür olur.',
      'Eksik kadrolar otomatik olarak doldurulmaz ve o hafta puan kazanamaz.',
      'Yönetici yalnızca istisnai durumlarda kadro penceresini yeniden açabilir. Her istisnai işlem gerekçesiyle birlikte işlem geçmişine kaydedilir.',
    ],
  },
  {
    icon: 'analytics-outline',
    title: 'Puanlama ve Sıralama',
    lines: [
      'Temel puan = galibiyet bonusu + (gol × 3) + (asist × 2).',
      'Final puan = temel puan × kaptan çarpanı (kaptan için 1,5; diğer oyuncular için 1).',
      'Galibiyet bonusu yalnızca maçta oynayan ve kazanan takımda yer alan oyuncuya verilir. Kaybeden takımdaki oyuncular gol ve asist puanlarını almaya devam eder.',
      'Haftalık sıralama onaylanmış haftalık fantasy puanına, sezon sıralaması onaylanmış tüm haftaların toplamına göre yapılır.',
      'Eşit puanlar aynı sırayı paylaşır; ek sıralama kriteri uygulanmaz.',
    ],
  },
  {
    icon: 'shield-checkmark-outline',
    title: 'Hesap ve Güvenlik',
    lines: [
      'Lige katılım yalnızca giriş koduyladır. Her hesap bir gerçek futbolcu profiliyle eşleşir.',
      'Yönetici rolü yalnızca yetkili yönetici tarafından verilir; rol yükseltme işlemleri sunucu tarafından denetlenir.',
      'Kadro, istatistik ve puan kayıtları istemciden doğrudan değiştirilemez; tüm yazma işlemleri yetkili sunucu fonksiyonlarından geçer.',
      'Oturumun cihazında güvenli biçimde saklanır. Çıkış yaptığında push bildirim anahtarın devre dışı bırakılır.',
    ],
  },
];

export default function HelpScreen() {
  return (
    <Screen>
      <StackHeader title="Yardım ve Kurallar" subtitle="Baklava United FC nasıl işler?" fallback="/(tabs)/daha-fazla" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <GradientCard style={{ padding: spacing.md, marginBottom: spacing.md }}>
          <Text style={type.label}>RESMİ KURALLAR</Text>
          <Text style={[type.h2, { marginTop: 4 }]}>Bir Takım. Yedi Seçim. Tek Şampiyon.</Text>
          <Text style={[type.bodyMuted, { marginTop: spacing.xs }]}>
            Baklava United FC, arkadaş grubunun her Cuma oynadığı gerçek maçı bir fantasy ligine dönüştürür. Bu sayfa oyunun tüm kurallarını özetler.
          </Text>
        </GradientCard>

        <Card style={{ marginBottom: spacing.md }}>
          <SectionTitle title="Resmi Puanlama" subtitle="Her maç için geçerli sabit puanlar" />
          <KeyValueRow label="Kazanan takımda oynama" value="+4 puan" strong />
          <KeyValueRow label="Gol" value="+3 puan" strong />
          <KeyValueRow label="Asist" value="+2 puan" strong />
          <KeyValueRow label="Kaptan çarpanı" value="1,5x" strong />
          <KeyValueRow label="Kaptan olmayan oyuncu" value="1,0x" />
          <View style={styles.formulaBox}>
            <Text style={styles.formulaTitle}>PUAN FORMÜLÜ</Text>
            <Text style={styles.formulaText}>Temel puan = Galibiyet bonusu + (Gol × 3) + (Asist × 2)</Text>
            <Text style={styles.formulaText}>Final puan = Temel puan × Kaptan çarpanı</Text>
            <Text style={[type.small, { marginTop: spacing.xs, lineHeight: 18 }]}>
              Örnek: Kaptan Ahmet kazanan takımda oynadı, 2 gol attı ve 1 asist yaptı. Temel puan: 4 + 6 + 2 = 12. Kaptan çarpanı: 1,5x. Toplam: 18 puan.
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: spacing.xs, flexWrap: 'wrap' }}>
            <Badge label="Beraberlikte galibiyet bonusu yok" tone="info" size="sm" />
            <Badge label="Oynamayan oyuncu 0 puan" tone="muted" size="sm" />
            <Badge label="İptal edilen maç 0 puan" tone="danger" size="sm" />
          </View>
        </Card>

        {SECTION_CARDS.map((section) => (
          <Card key={section.title} style={{ marginBottom: spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs }}>
              <View style={styles.sectionIcon}>
                <Ionicons name={section.icon} size={19} color={colors.gold} />
              </View>
              <Text style={[type.h3, { marginLeft: spacing.xs, flex: 1 }]}>{section.title}</Text>
            </View>
            {section.lines.map((line, index) => (
              <View key={index} style={styles.bulletRow}>
                <View style={styles.bullet} />
                <Text style={[type.bodyMuted, { flex: 1, color: colors.text }]}>{line}</Text>
              </View>
            ))}
          </Card>
        ))}

        <SectionTitle title="Sık Sorulan Sorular" subtitle="Merak edilenlerin kısa yanıtları" />
        {FAQ_ITEMS.map((item) => (
          <Card key={item.question} style={{ marginBottom: spacing.xs }} padding={spacing.sm}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
              <Ionicons name="help-circle-outline" size={19} color={colors.gold} style={{ marginTop: 1 }} />
              <View style={{ flex: 1, marginLeft: spacing.xs }}>
                <Text style={[type.h3, { fontSize: 14.5 }]}>{item.question}</Text>
                <Text style={[type.bodyMuted, { marginTop: 4 }]}>{item.answer}</Text>
              </View>
            </View>
          </Card>
        ))}

        <Text style={[type.small, { textAlign: 'center', marginTop: spacing.md, color: colors.dim, lineHeight: 18 }]}>
          Sorunun yanıtını bulamadıysan lig yöneticinle iletişime geç. Baklava United FC · Sürüm 1.0.0
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xxl },
  formulaBox: { backgroundColor: 'rgba(7,16,11,0.45)', borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderSoft, padding: spacing.sm, marginTop: spacing.xs },
  formulaTitle: { ...type.label, color: colors.gold, marginBottom: 4 },
  formulaText: { ...type.body, fontFamily: font.bodyMedium, fontWeight: '600', marginBottom: 2 },
  sectionIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.goldBg, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 6 },
  bullet: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.gold, marginTop: 8, marginRight: spacing.xs },
});
