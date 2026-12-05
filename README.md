# TTT Ticket Bot

บอท Discord ภาษา JavaScript สำหรับเซิร์ฟเวอร์เดียว ใช้ discord.js และ MongoDB เก็บการตั้งค่า ลำดับ Ticket และบันทึกการยอมรับ เพื่อให้ข้อมูลอยู่ต่อหลังรีสตาร์ตหรือ deploy ใหม่

## สิ่งที่บอททำได้

- ผู้มีสิทธิ์ **Administrator** เท่านั้นที่ใช้ `!setpanelticket` และ `!ticketpublish` ได้
- `!setpanelticket` เปิดแผงตั้งค่าสำหรับผู้ดูแล เพิ่ม แก้ไข และลบประเภท Ticket เลือกหมวดหมู่ปลายทาง ตั้งข้อความกฎร่วมกัน ช่องบันทึก และ Role ที่มีสิทธิ์ปิด
- `!ticketpublish` ส่งแผงเมนูรายการในช่องที่พิมพ์คำสั่ง สมาชิกเลือกประเภท อ่านกฎ และกด **ยอมรับ** ก่อนเปิด
- ลำดับแยกตามประเภท เช่น `product-a-001`, `product-a-002` และ `product-b-001` เลขไม่ย้อนกลับเมื่อปิดหรือลบประเภท หากเพิ่มประเภทด้วยรหัสเดิมจะนับต่อจากเดิม
- สมาชิกหนึ่งคนมี Ticket เปิดรวมทุกประเภทได้สูงสุด **5 ใบ** ต้องปิดใบเดิมก่อนจึงเปิดเพิ่มได้
- ช่องใหม่คัดลอก permission overwrites จากหมวดหมู่ เพิ่มเจ้าของ Ticket และสิทธิ์ที่บอทจำเป็นต้องใช้ หมวดหมู่ต้องปฏิเสธ **View Channel** ของ `@everyone` ไว้ก่อน
- เมื่อสร้าง Ticket บอทจะแท็กเจ้าของและทุก Role ที่มีสิทธิ์ View Channel ในช่องจริง รวม Role ที่มี Administrator แต่ไม่แท็ก @everyone หาก Role ปิดการอนุญาตให้ mention บอทต้องมีสิทธิ์ **Mention @everyone, @here, and All Roles** ในช่องนั้นเพื่อให้การแท็กแจ้งเตือนสำเร็จ จำนวน Role มากจะแบ่งเป็นหลายข้อความ
- ปุ่ม **ปิด Ticket** ให้เฉพาะ Role ที่ตั้งไว้ใช้ได้ กดยืนยันแล้วลบช่องถาวร ไม่มีเปิดกลับหรือส่งออกประวัติแชต
- บันทึกการยอมรับเก็บ ID และชื่อผู้ใช้ เวลา ข้อความกฎฉบับที่ยอมรับ และข้อมูลช่อง Ticket พร้อมส่งไปช่องบันทึกที่ตั้งไว้

รองรับสูงสุด 25 ประเภทในเมนู แผงร่างและปุ่มยืนยันส่วนตัวหมดอายุภายใน 15 นาทีหรือเมื่อบอทรีสตาร์ต ให้เปิดแผงใหม่เมื่อหมดอายุ ส่วนปุ่มปิดในช่องและเมนูเปิด Ticket ที่ publish แล้วใช้ต่อได้หลังรีสตาร์ต

**หมายเหตุเรื่องสิทธิ์:** เจ้าของ Ticket และ Administrator ต้องมี Role ที่อนุญาตจึงกดปุ่มปิดได้ และ Role ที่ปิดได้ไม่ได้รับสิทธิ์เห็น Ticket โดยอัตโนมัติ ให้กำหนดสิทธิ์ Role เจ้าหน้าที่ในหมวดหมู่ด้วย สิทธิ์ลบช่องด้วยเมนู Discord ยังเป็นไปตามสิทธิ์ของ Discord ตามปกติ

## เตรียมก่อนรัน

