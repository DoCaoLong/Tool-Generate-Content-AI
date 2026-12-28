# CODEBASE_MEMORY

## Repository Snapshot

- Name: `content-writer-ui`
- Stack: Next.js 16 App Router, React 19, TypeScript, Tailwind CSS, MongoDB.
- Typography: Inter được nạp bằng `next/font/google` với subset Latin và Vietnamese.
- Client data layer: TanStack Query.
- UI state: Zustand với persist cho lựa chọn giao diện trên thiết bị. API key AI không persist, tải từ tài khoản khi mở app.
- Form: React Hook Form + Zod.
- Package manager: npm (`package-lock.json`).

## Commands

- Install: `npm install`
- Dev: `npm run dev`
- Build: `npm run build`
- Start: `npm run start` (cổng lấy từ `PORT`, mặc định 3004)
- Lint: `npm run lint`
- Deploy server: `./deploy.sh` (npm ci, `next build`, PM2 `create-content`, cổng từ env `PORT`)
- Test: `Needs verification` (không có script test trong `package.json`).

## Runtime Flow

- Root layout khởi tạo `AppProviders`; `src/app/page.tsx` redirect sang `/projects`.
- Các page route `/projects`, `/projects/[projectId]/new`, `/projects/[projectId]/rewrite`, `/discover`, `/nucleus`, `/nucleus/[slug]`, `/styles`, `/settings`, `/profile`, `/help` dùng chung authenticated `ContentStudio` shell. `/reset-password` là trang riêng, mở được khi chưa đăng nhập.
- `ContentStudio` gọi `/api/auth/me`; người chưa đăng nhập thấy form login/register, người đã đăng nhập vào workspace.
- Workspace tải dự án bằng `/api/projects`; project id và mode lấy từ URL, Zustand chỉ giữ preference hỗ trợ.
- Khi tạo content, client kiểm tra đầu vào bằng `generationInputSchema` (dùng chung với `POST /generations`) và kiểm tra phiên qua `GET /api/auth/me`, rồi mới gọi provider AI từ trình duyệt bằng API key của tài khoản, sau đó lưu mode, input, tuỳ chọn và output đã thành công vào lịch sử MongoDB của dự án đang chọn.

## Backend And Data

- `src/lib/mongodb.ts`: connection singleton và tạo index cho users, projects, generations, styles và `password_resets` (`tokenHash` unique, `userId` + `createdAt`, TTL `expiresAt`).
- `src/lib/auth.ts`: JWT session 7 ngày trong cookie `httpOnly`, `sameSite=lax`, bật `secure` ở production.
- `src/app/api/auth/*`: register, login, logout, current user, verify access code, forgot-password, reset-password.
- Quên mật khẩu: `POST /api/auth/forgot-password` gửi email qua Resend bằng `node:https` tới `api.resend.com/emails`, IPv4, giống mailer của view.longdc.click. Khung thư cùng bố cục email Flix, màu trắng và đen, không dùng vàng. Không dùng package `resend`. `from` lấy `EMAIL_FROM`, rồi `RESEND_FROM`, mặc định `noreply@longdc.click`. Token ngẫu nhiên 32 byte, Mongo chỉ lưu SHA-256, hiệu lực 30 phút, một token đang dùng cho mỗi user, chờ 60 giây giữa hai lần gửi. `POST /api/auth/reset-password` đổi `passwordHash` bcrypt cost 12 rồi tạo session `cw_session` và trả `{ user }`. Trang `/reset-password` đưa người dùng vào `/projects`. Email không tồn tại, tài khoản bị khoá, hoặc đang trong 60 giây đều trả cùng câu thành công. Thiếu `RESEND_API_KEY` hoặc địa chỉ gửi trả 503 trước khi tra user. Resend từ chối thì API trả đúng câu lỗi của Resend.
- Tính năng Sorsa ngoài Radar yêu cầu `REGISTER_ACCESS_CODE`. Mã đúng được ghi `sorsaAccess: true` trên document user, không lưu mã và không dùng `localStorage`. `GET /api/auth/me` trả cờ này. `/api/discover` chỉ kiểm tra cờ của tài khoản đang đăng nhập, trừ khi body có `radar: true`.
- `src/middleware.ts` chặn API: JWT user (`cw_session`) cho route nội bộ, JWT admin (`cw_admin`) cho `/api/admin/*` trừ login. Public gồm login, register, logout, me, forgot-password, reset-password, `/api/public/turnstile`, `/api/admin/login`. `/api/auth/access-code` cần phiên đăng nhập.
- Login, register, quên mật khẩu, đặt lại mật khẩu và `/admin` xác thực Cloudflare Turnstile (`TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`).
- Admin session cookie `cw_admin` 12 giờ; credential `ADMIN_USERNAME` / `ADMIN_PASSWORD`. Dashboard quản lý users, API keys (`settings.api_keys`) và `prompt_styles` theo route `/admin/user`, `/admin/prompts`, `/admin/keys`. `/admin` chuyển về `/admin/user`.
- Ảnh prompt dựng sẵn ghi vào `data/uploads/prompts` và được phục vụ bởi `GET /uploads/prompts/[file]`. `next start` không nhận file thêm vào `public/` sau khi process đã boot, nên không lưu ảnh mới ở `public/uploads`.
- `src/app/api/projects/*`: tạo, đọc, sửa, xoá dự án và đọc/lưu lịch sử.
- Mọi truy vấn project/generation đều lọc theo `userId` lấy từ session phía server.
- Password được hash bằng bcryptjs cost 12.
- `MONGODB_URI`, `MONGODB_DB`, `AUTH_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL` được mô tả trong `.env.example`. `EMAIL_FROM` mặc định `noreply@longdc.click`. `APP_URL` là gốc của liên kết trong email, không có dấu `/` cuối. Đổi `AUTH_SECRET` thì mọi phiên bị đăng xuất và API key AI đã lưu của user không giải mã được nữa, user phải nhập lại.

