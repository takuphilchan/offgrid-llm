//go:build windows && amd64

package computer

import "strings"

type policyMenuWords struct {
	heading, ask, scoped, full, settings string
	askHelp, scopedHelp, fullTitle       string
	rtl                                  bool
}

// Native-owned labels mirror the renderer policy catalog. The Full item names
// the actual session grant, since selecting it is the local consent gesture.
var policyMenuLocales = map[string]policyMenuWords{
	"en":      {"Action approvals", "Ask every time", "Approve scoped changes", "Work across supported apps for this desktop session.", "Settings", "Review every change before it runs.", "Automatically allow reversible work in the selected scope.", "Full task access", false},
	"fr":      {"Autorisations", "Toujours demander", "Approuver les changements limités", "Travailler dans les applications prises en charge pendant cette session.", "Paramètres", "Vérifier chaque modification avant exécution.", "Autoriser automatiquement les actions réversibles dans la portée choisie.", "Accès complet à la tâche", false},
	"es":      {"Aprobaciones", "Preguntar siempre", "Aprobar cambios limitados", "Trabajar en las aplicaciones compatibles durante esta sesión de escritorio.", "Ajustes", "Revise cada cambio antes de ejecutarlo.", "Permitir automáticamente acciones reversibles dentro del ámbito elegido.", "Acceso completo a la tarea", false},
	"ar":      {"موافقات الإجراءات", "السؤال في كل مرة", "الموافقة على التغييرات المحدودة", "استخدام التطبيقات المدعومة طوال جلسة سطح المكتب هذه.", "الإعدادات", "مراجعة كل تغيير قبل تنفيذه.", "السماح تلقائياً بالإجراءات القابلة للتراجع ضمن النطاق.", "وصول كامل للمهمة", true},
	"sw":      {"Idhini za vitendo", "Uliza kila mara", "Idhinisha mabadiliko yenye mipaka", "Fanya kazi katika programu zinazotumika kwa kipindi hiki cha eneo-kazi.", "Mipangilio", "Kagua kila badiliko kabla ya kutekelezwa.", "Ruhusu vitendo vinavyoweza kutenduliwa ndani ya eneo lililochaguliwa.", "Ufikiaji kamili wa kazi", false},
	"sn":      {"Mvumo yezviito", "Bvunza nguva dzose", "Bvumira shanduko dzine muganhu", "Shanda mumapurogiramu anotsigirwa muchikamu chino chedesktop.", "Zvirongwa", "Ongorora shanduko yega yega isati yaitwa.", "Bvumira otomatiki zviito zvinogona kudzoserwa munzvimbo yakasarudzwa.", "Mvumo yakazara yebasa", false},
	"nd":      {"Imvumo zezenzo", "Buza isikhathi sonke", "Vumela izinguquko ezilinganiselweyo", "Sebenza ezinhlelweni ezisekelwayo phakathi kwalesi sikhathi sedeskithophu.", "Izilungiselelo", "Hlola lonke utshintsho lungakenziwa.", "Vumela izenzo ezibuyisekayo endaweni ekhethiweyo.", "Ukufinyelela okupheleleyo", false},
	"zu":      {"Izimvume zezenzo", "Buza njalo", "Vumela izinguquko ezilinganiselwe", "Sebenza ezinhlelweni zokusebenza ezisekelwayo kule seshini yedeskithophu.", "Izilungiselelo", "Buyekeza lonke ushintsho ngaphambi kokwenziwa.", "Vumela izenzo ezihlehlisekayo endaweni ekhethiwe.", "Ukufinyelela okuphelele", false},
	"de":      {"Aktionsfreigaben", "Immer fragen", "Begrenzte Änderungen erlauben", "In unterstützten Apps für diese Desktopsitzung arbeiten.", "Einstellungen", "Jede Änderung vor der Ausführung prüfen.", "Umkehrbare Aktionen im gewählten Bereich automatisch zulassen.", "Voller Aufgabenzugriff", false},
	"pt-br":   {"Aprovações de ações", "Perguntar toda vez", "Aprovar mudanças no escopo", "Trabalhar nos aplicativos compatíveis durante esta sessão.", "Configurações", "Revisar toda mudança antes de executar.", "Permitir automaticamente trabalho reversível no escopo selecionado.", "Acesso total à tarefa", false},
	"pt-pt":   {"Aprovações de ações", "Perguntar sempre", "Aprovar alterações no âmbito", "Trabalhar nas aplicações compatíveis durante esta sessão.", "Definições", "Rever todas as alterações antes de executar.", "Permitir automaticamente trabalho reversível no âmbito selecionado.", "Acesso total à tarefa", false},
	"it":      {"Approvazioni delle azioni", "Chiedi ogni volta", "Approva modifiche limitate", "Lavorare nelle app supportate per questa sessione del desktop.", "Impostazioni", "Rivedi ogni modifica prima che venga eseguita.", "Consenti automaticamente lavori reversibili nello ambito selezionato.", "Accesso completo al compito", false},
	"ru":      {"Утверждение действий", "Спрашивать каждый раз", "Утверждать изменения в заданном объеме", "Работать в поддерживаемых приложениях в течение этого сеанса.", "Настройки", "Просматривать каждое изменение перед его выполнением.", "Автоматически разрешать обратимые действия в выбранном объеме.", "Полный доступ к задаче", false},
	"uk":      {"Схвалення дій", "Запитувати щоразу", "Схвалити змінені обсягом дії", "Працювати в підтримуваних застосунках протягом цього сеансу.", "Налаштування", "Переглядати кожну зміну перед її виконанням.", "Автоматично дозволити зворотні дії у вибраному обсязі дії.", "Повний доступ до завдань", false},
	"tr":      {"Eylem onayları", "Her seferinde sor", "Kapsamlı değişiklikleri onayla", "Bu masaüstü oturumu boyunca desteklenen uygulamalarda çalış.", "Ayarlar", "Çalışmadan önce her değişikliği gözden geçir.", "Seçili kapsamda geri alınabilir işlemlere otomatik izin ver.", "Tam görev erişimi", false},
	"zh-hans": {"操作审批", "每次都询问", "批准范围内的更改", "在本次桌面会话中使用受支持的应用。", "设置", "在运行前审查每次更改。", "自动允许所选范围内可逆操作。", "完全任务访问权限", false},
	"zh-hant": {"動作批准", "每次都詢問", "批准範圍內的變更", "在這次桌面工作階段中使用支援的應用程式。", "設定", "在執行前審閱每次變更。", "自動允許在選定範圍內可逆的操作。", "完整任務存取權", false},
	"ja":      {"アクションの承認", "毎回尋ねる", "スコープ化された変更を承認する", "このデスクトップセッション中、対応アプリで作業します。", "設定", "実行される前にすべての変更を確認する", "選択されたスコープ内で可逆的な作業を自動的に許可する。", "完全なタスクアクセス", false},
	"ko":      {"작업 승인", "매번 요청", "범위 지정된 변경 사항 승인", "이번 데스크톱 세션 동안 지원되는 앱에서 작업합니다.", "설정", "실행하기 전에 모든 변경 사항 검토", "선택된 범위 내에서 되돌릴 수 있는 작업 자동 허용", "전체 작업 액세스", false},
	"hi":      {"कार्रवाई अनुमोदन", "हर बार पूछें", "स्कोप किए गए परिवर्तनों को अनुमोदित करें", "इस डेस्कटॉप सत्र के दौरान समर्थित ऐप में काम करें।", "सेटिंग", "चलाने से पहले हर बदलाव की समीक्षा करें।", "चयनित स्कोप में प्रतिवर्ती कार्य को स्वचालित रूप से अनुमति दें।", "पूर्ण कार्य पहुंच", false},
	"bn":      {"কাজের অনুমোদন", "প্রতিবার জিজ্ঞাসা করুন", "স্কোপযুক্ত পরিবর্তন অনুমোদন করুন", "এই ডেস্কটপ সেশনে সমর্থিত অ্যাপগুলোতে কাজ করুন।", "সেটিংস", "এটি চলার আগে প্রতিটি পরিবর্তন পর্যালোচনা করুন।", "নির্বাচিত স্কোপে প্রত্যাবর্তনযোগ্য কাজ স্বয়ংক্রিয়ভাবে অনুমতি দিন।", "সম্পূর্ণ টাস্ক অ্যাক্সেস", false},
	"ta":      {"செயல் ஒப்புதல்கள்", "ஒவ்வொரு முறையும் கேட்கவும்", "வரையறுக்கப்பட்ட மாற்றங்களை அங்கீகறுங்கள்", "இந்த டெஸ்க்டாப் அமர்வு முழுவதும் ஆதரிக்கப்படும் செயலிகளில் பணியாற்றவும்.", "அமைப்புகள்", "அது இயங்குவதற்கு முன் ஒவ்வொரு மாற்றத்தையும் மதிப்பாய்வு செய்யவும்.", "தேர்ந்தெடுக்கப்பட்ட வரம்பில் மீளக்கூடிய வேலையை தானாக அனுமதிக்கவும்.", "முழு பணி அணுகல்", false},
	"ur":      {"عمل کی منظوری", "ہر بار پوچھیں", "محدود شدہ تبدیلیوں کی منظوری دیں", "اس ڈیسک ٹاپ سیشن کے دوران معاون ایپس میں کام کریں۔", "ترتیبات", "چلنے سے پہلے ہر تبدیلی کا جائزہ لیں۔", "منتخب دائرہ کار میں العبودیت کے قابل کام کو خودکار طور پر اجازت دیں۔", "مکمل ٹاسک رسائی", true},
	"fa":      {"تأیید اقدامات", "هر بار بپرسید", "تغییرات محدود شده را تأیید کنید", "در طول این نشست میزکار در برنامه‌های پشتیبانی‌شده کار کنید.", "تنظیمات", "قبل از اجرا، هر تغییری را بازبینی کنید.", "اجازه خودکار انجام کارهای برگشت‌پذیر در محدوده انتخاب شده.", "دسترسی کامل به وظیفه", true},
	"he":      {"אישורים לפעולות", "שאל בכל פעם", "אשר שינויים מוגדרים בהיקף", "עבודה ביישומים נתמכים במהלך ההפעלה הנוכחית של שולחן העבודה.", "הגדרות", "עיין בכל שינוי לפני שהוא מבוצע.", "אפשר אוטומטית עבודה הפיכה בהיקף הנבחר.", "גישה מלאה למשימה", true},
	"id":      {"Persetujuan tindakan", "Tanyakan setiap saat", "Setujui perubahan cakupan", "Bekerja di aplikasi yang didukung selama sesi desktop ini.", "Pengaturan", "Tinjau setiap perubahan sebelum dijalankan.", "Secara otomatis mengizinkan pekerjaan yang dapat dibalik di cakupan yang dipilih.", "Akses tugas penuh", false},
	"vi":      {"Phê duyệt hành động", "Hỏi mỗi lần", "Phê duyệt các thay đổi theo phạm vi", "Làm việc trong các ứng dụng được hỗ trợ suốt phiên máy tính này.", "Cài đặt", "Xem lại mọi thay đổi trước khi nó chạy.", "Tự động cho phép các tác vụ có thể hoàn tác trong phạm vi đã chọn.", "Truy cập tác vụ đầy đủ", false},
	"th":      {"การอนุมัติการดำเนินการ", "ถามทุกครั้ง", "อนุมัติการเปลี่ยนแปลงตามขอบเขต", "ทำงานในแอปที่รองรับตลอดเซสชันเดสก์ท็อปนี้", "การตั้งค่า", "ตรวจสอบทุกการเปลี่ยนแปลงก่อนที่มันจะทำงาน", "อนุญาตการทำงานที่ย้อนกลับได้โดยอัตโนมัติในขอบเขตที่เลือก", "การเข้าถึงงานแบบเต็มรูปแบบ", false},
	"fil":     {"Mga pag-apruba ng aksyon", "Magtanong sa bawat pagkakataon", "Aprubahan ang mga pagbabagong may saklaw", "Magtrabaho sa mga suportadong app sa buong desktop session na ito.", "Mga setting", "Suriin ang bawat pagbabago bago ito tumakbo.", "Awtomatikong payagan ang mga na-reversibleng gawain sa napiling saklaw.", "Buong pag-access sa gawain", false},
}

func policyMenuTranslation(locale string) policyMenuWords {
	return policyMenuLocales[desktopMenuLocale(locale)]
}

func desktopMenuLocale(locale string) string {
	tag := strings.ToLower(locale)
	if _, ok := policyMenuLocales[tag]; ok {
		return tag
	}
	base, _, _ := strings.Cut(tag, "-")
	switch base {
	case "zh":
		if strings.Contains(tag, "-hant") || strings.HasSuffix(tag, "-tw") || strings.HasSuffix(tag, "-hk") || strings.HasSuffix(tag, "-mo") {
			return "zh-hant"
		}
		return "zh-hans"
	case "pt":
		if strings.HasPrefix(tag, "pt-br") {
			return "pt-br"
		}
		return "pt-pt"
	}
	if _, ok := policyMenuLocales[base]; ok {
		return base
	}
	return "en"
}
