# MFN Schedule Portal v12 (Front-End)

## What you asked for (implemented)
- اختيار الوقت صار Slots كل 30 دقيقة (تاريخ + وقت)
- زر التأكيد شغال (status=confirmed) ويظهر ✅ على التقويم
- Save يظهر فورًا في التقويم (بدون Refresh)
- حد يومي افتراضي 20 (تقدر تغيّره من الواجهة)
- الموعد يظهر على التاريخ الصحيح + اسم + نوع الخدمة
- إذا الموعد طارئ ⇒ لون أحمر
- خيار إلغاء الموعد (Status = canceled)
- تقديم/تأخير الموعد (30/60 دقيقة أو يوم) مع Availability check قبل التطبيق

## Modes
- LOCAL MODE: كل شيء شغال ويحفظ داخل المتصفح (localStorage).
- SUPABASE MODE: إذا سجلت دخول، يتم الحفظ/التعديل على Supabase أيضًا.

## Run locally
- VSCode Live Server (recommended)
or:
- `python -m http.server 8080`
ثم افتح index.html عبر السيرفر (مش file://).

## Supabase setup (optional)
1) Create project
2) Run `supabase.sql` in SQL Editor
3) Create user in Auth (Email/Password)
4) Open portal → تسجيل دخول Supabase → ضع URL + Anon Key + بيانات الدخول