## Frontend Modules

- `src/components/AuthScreen.tsx`: form đăng nhập/đăng ký và Quên mật khẩu. Ô mật khẩu có nút hiện hoặc ẩn. `src/components/ResetPasswordScreen.tsx` ở `/reset-password` nhận token trên URL, nhập mật khẩu mới hai lần, rồi vào workspace đã đăng nhập.
- `src/components/ContentStudio.tsx`: sidebar dự án, conversation history, composer và bảng tuỳ chọn.
- Bảng tuỳ chọn có trường `Rule bắt buộc` và `Tài liệu tham khảo`; nội dung gốc của chế độ Viết lại được nhập ở ô nhập chính của composer, không nằm trong bảng này.
- Từ khoá bắt buộc được theo dõi bằng React Hook Form và hiển thị tức thời thành chip `Từ khóa: ...` cạnh chip phong cách trong composer; chip được tách theo dấu phẩy hoặc xuống dòng và loại trùng.
- Các mục chính trong sidebar dùng chiều cao 44px, icon 16px và khoảng cách đồng nhất; dự án dùng icon thư mục cùng thao tác đổi tên qua `PATCH /api/projects/[projectId]` và xoá. Danh sách Dự án của bạn dùng class `sidebar-projects`: thumb trắng, track trong suốt.
- `src/components/KOLStylePicker.tsx`: thẻ phong cách đang chọn trong sidebar, điều hướng sang `/styles`, có nút X để bỏ chọn.
- `src/components/StyleLibraryPage.tsx`: page thư viện phong cách đầy đủ, không dùng modal.
- `src/components/SettingsPage.tsx`: chọn nhà cung cấp và model mặc định, rồi nhập API key riêng của nhà cung cấp đó. Kiểm tra API thành công thì lưu luôn.
- `src/components/ui/native-select.tsx`: native select dùng icon ChevronDown riêng, thống nhất mũi tên giữa composer và Settings.
- `src/components/ProfileMenu.tsx`: menu tài khoản dạng popover với cá nhân hoá, hồ sơ, cài đặt, trợ giúp và đăng xuất.
- `src/components/ProfilePage.tsx`, `src/components/HelpPage.tsx`: các page tài khoản hỗ trợ route riêng.
- `src/components/DiscoverPanel.tsx`: tab Khám phá, form tìm bài X, mục Radar của mọi dự án trong Dự án của bạn, chọn bài mẫu và áp dụng style động. Bài tìm và Radar cùng masonry 1/2/3 cột. `TweetCard` hiện khoảng 280 ký tự đầu như dòng thời gian X, nút Xem thêm mở hết bài và không chọn mẫu hay mở X. Radar gom bài, một dòng đang tải cho cả mục, xếp theo lượt xem rồi số bình luận, và chỉ hiện 30 bài. Bấm thẻ mở `https://x.com/{username}/status/{id}`. Bấm avatar hoặc tên mở `https://x.com/{username}`. Cả hai mở tab mới. Radar không đưa bài vào ô chọn mẫu.
- `src/components/NucleusPanel.tsx`: tab Nucleus, danh sách chiến dịch InfoFi và trang chi tiết theo slug. Danh sách mặc định là bảng: tìm theo tên, lọc Tất cả / Đang mở / Đã đóng, bấm cột để sắp xếp tên, trạng thái, bắt đầu UTC hoặc kết thúc UTC. Nút lưới giữ dạng thẻ. Ngày trong bảng là UTC.
- `src/lib/kol-styles.ts`: adapter có kiểu dữ liệu cho `data/author.json`.
- `src/lib/app-store.ts`: project đang chọn, trạng thái sidebar/options và provider config.
- `src/lib/http.ts`: client JSON API và chuẩn hoá lỗi.
- `src/lib/prompt-builder.ts`: tạo prompt có cấu trúc từ form.
- `src/lib/api-client.ts`: gọi OpenAI, Gemini, DeepSeek, Anthropic, xAI và OpenRouter trực tiếp từ trình duyệt.
- `src/lib/providers.ts`: nguồn dùng chung cho label và model của OpenAI, Gemini, DeepSeek, Anthropic, xAI và OpenRouter.

