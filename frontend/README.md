# Smart Monitoring Maintenance System (SMMS)

نظام مراقبة وصيانة لمصنع صغير/متوسط يركز على:
1. مراقبة حالة الآلات.
2. فتح ومعالجة بلاغات الأعطال.
3. إدارة المستخدمين حسب الدور.
4. استقبال بيانات PLC وتنبيهاتها لحظيًا.

هذا المشروع عبارة عن تطبيق Full-Stack بسيط يعتمد على ملفات HTML/CSS/JS مباشرة في الواجهة، وخادم Node.js في الخلفية، مع MongoDB كقاعدة بيانات.

## نظرة سريعة

الواجهة الحالية تحتوي على:
1. [login.html](login.html) لتسجيل الدخول.
2. [dashboard.html](dashboard.html) للمتابعة العامة والتنبيهات والعطل.
3. [manager.html](manager.html) للمدير.
4. صفحات كل آلة على حدة مثل [Broyeur.html](Broyeur.html) و[Atomiseur.html](Atomiseur.html) و[Presse.html](Presse.html) وغيرها.

الخادم موجود في [backend/server.js](../backend/server.js) ويقدّم API وملفات الواجهة من نفس التطبيق.

## ما الذي يستخدمه المشروع

### Backend

الخادم مبني بـ:
1. Express.js.
2. Node.js HTTP server.
3. Socket.IO للتحديثات اللحظية.
4. MongoDB driver للتعامل مع البيانات.
5. dotenv لقراءة متغيرات البيئة.
6. cors للسماح بالوصول من الواجهة.

### Database

قاعدة البيانات الحالية هي MongoDB، وتستخدم collections مثل:
1. `users`
2. `machines`
3. `maintenance_tickets`
4. `plc_readings`
5. `plc_alerts`
6. `counters`

### Frontend

الواجهة مبنية بملفات static بدون framework. يوجد منطق لعرض:
1. حالة الآلات.
2. التذاكر المفتوحة.
3. التنبيهات القادمة من PLC.
4. زر Manager Access في الواجهة حسب الدور.

## كيف يعمل النظام

1. المستخدم يسجل الدخول من [login.html](login.html).
2. الخادم يفحص اسم المستخدم وكلمة المرور عبر `POST /api/login`.
3. الجلسة تُحفظ محليًا في المتصفح باستخدام `localStorage`.
4. المشغل يستطيع إرسال بلاغ عطل عبر `POST /send_fault`.
5. الخادم يحفظ البلاغ في MongoDB داخل `maintenance_tickets`.
6. التحديثات تُبث مباشرة عبر Socket.IO إلى الصفحات المفتوحة.
7. بيانات PLC تُقرأ من `plc_readings`، وإذا لم توجد بيانات كافية يستخدم الخادم Mock Data حتى تبقى الواجهة تعمل.

## الأدوار

### Manager

1. إدارة المستخدمين.
2. إدارة الآلات.
3. متابعة الأعطال والتنبيهات.

### Maintenance

1. استلام التذاكر.
2. تغيير الحالة إلى In-Progress أو Resolved.
3. تسجيل من أصلح العطل ووقت بداية ونهاية العطل.

### Operator

1. مشاهدة آلته المعيّنة.
2. إرسال بلاغ عطل.

## أهم API الحالية

### Authentication

1. `POST /api/login`
2. `POST /api/register`

### Users

1. `GET /api/users`
2. `POST /api/users`
3. `PUT /api/users/:id`
4. `DELETE /api/users/:id`

### Machines

1. `GET /machines`
2. `POST /api/machines`

### Maintenance Tickets

1. `POST /send_fault`
2. `GET /tickets`
3. `PUT /ticket/:id`

### PLC

1. `GET /api/plc/latest`
2. `GET /api/plc/machine/:machineId`
3. `GET /api/plc/alerts`

## أحداث Socket.IO

1. `notify_maintenance` عند إنشاء تذكرة جديدة.
2. `ticket_updated` عند تحديث حالة التذكرة.
3. `factory_live_data` لبيانات PLC الحية.
4. `plc_alert` لتنبيهات PLC الجديدة.

## هيكل المشروع الحالي

```text
frontend/
|-- login.html
|-- dashboard.html
|-- manager.html
|-- Broyeur.html
|-- Atomiseur.html
|-- Presse.html
|-- Séchoir.html
|-- Imprimante.html
|-- Four.html
|-- Marpack.html
|-- assets/
`-- README.md

backend/
|-- server.js
|-- package.json
|-- .env
`-- plc-modbus-sim/
    |-- plc-simulator/
    |-- data-collector/
    |-- requirements.txt
    |-- run_local.ps1
    `-- stop_local.ps1
```

## التشغيل

1. شغّل MongoDB محليًا على `mongodb://127.0.0.1:27017`.
2. من مجلد backend ثبّت الاعتمادات بـ `npm install`.
3. شغّل الخادم بـ `node server.js`.
4. افتح `http://localhost:3000/login.html`.

## تشغيل الواجهة بخادم مستقل

يمكن الآن تشغيل الواجهة بخادم مستقل مع بقاء الـ backend كما هو:

1. من مجلد `frontend` شغّل: `npm run start`
2. افتح: `http://localhost:5500/login.html`
3. اترك الـ backend على: `http://localhost:3000`

تمت إضافة إعداد مركزي للروابط في `assets/app-config.js`:

1. `SMMS_CONFIG.API_BASE`
2. `SMMS_CONFIG.SOCKET_URL`

الافتراضي الحالي:

1. إذا كانت الواجهة على `localhost:5500` يستخدم الخلفية `localhost:3000`.
2. في غير ذلك يستخدم نفس origin للواجهة.

## ملاحظات مهمة

1. كلمات المرور مخزنة كنص صريح حاليًا، وهذا مناسب للتجربة فقط.
2. لا يوجد JWT فعلي الآن، والجلسة محفوظة محليًا في المتصفح.
3. `plc-modbus-sim/` خدمة مساعدة اختيارية وليست جزءًا من تدفق الواجهة الأساسي.
4. المشروع يعمل حاليًا على MongoDB وليس PostgreSQL.

## الأمان

الوضع الحالي مناسب للتجربة الداخلية فقط، وليس للاستخدام الإنتاجي. أهم نقطة ضعف هي أن كلمات المرور مخزنة كنص صريح، لذلك يجب استبدالها بـ bcrypt قبل أي نشر فعلي.

التحسينات الأمنية المقترحة:
1. تشفير كلمات المرور باستخدام `bcrypt` قبل حفظها في MongoDB.
2. التحقق من كلمة المرور المشفرة عند تسجيل الدخول بدل المقارنة النصية المباشرة.
3. إضافة JWT أو آلية جلسات أكثر أمانًا بدل الاعتماد على `localStorage` فقط.
4. إضافة صلاحيات واضحة على مستوى الـ API لمنع الوصول غير المصرح به.
5. عدم ترك بيانات حساسة داخل ملفات `.env` أو داخل الكود.

## الخلاصة

المشروع ليس تطبيقًا إنتاجيًا كاملًا، لكنه نموذج عملي متماسك يربط بين تسجيل الدخول، إدارة الأعطال، مراقبة الآلات، وتنبيهات PLC في واجهة واحدة بسيطة وسريعة.