1. ติดตั้ง [Node.js](https://nodejs.org/) เวอร์ชัน 24 ที่รองรับในโครงการ (ไฟล์ `.node-version` และ `package.json` กำหนดไว้) แล้วเปิด VS Code ใหม่หลังติดตั้ง
2. เตรียมบอทใน [Discord Developer Portal](https://discord.com/developers/applications)
3. เตรียม MongoDB Atlas หรือ MongoDB ที่เข้าถึงได้จากเครื่องและ Render

### ตั้งค่า Discord

1. เปิดแอปของบอทใน Developer Portal หรือกด **New Application** เพื่อสร้าง
2. ไปหน้า **Bot** แล้วสร้างหรือ Reset Token ตามจำเป็น คัดลอกไปใส่ไฟล์ `.env` บนเครื่องเท่านั้น ห้ามใส่ในโค้ด Git หรือแชต
3. เปิด **Message Content Intent** ในหัวข้อ Privileged Gateway Intents เพราะบอทใช้คำสั่งข้อความขึ้นต้นด้วย `!` ดู [เอกสาร Gateway Intents ของ Discord](https://discord.com/developers/docs/events/gateway#gateway-intents)
4. สร้างลิงก์เชิญที่ **OAuth2 → URL Generator** โดยเลือก scope `bot` และสิทธิ์ **View Channels, Send Messages, Read Message History, Manage Channels, Manage Roles, Embed Links** แล้วเชิญเข้าสู่เซิร์ฟเวอร์ ไม่จำเป็นต้องให้ Administrator แก่บอท
5. วาง Role ของบอทให้สูงกว่า Role เจ้าหน้าที่ที่เกี่ยวข้อง เพื่อให้จัดการ permission overwrites ได้ และตรวจว่าสิทธิ์ของบอทไม่ได้ถูกปฏิเสธในหมวดหมู่หรือช่องคำสั่ง/ช่องบันทึก
6. ใน Discord ไป **User Settings → Advanced → Developer Mode** เปิดใช้งาน แล้วคลิกขวาที่เซิร์ฟเวอร์ → **Copy Server ID** สำหรับ `GUILD_ID`
7. สร้างหมวดหมู่รับ Ticket ตั้ง `@everyone` → **View Channel = ปฏิเสธ** แล้วให้ Role เจ้าหน้าที่เห็นและส่งข้อความได้ บอทจะตรวจความเป็นส่วนตัวนี้ก่อนสร้างช่อง

ผู้ที่มี Administrator ยังเห็นช่องทั้งหมดได้ตามระบบสิทธิ์ของ Discord ส่วน Role หรือสมาชิกที่หมวดหมู่อนุญาตไว้ยังคงเห็น Ticket ตามสิทธิ์นั้น

### สร้าง MongoDB Atlas

1. สมัครหรือเข้า [MongoDB Atlas](https://www.mongodb.com/atlas) แล้วสร้าง Free cluster ถ้ายังไม่มี
2. ที่ **Database & Network Access → Database Users** สร้าง database user แยกสำหรับบอท ใช้รหัสผ่านที่รัดกุม และให้ role `readWrite` เฉพาะฐานข้อมูล `ttt_ticket` ดู [คู่มือ database users](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/)
3. ที่ **IP Access List** เพิ่ม public IP ปัจจุบันของเครื่องสำหรับรันใน VS Code และเพิ่ม outbound IP/CIDR ของ Render เมื่อเตรียม service แล้ว ดู [Atlas IP access list](https://www.mongodb.com/docs/atlas/security/ip-access-list/)
4. ในหน้า cluster เลือก **Connect → Drivers → Node.js** คัดลอก connection string แทน username/password ด้วยค่าของ database user เก็บเป็น `MONGODB_URI` หากรหัสผ่านมีอักขระพิเศษต้อง URL encode ส่วนรหัสผ่านก่อน

ตัวอย่างรูปแบบเท่านั้น:

```dotenv
MONGODB_URI=mongodb+srv://BOT_USER:URL_ENCODED_PASSWORD@YOUR_CLUSTER.mongodb.net/?retryWrites=true&w=majority
```

บัญชีที่ล็อกอินเว็บไซต์ Atlas กับ database user เป็นคนละบัญชีกัน ใช้ database user ใน connection string และอย่าลบฐานข้อมูล/collection ตัวนับหากต้องการให้เลขไม่ซ้ำต่อเนื่อง

## รันใน VS Code บน Windows

1. เปิด **File → Open Folder** แล้วเลือก `D:\Bot discord จริง\TTT bot`
2. เปิด **Terminal → New Terminal** ใช้ PowerShell แล้วรัน:

```powershell
Set-Location -LiteralPath 'D:\Bot discord จริง\TTT bot'
node --version
npm.cmd ci
Copy-Item -LiteralPath '.env.example' -Destination '.env'
```

คำสั่งคัดลอก `.env` ทำครั้งแรกเท่านั้น ถ้ามี `.env` อยู่แล้วให้แก้ไฟล์เดิมเพื่อรักษาค่าที่ตั้งไว้

3. เปิด `.env` ใน VS Code กรอก:

```dotenv
DISCORD_TOKEN=ใส่_TOKEN_ของบอท
GUILD_ID=ใส่_ID_เซิร์ฟเวอร์
MONGODB_URI=ใส่_MONGODB_CONNECTION_STRING
MONGODB_DB=ttt_ticket
PORT=3000
```

4. บันทึกแล้วรัน:

```powershell
npm.cmd run check
npm.cmd test
npm.cmd start
```

ใช้ `npm.cmd run dev` ระหว่างแก้โค้ดเพื่อให้ Node เริ่มใหม่เมื่อไฟล์เปลี่ยน หยุดด้วย **Ctrl+C** หากใช้ Command Prompt, Git Bash หรือระบบอื่น สามารถใช้ `npm` แทน `npm.cmd` ได้

5. ตรวจข้อความพร้อมทำงานใน Terminal และสถานะบอทใน Discord เปิด `http://localhost:3000/healthz` เพื่อตรวจสุขภาพ บอทตอบ HTTP 200 เมื่อ Discord พร้อมและฐานข้อมูลติดต่อได้ หากยังไม่พร้อมจะตอบ 503

**รันเพียงหนึ่ง instance ต่อ Token/ฐานข้อมูล** ก่อนรันในเครื่องให้หยุด Render ก่อน และก่อนเปิด Render ให้หยุดบอทในเครื่อง เพื่อหลีกเลี่ยงการรับ event หรือสร้างช่องซ้ำ

## ตั้งค่าครั้งแรกใน Discord

1. ใช้บัญชี Administrator พิมพ์ `!setpanelticket` ในช่องที่บอทอ่านและตอบได้ เปิดแผงตั้งค่าส่วนตัวจากปุ่มที่บอทส่งมา
2. ตั้งข้อความกฎร่วมกันทุกประเภท เช่น วิธีสั่งซื้อ การชำระเงิน และข้อตกลง แล้วเลือกช่องบันทึกการยอมรับ/สร้าง Ticket ช่องนี้ควรให้เฉพาะเจ้าหน้าที่เข้าถึง เพราะมีข้อมูลผู้ใช้และข้อความยินยอม
3. เลือก Role ที่อนุญาตให้ปิด Ticket อย่างน้อยหนึ่ง Role ก่อน publish แผง สมาชิกและ Administrator ที่ต้องการใช้ปุ่มปิดต้องมี Role ดังกล่าว
4. เพิ่มประเภท กำหนดชื่อที่แสดง รหัสประเภทสำหรับชื่อช่อง และหมวดหมู่ปลายทาง เช่น ชื่อ `สินค้า A` รหัส `product-a` หมวดหมู่ `คำสั่งซื้อ A`
5. ไปช่องที่จะให้สมาชิกเปิด Ticket แล้วพิมพ์ `!ticketpublish` เมนูจะถูกส่งในช่องนั้น
6. ทดลองด้วยบัญชีสมาชิกทั่วไป เลือกประเภท อ่านกฎและกดยอมรับ ตรวจว่าช่องถูกสร้างในหมวดหมู่ที่เลือก เจ้าของเห็นช่อง และช่องบันทึกมีข้อมูลครบ
7. ทดลองปิดด้วยบัญชีที่มี Role อนุญาต กดยืนยันแล้วช่องจะถูกลบถาวร

หลังเพิ่ม แก้ไข หรือลบประเภท ให้ส่งแผงสมาชิกใหม่ด้วย `!ticketpublish` และลบแผงเก่าหากไม่ใช้แล้ว การแก้สิทธิ์หมวดหมู่หลังสร้าง Ticket ไม่ได้ซิงก์ permission overwrites ของช่องเดิมอัตโนมัติ เพราะแต่ละช่องมีสิทธิ์เฉพาะเจ้าของเพิ่มอยู่

## นำขึ้น GitHub

โครงการมี `.gitignore` กัน `.env`, `node_modules` และ log ไว้แล้ว ตรวจว่าไม่มี Token หรือ connection string จริงอยู่ในไฟล์อื่นก่อน commit

สำหรับโฟลเดอร์ที่ยังไม่มี Git repository:

```powershell
Set-Location -LiteralPath 'D:\Bot discord จริง\TTT bot'
git init -b main
git add .
git commit -m "Create TTT Discord ticket bot"
git remote add origin https://github.com/Tete6767/discordbot_ttt.git
git push -u origin main
```

ถ้ามี repository อยู่แล้ว ไม่ต้อง `git init` ซ้ำ ตรวจ `git remote -v` และใช้ remote เดิม หาก remote ชี้ผิดใช้ `git remote set-url origin <URL>` ถ้า GitHub มีไฟล์อยู่ก่อน ให้ clone repository แล้วคัดลอกโค้ดเข้า checkout นั้นหรือรวมประวัติให้ถูกต้อง อย่า force push ทับงานเดิม

ถ้า Git ขอชื่อผู้เขียน ให้ตั้ง `git config user.name "ชื่อของคุณ"` และ `git config user.email "อีเมลของคุณ"` ภายในโฟลเดอร์นี้ จากนั้น commit ใหม่ การยืนยัน GitHub ให้ทำผ่าน Git Credential Manager/เบราว์เซอร์ ห้ามเอา access token ใส่ remote URL

## Deploy บน Render ฟรี

ใช้ **Web Service** เพราะแผนฟรีไม่มี Background Worker ฟรี โครงการมี HTTP health endpoint สำหรับ Render และเชื่อม Discord Gateway แยกจาก HTTP

1. เปิด Render service ที่มีอยู่และเชื่อม repository นี้ หรือเลือก **New → Web Service** แล้วเชื่อม GitHub repository
2. ตั้งค่า:

| ค่า | กำหนด |
| --- | --- |
| Runtime | Node |
| Branch | `main` หรือ branch ที่ push โค้ดนี้ |
| Root Directory | ว่าง หาก `package.json` อยู่ที่ราก repository |
| Build Command | `npm ci` |
| Start Command | `npm start` |
| Instance Type | Free |
| Health Check Path | `/healthz` |

3. ใส่ Environment Variables ที่หน้า Render:

| ตัวแปร | ค่า |
| --- | --- |
| `DISCORD_TOKEN` | Token บอทจริง |
| `GUILD_ID` | ID เซิร์ฟเวอร์จริง |
| `MONGODB_URI` | Connection string ของ MongoDB |
| `MONGODB_DB` | `ttt_ticket` |
| `NODE_VERSION` | `24.18.0` ตามเวอร์ชันของโครงการ |

Render กำหนด `PORT` ให้เอง โค้ดรับค่าดังกล่าวและฟังที่ `0.0.0.0` ไม่ต้องล็อกพอร์ตเป็น 3000 บน Render

4. ในหน้า service เปิด **Connect → Outbound** คัดลอก IP/CIDR ที่แสดง แล้วเพิ่มทุกรายการที่จำเป็นใน Atlas IP Access List หากหาเมนูไม่พบดู [Render outbound IP addresses](https://render.com/docs/outbound-ip-addresses)
5. หยุดบอทที่รันในเครื่อง จากนั้นกด Deploy ตรวจ Logs ว่าต่อฐานข้อมูลและ Discord สำเร็จ แล้วเปิด `https://YOUR_SERVICE.onrender.com/healthz`
6. เปิด Auto Deploy หากต้องการให้ push ครั้งถัดไปเริ่ม deploy อัตโนมัติ หาก service เดิมใช้อีก repository ให้ตรวจการเชื่อม repository ก่อน

มี `render.yaml` สำหรับสร้างผ่าน Blueprint ได้ด้วย ค่า secret ยังต้องกรอกใน Render และต้องอนุญาต outbound IP ที่ Atlas เช่นเดียวกัน

### ข้อจำกัดแผนฟรี

Render Free อาจพัก service เมื่อไม่มี traffic ขาเข้า 15 นาที และ filesystem ถูกล้างเมื่อ restart/redeploy จึงใช้ MongoDB ภายนอกเก็บข้อมูล บอทนี้ไม่ได้รับประกันออนไลน์ 24 ชั่วโมง หาก service พัก การกดปุ่มใน Discord ไม่ได้ปลุก HTTP service โดยตรง ต้องให้ service กลับมารันก่อน ดู [Render Free](https://render.com/docs/free)

Render นับ HTTP และ WebSocket ขาเข้าของ service ส่วนการเชื่อม Discord Gateway ในโค้ดนี้เป็นการเชื่อมออกจาก service จึงไม่ควรอาศัย connection นี้เป็นหลักประกันว่า Render จะไม่พัก หากต้องการความพร้อมใช้งานต่อเนื่องควรใช้แผนที่ไม่พักอัตโนมัติ

## ข้อมูลและความทนทาน

ลำดับ Ticket บันทึกใน MongoDB และเพิ่มแบบ atomic เลขที่จองแล้วจะไม่คืน แม้สร้างช่องไม่สำเร็จ จึงอาจมีเลขข้าม เช่น 001, 003 เป็นพฤติกรรมที่ตั้งใจเพื่อไม่ใช้เลขเดิมซ้ำ การเปิดพร้อมกันตรวจโควตาโดยจองช่องว่างในฐานข้อมูล เมื่อรีสตาร์ตระบบตรวจสถานะที่ค้างและช่องที่หายเพื่อคืนโควตาที่ไม่ใช้แล้ว

หากลบฐานข้อมูลเอง ย้ายไปฐานข้อมูลใหม่ หรือกู้ backup ที่เก่ากว่าตัวนับปัจจุบัน จะรักษาสัญญาเลขไม่ซ้ำตลอดประวัติไม่ได้ ควรรักษาข้อมูลชุดเดิมและสำรองข้อมูลตามการใช้งานจริง แม้ลบช่อง Ticket แล้ว บันทึกการยอมรับในฐานข้อมูลและข้อความ log ยังอยู่ แต่ไม่มีการเก็บ transcript บทสนทนา

## แก้ปัญหาที่พบบ่อย

| อาการ | ตรวจสอบ |
| --- | --- |
| PowerShell บล็อก `npm.ps1` | ใช้ `npm.cmd` ตามตัวอย่าง ไม่ต้องเปลี่ยน Execution Policy |
| พิมพ์คำสั่งแล้วเงียบ | เปิด Message Content Intent, ตรวจ `GUILD_ID`, สิทธิ์อ่าน/ส่งในช่อง และใช้บัญชี Administrator |
| `Used disallowed intents` | เปิด Message Content Intent ใน Developer Portal แล้วเริ่มบอทใหม่ |
| `TokenInvalid` หรือ `401` | ตรวจ Token ใน `.env`/Render ถ้า reset Token แล้วต้องเปลี่ยนทั้งสองที่ |
| ต่อ MongoDB ไม่ได้ | ตรวจ URI รหัสผ่านแบบ URL encode, database user, ชื่อฐานข้อมูล, Atlas IP Access List และ public IP ที่เปลี่ยน |
| `Missing Permissions` | ตรวจสิทธิ์บอทในหมวดหมู่ ช่องบันทึก และลำดับ Role ของบอท |
| หมวดหมู่ไม่ผ่านการตรวจ | ตั้ง deny View Channel ของ `@everyone` ให้ชัดเจนในหมวดหมู่ |
| เปิดไม่ได้เพราะครบ 5 | ปิด Ticket เดิมด้วย Role ที่อนุญาต รอการตรวจสถานะหลังรีสตาร์ตหากเพิ่งมีการลบช่องนอกบอท |
| ปุ่มเก่าหรือเมนูเก่าใช้ไม่ได้ | เปิดแผงตั้งค่าใหม่หรือ publish แผงสมาชิกใหม่ และตรวจว่าไม่ลบประเภทที่ปุ่มอ้างถึง |
| Render deploy ไม่ผ่าน | ดู Logs ตรวจ Node version, env ครบ, MongoDB เข้าถึงได้ และ Build/Start Commands |
| บอทออฟไลน์หลังไม่ได้ใช้ | ตรวจสถานะพักของ Render Free และเปิด URL service ให้กลับมารัน |

## ตรวจสอบก่อนใช้งานจริง

```powershell
npm.cmd run check
npm.cmd test
```

ชุดทดสอบอัตโนมัติช่วยตรวจตรรกะโดยไม่ใช้ Token แต่ยังต้องทดสอบในเซิร์ฟเวอร์ Discord และ MongoDB ของคุณจริงก่อนใช้งาน สมาชิกทั่วไปต้องมองไม่เห็นแผงตั้งค่า/เปลี่ยนค่าบอท และต้องไม่เห็น Ticket ของผู้อื่นนอกเหนือจากสิทธิ์ที่หมวดหมู่กำหนดไว้