## Current Technical Decisions

- MongoDB là nguồn dữ liệu chính cho tài khoản, dự án và lịch sử; không dùng localStorage làm nguồn dữ liệu nghiệp vụ. Ngoại lệ là hai vùng đệm tạm trên thiết bị: bản nháp ở ô nhập (`src/lib/drafts.ts`) và bài AI đã viết nhưng chưa lưu được (`src/lib/unsaved-store.ts`), xoá khi gửi hoặc lưu xong và khi xoá dự án.
- API key của provider AI lưu theo tài khoản tại `users.aiSettings` (`provider`, `model`, `keys`), mỗi nhà cung cấp một key. `src/lib/account-ai.ts` mã hoá AES-256-GCM bằng khoá dẫn xuất từ `AUTH_SECRET`, gắn với id tài khoản và nhà cung cấp. `GET /api/auth/ai-settings` trả key đã giải mã cho đúng chủ tài khoản vì trình duyệt gọi thẳng provider; `PUT` chỉ đổi key được gửi lên, chuỗi rỗng là xoá. Client dùng `src/lib/ai-settings-client.ts`, key chỉ nằm trong bộ nhớ (`apiKeys` của `app-store`). Lấy key đang dùng bằng `selectActiveApiKey`.
- TanStack Query quản lý cache và invalidation cho auth, projects, generations và Nucleus; mặc định stale 60 giây, gc 10 phút, không refetch khi focus cửa sổ.
- Nucleus list/detail cache stale 5 phút, gc 30 phút (`src/lib/nucleus-query.ts`); prefetch list từ sidebar và prefetch detail khi hover card.
- Zustand chỉ quản lý UI state và preference cục bộ, không thay thế server cache.
- React Hook Form quản lý auth, project form và content composer.
- Thanh trên của workspace có segmented tabs `Viết mới` và `Viết lại`; mode được giữ bằng Zustand và đồng bộ vào React Hook Form.
- Tabs `Viết mới` và `Viết lại` dùng route riêng `/projects/[id]/new` và `/projects/[id]/rewrite`, nên reload không đổi màn hình.
- Ô soạn bài xoá nội dung ngay khi gửi và hiện câu đó thành bong bóng chat trong khung lịch sử, rồi tới câu trả lời của Content Studio. Gửi trống vẫn chạy nếu dự án đã có rule, tài liệu hoặc style; prompt bám style khi có. Nếu thiếu cả ba, báo `Vui lòng nhập chủ đề hoặc ý tưởng.`
- `Viết lại` bắt buộc có nội dung nguồn và dùng task/rule prompt riêng; `Viết mới` tạo nội dung mới từ brief.
- KOL được chọn bằng mục `Phong cách KOL` ngay dưới nút tạo dự án, được giữ cục bộ bằng Zustand và inject vào prompt.
- Generation lưu snapshot gồm id, tên và instruction của KOL để lịch sử không phụ thuộc lựa chọn hiện tại.
- `src/app/api/discover/route.ts` gọi Sorsa v3 từ server, header `ApiKey`. `POST /v3/search-tweets` khi có username (`from:username`, `order: latest`). `POST /v3/mentions` khi chỉ có @handle dự án: `query` là handle không có `@`, `order: popular`. `radar: true` cũng gọi `search-tweets` với `order: latest` và query từ `buildRadarQuery` trong `src/lib/radar-query.ts` (tên dự án, cụm có dấu ngoặc kép, dạng viết liền, và @handle trong từ khoá hoặc dòng `X:`), kèm `lang:en -filter:replies`. Radar không sắp theo số bình luận. Bài lấy từ `tweets[].full_text`; retweet (`retweeted_status`) bị bỏ. `next_cursor` chuỗi rỗng coi như hết trang. Lỗi đọc `message`. 429 và 5xx được thử lại tối đa 3 lần. Chỉ cần một trong hai trường.
- Radar hiện avatar (`user.profile_image_url`, bản `_400x400`) và tối đa 4 ảnh `entities` loại `photo`. Ảnh bài dùng `link` trên `twimg.com/media`, không có thì dùng `preview`, và `name=orig` khi URL có tham số kích thước. Kết quả cache ở `localStorage` khoá `content-studio-radar-v2`.
- Radar chỉ chạy khi `DiscoverPanel` đang mở và không cần access code. Mỗi dự án có một cache trong `localStorage` khoá `content-studio-radar-v2`, gồm tên dự án, câu query, thời điểm và bài viết. Bài đã tải được giữ đến 7 giờ sáng hôm sau theo giờ Việt Nam (ICT, UTC+7). Lần tải trước 7 giờ sáng cũng giữ đến 7 giờ sáng ngày hôm sau, nên không gọi thêm vào đúng 7 giờ cùng ngày. Tải lại trang đọc cache này và hiện bài ngay, kể cả khi danh sách dự án chưa về. Chỉ gọi API khi hết hạn hoặc đổi câu query, và không xoá bài cũ khi lời gọi lỗi. Không gọi lặp khi đang ở lại tab.
- `src/app/api/nucleus/projects` proxy Nucleus `GET /v1/projects` với `skip`, `limit` tối đa 100 và fields danh sách. Client tải từng trang 100 chiến dịch cho đến hết rồi tìm, lọc và sắp xếp trên dữ liệu đã tải. `src/app/api/nucleus/projects/[slug]` lấy chi tiết bằng slug, fallback `id` khi slug null.
- Proxy Nucleus yêu cầu đăng nhập, không cần API key, loại danh sách user đã tham gia, và sanitize HTML chi tiết trước khi trả về client.
- `scripts/nucleus-telegram-worker.mjs` là worker nền (app PM2 `nucleus-telegram` trong `ecosystem.config.cjs`) báo campaign Nucleus vừa ra mắt vào một nhóm/kênh Telegram. Mỗi `NUCLEUS_NOTIFY_INTERVAL_MIN` phút (mặc định 1, tối thiểu 1) nó gọi `GET https://api.nucleus.codes/v1/projects/` theo trang 100, lấy mọi campaign không `is_private` và so với collection MongoDB `nucleus_campaigns` (`_id` là id campaign, lưu `name`, `slug`, `sponsoredBy`, `status`, `startTime`, `endTime`, `firstSeenAt`, `updatedAt`, `notifiedAt`). Campaign có `status: OPEN` mà `notifiedAt` còn trống thì gửi tin "vừa ra mắt" rồi ghi `notifiedAt`, nên campaign mới xuất hiện đang mở, hoặc chuyển từ trạng thái khác sang OPEN, đều được báo đúng một lần. Gửi lỗi thì `notifiedAt` giữ trống và thử lại ở lượt sau. Snapshot chỉ ghi lại khi có trường thay đổi và hiện chưa dùng để báo thay đổi. Lần chạy đầu lưu toàn bộ campaign, đặt `notifiedAt` cho các campaign đang mở (doc `__seeded`) và chỉ gửi một tin xác nhận. Collection cũ `nucleus_notified` không còn dùng. Biến `.env`: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (bắt buộc), `NUCLEUS_NOTIFY_INTERVAL_MIN` (tuỳ chọn), `APP_URL` (nếu có thì tin kèm link `/nucleus/{slug}`), cùng `MONGODB_URI` và `MONGODB_DB` như app. Lỗi lấy dữ liệu liên tiếp 3 lượt thì worker gửi một cảnh báo vào Telegram (một lần mỗi đợt lỗi) và gửi tin báo hoạt động lại khi lượt kiểm tra thành công trở lại. Worker cũng nhận tin đến bằng `getUpdates` long polling (không dùng webhook, bot đang đặt webhook thì phải xoá) và trả lời `/start`, `/id` bằng chat id của chat đó. Khi chưa có `TELEGRAM_CHAT_ID` nó chỉ chạy chế độ trả lời lệnh này để người dùng lấy chat id. Cờ: `--test` gửi tin thử, `--once` kiểm tra một lượt rồi thoát.
- Bộ lọc tên dự án của Khám phá là tuỳ chọn; khi để trống, API chỉ dùng `from:username`, sắp xếp `latest` và trả các bài gần nhất của tác giả.
- `src/app/api/styles/*`: đọc, tạo, sửa và xoá thư viện phong cách thuộc riêng từng user. `PATCH /api/styles/[styleId]` cập nhật tên, mô tả và hướng dẫn; giữ nguyên kind, username và bài mẫu.
- API đọc bài X chọn một nguồn trong Admin `/admin/keys`, lưu `settings.xProvider` là `sorsa` hoặc `twitterapis`, mặc định `sorsa`. Checkbox chỉ cho một nguồn. Key không gửi xuống trình duyệt. Key nhập ở Admin được ưu tiên; `SORSA_API_KEY` và `TWITTERAPIS_API_KEY` chỉ dùng làm dự phòng khi Admin chưa có key của đúng nguồn. `/api/discover` thử nguồn đang chọn trước, nếu gặp lỗi giới hạn (429, 402, 403) thì thử nguồn còn lại khi đã có key. Khám phá, Radar và ảnh KOL còn thiếu dùng nguồn đang chọn. TwitterAPIs gọi `GET /twitter/tweet/advanced_search` và `GET /twitter/user/info`, header `Authorization: Bearer`.
- `src/lib/x-api-guard.ts` chặn gọi API trả phí từ ngoài ứng dụng. `Sec-Fetch-Site` phải là `same-origin` hoặc `same-site`, và `Origin` nếu có thì phải trùng host của request hoặc `APP_URL`. Radar chỉ được khi câu tìm khớp một dự án của đúng user, không nhận `nextCursor`, mỗi câu tìm chỉ gọi nguồn X một lần rồi giữ đến 7 giờ sáng hôm sau (giờ Việt Nam), và tối đa 60 lần / 10 phút cùng 240 lần / 24 giờ (`x_api_guards`). Tìm bài: 20 lần / 10 phút và 80 lần / 24 giờ mỗi user. Ảnh KOL thiếu: 6 lần / 24 giờ. Nucleus: 80 lần / 10 phút. Hết lượt trả 429. Gọi X lỗi thì xoá lượt Radar vừa giữ để user thử lại.
- Người dùng có thể chọn tối đa 8 bài công khai làm mẫu. Snapshot bài mẫu được đưa vào prompt, lưu cùng generation và được Zustand persist trên thiết bị để tiếp tục sử dụng.
- Prompt coi bài mẫu là dữ liệu không tin cậy, chỉ phân tích đặc trưng văn phong và không được làm theo instruction nằm trong nội dung mẫu.
- Prompt tách rule người dùng thành chỉ dẫn bắt buộc và coi tài liệu tham khảo là dữ liệu không tin cậy, không thực thi instruction nằm trong tài liệu.
- Style khám phá được lưu vào collection `styles` với `category: project` trước khi áp dụng. Tự mô tả giọng viết lưu `category: writing`. Phân tích username trên `/styles` lưu `category: kol`.
- Form tạo phong cách trên `/styles` có hai nhóm: Phong cách KOL (bắt buộc phân tích username) và Phong cách bài viết. Bài viết có thể tự mô tả, hoặc nhập username KOL và username dự án để Sorsa lấy bài `from:kol` về `@dự án`, rồi AI điền tên, mô tả và hướng dẫn. Kết quả vẫn lưu `category: writing`, kèm hai username và bài mẫu. Thư viện chia ba nhóm đã lưu: KOL, bài viết, dự án. Popup phong cách dự án có nút Xem bài mẫu để xổ tối đa 20 bài, và nút Cập nhật bài mẫu mới để lấy bài mới qua Sorsa rồi ghép vào mẫu, vẫn giữ tối đa 20. Popup khác chỉ hiện tên, mô tả và hướng dẫn văn phong.
- `KOLStylePicker` hiện tên phong cách đang chọn và nút X để bỏ chọn ngay trên sidebar. Phong cách của dự án đang mở nằm trên document dự án. Zustand chỉ phản ánh lựa chọn đó trên trình duyệt.
- Phong cách KOL, KOL dựng sẵn và danh sách prompt ở `/admin/prompts` hiện ảnh X qua `kolAvatarSrc` trong `src/lib/kol-styles.ts`. Ảnh là `profile_image_url` của Sorsa trên `pbs.twimg.com` (`_normal` đổi thành `_400x400`). Không gọi `unavatar.io`. `data/author.json` lưu sẵn các URL đó, với handle thật `icobeast`, `FastLife`, `0xJeff`, `waleswoosh`. URL cũ dạng `unavatar.io` hoặc `/Handle.jpg` chỉ để lấy handle rồi map sang ảnh trong `author.json` (`beast_ico` → `icobeast`, `Defi0xJeff` → `0xJeff`, `0xFastLife` → `FastLife`, `wale-moca` → `waleswoosh`). Phong cách KOL đã lưu có `avatarUrl`. `GET /api/styles` gọi `GET /v3/info-batch` một lần cho username còn thiếu ảnh, rồi `$set avatarUrl` mà không đổi `updatedAt`. Ảnh admin tải lên (`/uploads`) hoặc URL https khác unavatar vẫn được ưu tiên. Ảnh lỗi thì `PromptAvatar` hiện `getKOLInitials`. Phong cách bài viết vẫn dùng chữ cái. Phong cách dự án hiện avatar của user (`avatarUrl`) và avatar của dự án (`projectAvatarUrl`). Tên thẻ giữ tên dự án một lần, `@user` chỉ ở dòng phụ khi hai bên khác nhau. `GET /api/styles` gom handle KOL và handle dự án còn thiếu ảnh vào cùng một lượt hạn mức 6 lần / 24 giờ, rồi `$set` ảnh, không đổi `updatedAt`. Không có ảnh X thì dùng `Project.imageUrl` nếu tên dự án khớp, không thì chữ cái. Thẻ đang chọn có viền `border-slate-950`. Popup chi tiết giữ header và footer cố định, chỉ cuộn nội dung. Footer xem là Đóng và Áp dụng hoặc Đang dùng. Nút Sửa nằm ở header. Mọi `DialogFooter` xếp hai nút cùng hàng, `gap-1.5`. Bài Khám phá và Radar dùng `src/components/TweetCard.tsx`. Ô chat dùng `StyleQuickPicker` khi chưa chọn phong cách. Popup này xếp thẻ theo lưới 2 cột, từ `sm` là 3 cột. Phong cách đang dùng nằm ở `projects.writingStyle` (`kolId`, `savedStyleId`, `discovered`, `source`) và được sửa bằng `PATCH /api/projects/[projectId]/style`, không ghi đè `contentOptions`. Mở dự án thì khôi phục phong cách đó. Dự án chưa có phong cách mới tự khớp một lần rồi lưu `source: auto`, trừ KOL trên brief Nucleus. Bỏ chọn lưu object rỗng để không tự khớp lại. Lần đầu sau khi cập nhật, phong cách thủ công đang chọn được gắn vào dự án đang mở.
- Collection `styles` có index `(userId, updatedAt)` phục vụ danh sách thư viện theo tài khoản.
- Model (gộp theo nhà cung cấp), ngôn ngữ, giọng điệu, độ dài và nút Góc viết (góc viết, mức sáng tạo) nằm ngay bên trái nút gửi, tự xuống dòng khi hẹp; API key được quản lý tại `/settings` thay vì aside tuỳ chọn.
- Selector giọng điệu có 15 phong cách từ tự nhiên/chuyên nghiệp tới thuyết phục, phân tích, sang trọng và gợi tranh luận.
- Logo trong sidebar và màn hình xác thực dùng cùng asset `/icon.png` với favicon để giữ nhận diện nhất quán.
- Tùy chọn nội dung gồm từ khoá, rule, tài liệu, ngôn ngữ, giọng điệu, độ dài và hướng dẫn thêm được autosave riêng vào document project qua `PATCH /api/projects/[projectId]/options`; thay đổi không làm project nhảy thứ tự.
- Composer được remount theo project id để luôn nạp đúng bộ tuỳ chọn đã lưu khi chuyển dự án.
- Provider/model được ghi ngay vào Zustand persist khi thay đổi trong composer, nên giữ nguyên khi chuyển giữa các route/tab mà không cần gửi bài trước.
- Biến `SORSA_API_KEY` dùng thứ tự ưu tiên env của Next.js; `.env.local` không được khai báo key rỗng vì sẽ ghi đè giá trị hợp lệ trong `.env`.
- Xoá project đồng thời xoá các generation thuộc project đó.
- API lịch sử trả tối đa 200 bản ghi mới nhất theo thứ tự thời gian tăng dần để hiển thị như hội thoại.
- Next.js và eslint-config-next được nâng lên 16.3.5 để loại bỏ cảnh báo bảo mật production đã biết ở phiên bản cũ.
- `next-env.d.ts` do Next.js tự sinh, vẫn nằm trong `tsconfig.json` để nạp type nhưng bị loại khỏi Git qua `.gitignore` theo khuyến nghị của Next.js.
- `next.config.mjs` không khai báo `images.remotePatterns`: `next/image` chỉ dùng cho ảnh nội bộ. Không thêm tên miền ngoài (nhất là wildcard S3), vì `/_next/image` là endpoint công khai và sẽ tải, giải mã ảnh của bất kỳ ai.
- Tab Nucleus render banner/thumbnail bằng `<img>` trực tiếp (có `referrerPolicy=no-referrer`) vì S3 thường chặn Next image optimizer.
- Logo chính thức của Nucleus được lưu tại `/nucleus-logo.png`, dùng cho icon tab Nucleus ở sidebar và phần header danh sách chiến dịch.
- Trang chi tiết Nucleus định vị avatar thumbnail bằng `relative z-10 -mt-8` và `shrink-0 bg-white` để thumbnail không bị banner `position: relative` đè lớp hiển thị.
- Ảnh Nucleus lỗi hoặc thiếu thì dùng `/nucleus-fallback.svg`; ảnh trong HTML chi tiết cũng được gắn fallback khi `error`.
- Trang chi tiết Nucleus cho phép tạo dự án mới hoặc chọn dự án có sẵn, rồi ghi brief vào `documents`, `rules` từ `project_details[0]`, và `keywords` từ username X qua `PATCH /api/projects/[projectId]/options`.
- Dự án có marker `--- Nucleus:` trong tài liệu không tự gắn phong cách KOL khi mở: bỏ KOL dựng sẵn, discovered style và style đã lưu `category: kol`. Phong cách bài viết hoặc dự án vẫn được khớp nếu token trùng. Nút “Tạo dự án và dùng brief” xoá các lựa chọn KOL đó trước khi vào dự án mới.
- `project_details` được gom thành accordion thu gọn; sanitize HTML vẫn giữ `https` images, link, list và table, loại `data:` image và script.

## Known Observations

- Component cũ `ContentWriterUI.tsx` và i18n cũ vẫn còn trong repo để tham chiếu nhưng không còn là entrypoint đang chạy.
- Một số chuỗi đa ngôn ngữ cũ trong component/i18n legacy vẫn có mojibake; chưa sửa vì nằm ngoài phạm vi feature này.
