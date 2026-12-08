//go:build windows && amd64

package computer

import (
	"context"
	"os"
	"strings"
	"unicode"
	"unsafe"

	"golang.org/x/sys/windows"
)

var desktopReviewLocale = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetUserDefaultLocaleName")

// This menu is opened only for an explicit first-task review. Renewing an
// existing grant goes through the worker without invoking this function.
func NativeDesktopTaskReview(ctx context.Context, prompt string, mode ApprovalMode) string {
	if ctx.Err() != nil || !mode.Valid() {
		return "dismissed"
	}
	var locale [85]uint16 // LOCALE_NAME_MAX_LENGTH
	desktopReviewLocale.Call(uintptr(unsafe.Pointer(&locale[0])), uintptr(len(locale)))
	lang := desktopMenuLocale(windows.UTF16ToString(locale[:]))
	if hint := os.Getenv("OFFGRID_MENU_LOCALE"); hint != "" && menuLocale.MatchString(hint) {
		lang = desktopMenuLocale(hint)
	}
	items := desktopTaskReviewItems(lang, prompt, mode)
	if len(items) == 0 {
		return "dismissed"
	}
	choice, err := showDesktopMenu(ctx, nil, items, policyMenuLocales[lang].rtl)
	if err != nil || (choice != "task" && choice != "session") {
		return "dismissed"
	}
	return choice
}

type taskReviewWords struct{ task, full, cancel string }

var taskReviewLocales = map[string]taskReviewWords{
	"en":      {"Allow this task only", "Full task access", "Cancel"},
	"fr":      {"Autoriser cette tâche uniquement", "Accès complet", "Annuler"},
	"es":      {"Permitir solo esta tarea", "Acceso completo", "Cancelar"},
	"ar":      {"السماح لهذه المهمة فقط", "وصول كامل للمهمة", "إلغاء"},
	"sw":      {"Ruhusu kazi hii pekee", "Ufikiaji kamili", "Ghairi"},
	"sn":      {"Bvumira basa iri chete", "Mvumo yakazara", "Kanzura"},
	"nd":      {"Vumela umsebenzi lo kuphela", "Imvumo epheleleyo", "Khansela"},
	"zu":      {"Vumela lo msebenzi kuphela", "Ukufinyelela okugcwele", "Khansela"},
	"de":      {"Nur diese Aufgabe erlauben", "Voller Zugriff", "Abbrechen"},
	"pt-br":   {"Permitir apenas esta tarefa", "Acesso total", "Cancelar"},
	"pt-pt":   {"Permitir apenas esta tarefa", "Acesso total", "Cancelar"},
	"it":      {"Consenti solo questa attività", "Accesso completo", "Annulla"},
	"ru":      {"Разрешить только эту задачу", "Полный доступ", "Отмена"},
	"uk":      {"Дозволити лише це завдання", "Повний доступ", "Скасувати"},
	"tr":      {"Yalnızca bu göreve izin ver", "Tam erişim", "İptal"},
	"zh-hans": {"仅允许本次任务", "完整任务访问权限", "取消"},
	"zh-hant": {"僅允許這項工作", "完整工作存取權限", "取消"},
	"ja":      {"このタスクのみ許可", "フルアクセス", "キャンセル"},
	"ko":      {"이 작업만 허용", "전체 액세스", "취소"},
	"hi":      {"केवल इस कार्य की अनुमति दें", "पूर्ण पहुँच", "रद्द करें"},
	"bn":      {"শুধু এই কাজের অনুমতি দিন", "সম্পূর্ণ অ্যাক্সেস", "বাতিল"},
	"ta":      {"இந்தப் பணியை மட்டும் அனுமதி", "முழு அணுகல்", "ரத்து செய்"},
	"ur":      {"صرف اس کام کی اجازت دیں", "مکمل رسائی", "منسوخ کریں"},
	"fa":      {"فقط به این کار اجازه بده", "دسترسی کامل", "لغو"},
	"he":      {"לאפשר את המשימה הזאת בלבד", "גישה מלאה", "ביטול"},
	"id":      {"Izinkan tugas ini saja", "Akses penuh", "Batal"},
	"vi":      {"Chỉ cho phép tác vụ này", "Toàn quyền truy cập", "Hủy"},
	"th":      {"อนุญาตเฉพาะงานนี้", "สิทธิ์เข้าถึงเต็มรูปแบบ", "ยกเลิก"},
	"fil":     {"Payagan ang gawaing ito lamang", "Buong access", "Kanselahin"},
}

func desktopTaskReviewItems(lang, prompt string, mode ApprovalMode) []desktopMenuItem {
	// A saved task names the request. Its text can never supply a menu command,
	// accelerator, second line, or direction override.
	summary := strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return ' '
		}
		if !unicode.IsPrint(r) {
			return -1
		}
		return r
	}, prompt)
	line := []rune(strings.Join(strings.Fields(summary), " "))
	if len(line) == 0 || !mode.Valid() {
		return nil
	}
	if len(line) > 48 {
		line = line[:48]
	}
	policy, text := policyMenuLocales[lang], taskReviewLocales[lang]
	modeLabel := text.full
	switch mode {
	case ApprovalAskEveryTime:
		modeLabel = policy.ask
	case ApprovalScopedChanges:
		modeLabel = policy.scoped
	}
	return []desktopMenuItem{
		{label: "OffGrid · " + modeLabel},
		{label: "“" + string(line) + "”"},
		{},
		{choice: "task", label: text.task},
		{choice: "session", label: policy.fullTitle, help: policy.full},
		{},
		{choice: "dismissed", label: text.cancel},
	}
}
