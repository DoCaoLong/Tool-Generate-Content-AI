# CHANGE_MEMORY

## 2026-12-28

- API key AI, nhà cung cấp và model đang chọn được lưu theo tài khoản (`users.aiSettings`) thay vì trên trình duyệt. Key mã hoá AES-256-GCM trước khi ghi. Route mới `GET`/`PUT /api/auth/ai-settings`. Trước đó key mất khi đổi máy, đổi trình duyệt, hoặc khi localStorage đầy.
- Key cũ trên trình duyệt được chuyển lên tài khoản ở lần mở app đầu tiên rồi xoá khỏi trình duyệt (`legacyApiKeys` trong `app-store`, version 2). Tài khoản đã có key của nhà cung cấp đó thì giữ key của tài khoản.
- "Kiểm tra API" thành công thì lưu luôn (trước đó chỉ kiểm tra, rời trang là mất key). Trang Cài đặt nhắc khi key đang gõ chưa được lưu và báo lỗi khi lưu hoặc tải không được.
- Đăng nhập tài khoản khác trong cùng tab thì bỏ key và dữ liệu đã tải của tài khoản trước (`startAccount`).

## 2026-12-25

- Bảo mật: nâng Next.js 16.3.5 → 16.5.3, sharp 0.35.4 → 0.35.6, driver MongoDB 7.6.0 → 7.10.1 (lỗ hổng chạy mã từ xa qua bộ xử lý ảnh, GHSA-2464-fhr4-w9xw). Bỏ `images.remotePatterns` cho S3 vì `next/image` chỉ dùng cho ảnh nội bộ. `npm audit` còn báo zod và i18next, cần nâng bản lớn nên chưa làm.
- Bài AI đã viết xong không bị mất khi lưu lịch sử lỗi: giữ ở trình duyệt (`src/lib/unsaved-store.ts`), hiện trong khung chat với nút Lưu lại, Sao chép, Bỏ, và tự lưu lại khi mở lại trang. Trước khi gọi AI, client kiểm tra phiên đăng nhập và kiểm tra độ dài bằng `src/lib/generation-schema.ts`, dùng chung với server.
- Bản nháp ở ô nhập được giữ theo dự án và chế độ (`src/lib/drafts.ts`, localStorage), không mất khi đổi tab Viết mới/Viết lại, sang trang khác hoặc tải lại.
- Giới hạn token mỗi bài tăng từ 2.048 lên 8.192. Bài bị cắt vì hết token có cảnh báo và lưu cờ `truncated` trên generation. Lỗi gọi AI hiển thị tiếng Việt.
- Mỗi nhà cung cấp AI lưu một API key riêng (`apiKeys` trong `app-store`, version 1). Key chung của bản cũ được chuyển sang nhà cung cấp đoán theo tiền tố key.
- Dưới 1280px bảng Tuỳ chọn nội dung là ngăn kéo, mặc định đóng, bấm ra ngoài để đóng. Từ 1280px vẫn mở sẵn bên cạnh.
- Composer: gộp chọn nhà cung cấp và model thành một ô, đưa Góc viết và Mức sáng tạo vào một nút, không còn cắt chữ. Header hiện tiêu đề trang trên điện thoại (trừ trang dự án).
- Chế độ Viết lại: dán bài gốc thẳng vào ô nhập chính, bỏ trường "Nội dung cần viết lại" ở bảng tuỳ chọn. Lời dặn thêm dùng trường "Hướng dẫn thêm". Chỉ bắt buộc bài gốc (tối đa 30.000 ký tự), không cần chủ đề, rule hay phong cách. Lịch sử hiện bài gốc trong bong bóng người dùng.
- Prompt viết lại luôn giao việc viết lại `source_material`, kể cả khi không có chủ đề (trước đó thiếu chủ đề thì prompt chuyển sang viết từ rule và tài liệu, ảnh hưởng cả "Viết từ bài mới nhất").
- Nút "Viết lại bài này" ở Radar không còn tự mở bảng tuỳ chọn.

## 2026-12-06

- `/api/discover`: nhà cung cấp trả 5xx (ví dụ TwitterAPIs `503 no_capacity`, "Read capacity is temporarily unavailable", `retry_after_seconds: 30`) hoặc không kết nối được thì cũng tự thử nhà cung cấp còn lại khi đã có key (trước đó chỉ lỗi giới hạn mới chuyển). TwitterAPIs yêu cầu chờ hơn 5 giây thì không thử lại cục bộ nữa; phản hồi lỗi kèm header `Retry-After` và thông báo tiếng Việt chung, không nêu tên nhà cung cấp.
- `/api/discover` ghi log phía server (`console.error`, xem bằng `pm2 logs`) khi không có key hoặc khi nhà cung cấp lỗi, kèm tên nhà cung cấp, mã HTTP và 200 ký tự đầu nội dung họ trả (không ghi key). `TwitterApisHttpError` giữ thêm `detail` cho việc này.
- Đổi thứ tự ưu tiên key đọc bài X: key nhập ở Admin được dùng trước, `SORSA_API_KEY` và `TWITTERAPIS_API_KEY` trong `.env` chỉ là dự phòng (trước đó `.env` ghi đè Admin, nên key mới nhập ở Admin bị bỏ qua khi `.env` còn key cũ). Sửa ở `src/lib/x-provider.ts` và `src/lib/sorsa-key.ts`, nhãn ở trang Admin và README cập nhật theo.
- `/api/discover`: khi nhà cung cấp chính (Sorsa hoặc TwitterAPIs) trả lỗi giới hạn (429, 402, 403 hoặc thông báo có "limit"/"quota") thì tự thử nhà cung cấp còn lại nếu đã cấu hình key. Nếu cả hai đều hết hạn mức, người dùng thấy thông báo tiếng Việt "Dịch vụ lấy bài viết đang quá tải hoặc đã hết hạn mức…" thay vì nguyên văn "Request limit exceeded".

## 2026-12-01

- Badge "Tuần này x/N" ở composer không còn bắt buộc dự án phải gắn Nucleus bằng "Đưa brief vào dự án": nếu tài liệu không có dấu `--- Nucleus: slug ---` thì ghép theo tên dự án với tên chiến dịch đang mở (trùng hoặc bắt đầu bằng nhau, `matchNucleusCampaign` trong `src/lib/post-limit.ts`). `GET /api/nucleus/projects/weekly-limits` trả thêm `campaigns` (id, slug, tên, giới hạn) để ghép.
- Danh sách Nucleus (Chiến dịch InfoFi): tab "Đang mở" đứng đầu và là mặc định. Dạng bảng thêm cột "Post/tuần" và hiện giá trị thưởng (ví dụ "$70,000 · Token Airdrop") dưới tên chiến dịch. Dạng lưới thêm chip "N post/tuần". Số post/tuần chỉ có cho chiến dịch đang mở, lấy từ `GET /api/nucleus/projects/weekly-limits` (đọc chi tiết từng chiến dịch đang mở, 3 luồng song song, cache bộ nhớ server 30 phút, gộp yêu cầu đồng thời) và tải sau danh sách nên danh sách hiện ngay, cột hiện "…" rồi mới có số.
- Composer: badge "Tuần này x/N" nằm cuối hàng chip (sau chip từ khoá) cho dự án có marker `--- Nucleus: slug ---` trong tài liệu và chiến dịch có ghi giới hạn bài mỗi tuần (lấy từ chi tiết Nucleus qua cache TanStack). Số bài là số lần viết của dự án từ 07:00 thứ Hai giờ Việt Nam (00:00 UTC), tự về 0 sang tuần mới. Màu: xanh khi còn bài, vàng khi vừa đủ N/N, đỏ khi vượt. Badge và thẻ tiến độ ở trang chiến dịch dùng chung bảng màu này (trước đó đỏ từ khi đủ N/N).
- Chi tiết chiến dịch Nucleus: dọn markdown thô lọt vào HTML ("## Tiêu đề", "- gạch đầu dòng", "**chữ đậm**", "---") bằng `cleanMarkdownLeaks` trong `src/lib/nucleus.ts`, áp dụng sau `sanitizeNucleusHtml` cho mọi mục. Tiêu đề thành `<h3>`, gạch đầu dòng thành "•", `**x**` thành chữ đậm.
- Trang chi tiết Nucleus: đọc giới hạn bài mỗi tuần từ nội dung chiến dịch (mẫu "N posts/tweets per week", kể cả "per campaign week" và "1 original post per campaign week"; ưu tiên mục Scoring Logic) và hiện badge ngay trên dòng tiêu đề mục đó. Chiến dịch đã có dự án viết bài thì badge là "Đã viết X/N bài tuần này" (xanh, vàng khi còn 1 bài, đỏ khi đủ) và có thẻ "Bài viết tuần này" với thanh tiến độ cùng nút Viết bài. Số bài là số lần viết (generation) của dự án từ đầu tuần; tuần bắt đầu thứ Hai 07:00 giờ Việt Nam (00:00 UTC), logic ở `src/lib/post-limit.ts`, giao diện ở `src/components/NucleusPostProgress.tsx`.
- Composer: thu gọn hàng chọn provider, model, ngôn ngữ, giọng điệu, độ dài, góc viết, mức sáng tạo và nút tạo nội dung về một hàng (ô cao 8, chữ 11px, độ rộng co lại được).

## 2026-11-30

- Làm bài đa dạng hơn theo góp ý khách ("đúng một form", "không sáng tạo"): prompt chỉ đưa tối đa 5 bài mẫu chọn ngẫu nhiên mỗi lần, thêm rule không dùng một khuôn cố định, tự chọn ngẫu nhiên một góc viết (hoặc theo ô Góc viết), thêm ô Mức sáng tạo (Bám sát, Cân bằng, Sáng tạo hơn), và đưa 3 mở bài gần nhất của dự án vào prompt để tránh lặp. Hai ô mới nằm ở thanh công cụ composer và không lưu theo dự án.
- "Viết từ bài mới nhất": tài khoản chưa có bài thì không báo lỗi nữa mà viết mới từ rule, tài liệu và phong cách đã chọn, kèm ghi chú dưới ô chat.

## 2026-11-13

- "Viết từ bài mới nhất" nay gọi `/api/discover` với `username` = @mention đã nhập (`from:username`, bỏ reply và retweet, `order: latest`) để lấy bài mới nhất do chính tài khoản đó đăng, thay vì tìm bài nhắc tới @mention. @mention phải là username X hợp lệ (tối đa 15 ký tự chữ, số, gạch dưới), không còn nhận tên dự án nhiều chữ.
- Prompt builder (`writing_rules`) thêm 3 rule cho mọi bài viết: không dùng ký tự gạch dài —, không mở bài bằng @mention, và chỉ dùng văn bản thuần, không bôi đậm hay nhấn mạnh bằng `**text**`.
- "Viết từ bài mới nhất" nay lấy bài theo @mention nhập ở Tuỳ chọn nội dung (`contentOptions.latestMention`, lưu theo dự án), không còn suy ra từ @ của phong cách. Chip chỉ hiện khi đã điền @mention và đang ở chế độ Viết mới (mọi phong cách); xoá @mention thì chip ẩn và gửi bình thường.
- Radar ở tab Khám phá: mỗi bài có nút "Viết lại bài này". Bấm thì chuyển sang `/projects/{id}/rewrite` của dự án chứa bài đó, mở panel tuỳ chọn và điền sẵn nội dung bài vào ô "Nội dung cần viết lại" (qua `pendingRewrite` trong `app-store`, không lưu vào localStorage).
- Mục Phong cách ở sidebar luôn hiện nhãn "Phong cách", không đổi sang tên phong cách đang chọn. Nút bỏ phong cách (X) vẫn hiện khi đang có phong cách được chọn.
- Thêm bot Telegram báo campaign Nucleus mới: worker `scripts/nucleus-telegram-worker.mjs` và app PM2 `nucleus-telegram`, gửi vào một nhóm/kênh chung.
- Worker Telegram lưu snapshot mọi campaign Nucleus vào MongoDB `nucleus_campaigns` và so sánh mỗi lượt để báo campaign vừa ra mắt (thay cho collection `nucleus_notified`).
- Worker Telegram báo vào nhóm khi lấy dữ liệu Nucleus lỗi 3 lượt liên tiếp và báo lại khi hoạt động bình thường; chu kỳ kiểm tra mặc định đổi từ 10 xuống 1 phút.
- Worker Telegram trả lời `/start` và `/id` bằng chat id của chat (nhận tin qua `getUpdates`); chạy được cả khi chưa có `TELEGRAM_CHAT_ID`.

## 2026-11-12

- Chip "Viết từ bài mới nhất" nay hiện với mọi phong cách dự án, kể cả khi tên dự án không phải @handle hợp lệ (khi đó tìm theo cụm tên, `order: latest`). `/api/discover` áp dụng `order` cho cả nhánh tìm theo tên dự án.
- Bỏ dòng "Cá nhân hoá" ở đầu Thư viện phong cách. Đổi icon màu tím sang xanh lá: Khám phá và Phong cách ở sidebar, chip "Viết từ bài mới nhất", icon và nhãn loại trên thẻ phong cách.
- Bỏ tên "Sorsa" khỏi mọi thông báo và văn bản người dùng thấy (lỗi của `/api/discover`, mô tả bài mẫu ở Khám phá, huy hiệu cạnh nút Khám phá trong sidebar). Tên Sorsa chỉ còn ở trang Admin (chọn nhà cung cấp và nhập API key), tên biến, route và cờ `sorsaAccess`.
- Bỏ tiêu đề "Cài đặt" và "Hồ sơ" (kèm dòng "Tài khoản") trong nội dung trang vì header đã hiện tiêu đề.
- Thư viện phong cách: gọn form Tạo phong cách từ 3 tab xuống 2 lựa chọn dạng thẻ, "Tự mô tả" và "Phân tích từ X". Phân tích từ X dùng một form: username bắt buộc, dự án không bắt buộc (để trống thì lưu Phong cách KOL, có dự án thì lưu Phong cách bài viết). Các trường tên, mô tả, hướng dẫn chỉ hiện sau khi phân tích xong (hoặc ngay với Tự mô tả).
- Tab Khám phá: bỏ dòng "Sorsa · X discovery" và icon ở đầu mục tìm kiếm, giữ tiêu đề và mô tả.
- Thêm đổi tên hiển thị ở trang Hồ sơ và `PATCH /api/auth/profile` (2–60 ký tự). Tên nằm trong JWT phiên nên route cấp lại phiên; client cập nhật cache `me`.
- Nhãn gói trong menu tài khoản mặc định là "Free", chỉ hiện "Plus" khi tài khoản đã nhập access code đúng (`user.sorsaAccess`).
- Thư viện phong cách: thêm tab tạo "Của bạn" (mặc định) để tự mô tả văn phong mà không cần KOL hay dự án, và nhóm "Phong cách của bạn" trong danh sách. Lưu bằng `category: writing` không kèm username/projectName, nên không đổi API. Tab "Bài viết" nay chỉ dùng để phân tích bài của KOL về dự án (bắt buộc phân tích trước khi lưu); nhóm "Phong cách bài viết" chỉ chứa loại có username và dự án.
- Tạm ẩn mục "Nâng cấp gói" và "Cá nhân hoá" trong menu tài khoản (`ProfileMenu`), route `/settings#billing` và `/styles` vẫn còn.
- Thêm form đổi mật khẩu ở trang Hồ sơ và `POST /api/auth/change-password` (cần mật khẩu hiện tại, mật khẩu mới tối thiểu 8 ký tự và khác mật khẩu cũ, không tạo lại session).
- Thêm chip "Viết từ bài mới nhất" ở composer khi dự án đang dùng phong cách dự án (chế độ Viết mới). Khi bấm Gửi, app gọi `/api/discover` với @mention của dự án và `order: latest`, lấy bài đầu tiên làm nội dung nguồn rồi chạy chế độ Viết lại theo phong cách đã chọn. `/api/discover` nhận thêm `order` (`popular` mặc định, `latest`) cho nhánh mention.
- Lưu trạng thái chip "Viết từ bài mới nhất" theo từng dự án: thêm `writeFromLatest` (boolean, mặc định `false`) vào `contentOptions`, tự lưu cùng autosave tuỳ chọn qua `PATCH /api/projects/[projectId]/options`.

## 2026-10-19

- Phong cách đang dùng được lưu trên từng dự án. Qua lại giữa các dự án thì mỗi dự án mở lại đúng phong cách đã chọn, không phải chọn lại. Dự án chưa từng chọn vẫn tự khớp phong cách nếu tên hoặc @handle trùng, trừ phong cách KOL trên brief Nucleus. Bỏ phong cách thì dự án đó để trống.
- Radar ở tab Khám phá chỉ gọi API bài viết một lần cho mỗi dự án, rồi giữ đến 7 giờ sáng hôm sau theo giờ Việt Nam. Lần mở trước 7 giờ sáng không gọi thêm khi đúng 7 giờ cùng ngày.
- Popup Chọn phong cách trong ô chat xếp thẻ theo lưới, 2 cột trên điện thoại và 3 cột trên màn hình rộng.
- Phong cách dự án không lặp username trên tên. Tên hiện dự án một lần. @user chỉ hiện thêm khi khác dự án. Mỗi thẻ có avatar của user và avatar của dự án. Ảnh lấy từ bài đã chọn hoặc từ API ảnh đang dùng, gộp chung hạn mức ảnh. Không có ảnh thì dùng ảnh dự án trong studio nếu trùng tên, không thì hiện chữ cái.

## 2026-10-06

- Khám phá, Radar, ảnh KOL và Nucleus chỉ nhận request từ chính ứng dụng. Radar chỉ chạy cho dự án của tài khoản đó, mỗi câu tìm một lần trong 30 phút, không phân trang, tối đa 60 lần mỗi 10 phút và 240 lần mỗi ngày. Tìm bài tối đa 20 lần mỗi 10 phút và 80 lần mỗi ngày. Ảnh KOL còn thiếu tối đa 6 lần mỗi ngày. Nucleus tối đa 80 lần mỗi 10 phút.
- Admin `/admin/keys` chọn một API đọc bài trên X: Sorsa hoặc TwitterAPIs. Checkbox chỉ bật một nguồn. Key để trống thì giữ key cũ. Khám phá, Radar và ảnh KOL dùng nguồn đang chọn.
- Tab Nucleus có ô tìm theo tên, lọc Tất cả / Đang mở / Đã đóng, và sắp xếp bằng cách bấm cột Tên, Trạng thái, Bắt đầu (UTC), Kết thúc (UTC). Mặc định là danh sách: ảnh, tên, trạng thái, ngày UTC. Nút lưới vẫn mở dạng thẻ cũ.

## 2026-10-02

- Ảnh KOL lấy từ Sorsa (`pbs.twimg.com`), không còn gọi unavatar.io. KOL dựng sẵn và `/admin/prompts` dùng link đó. Ảnh tải lên vẫn được giữ. Phong cách KOL đã lưu nhận `avatarUrl` khi phân tích; lần mở thư viện sau điền ảnh còn thiếu.
- Access code không còn lưu trên trình duyệt. Mã đúng được ghi nhận trên tài khoản, tài khoản khác phải nhập lại.
- Tên dự án trên thẻ bài nằm ngay dưới username, một dòng, dài thì có dấu `...`.
- Bài tìm ở tab Khám phá xếp 3 cột như Radar. Thẻ bài hiện khoảng 280 ký tự đầu, nút Xem thêm mở hết bài.
- Phong cách KOL và KOL dựng sẵn hiện ảnh đại diện lấy từ Sorsa. Ảnh lỗi thì vẫn hiện chữ cái.
- Radar ở tab Khám phá chỉ hiện 30 bài, ưu tiên lượt xem rồi bình luận.
- Form đăng nhập có Quên mật khẩu. Email gửi qua Resend, liên kết dùng một lần trong 30 phút, rồi đặt mật khẩu mới ở `/reset-password`. Email chưa có tài khoản nhận cùng một câu thông báo.
- Gửi thư quên mật khẩu dùng cùng cách với view.longdc.click: `EMAIL_FROM=noreply@longdc.click` và gọi Resend bằng HTTPS. Lỗi từ Resend hiện thẳng trên form.
- Thư đặt lại mật khẩu giữ bố cục Flix nhưng chỉ dùng trắng và đen: thẻ trắng, chữ đen, nút đen. Link ghi hiệu lực 30 phút.
- Đổi mật khẩu xong thì đăng nhập luôn và mở `/projects`.
- Hai nút ở chân mọi popup nằm cùng một hàng, cách nhau 6px. Popup phong cách và xem trước KOL cũng dùng khoảng cách đó.
- Tab Khám phá đưa bài vừa tìm lên trên Radar. Bài tìm và Radar dùng chung `TweetCard`, có avatar và ảnh.
- Phong cách chọn tay giữ nguyên khi mở dự án mới. Chỉ tự áp phong cách khi phong cách đó khớp dự án và người dùng chưa chọn tay.
- Ô chat có nút Chọn phong cách khi chưa có style, mở popup các phong cách đã lưu và KOL dựng sẵn.

## 2026-10-01

- Chữ Radar không có dấu cách được xuống dòng, không đẩy rộng cột.
- Bấm một bài Radar mở bài đó trên X. Bấm avatar hoặc tên mở trang cá nhân của người đăng.
- Radar xếp bài theo kiểu masonry và chỉ có một chỗ đang tải. Bài nhiều lượt xem, rồi nhiều bình luận, hiện trước.
- Radar giữ bài đã tải trong trình duyệt. Tải lại trang Khám phá vẫn hiện các bài đó, không gọi lại Sorsa nếu chưa quá 30 phút.
- Radar lấy bài của tất cả dự án trong Dự án của bạn, mỗi dự án một nhóm. Không còn chỉ hiện dự án đang chọn.
- Radar hiện avatar người đăng và ảnh đầy đủ trong bài. Ảnh lấy từ Sorsa, không cắt khung.
- Access code của Sorsa chỉ nhập một lần. Mã được lưu trên trình duyệt và dùng chung cho tìm bài, phân tích phong cách và cập nhật bài mẫu. Radar hiện ngay, không hỏi mã.
- Tab Khám phá có mục Radar dưới ô tìm. Radar lấy bài mới của mọi dự án trong Dự án của bạn, gọi Sorsa một lần khi mở tab, và chỉ gọi lại sau 30 phút.
- Popup phong cách dự án có nút xem bài mẫu và nút cập nhật bài mới. Mẫu mới được ghép vào danh sách và giữ tối đa 20 bài.
- Thanh cuộn mục Dự án của bạn trong menu trái là vạch trắng, không có nền track.
- Form đăng nhập và đăng ký có icon hiện hoặc ẩn mật khẩu.
- Ảnh phong cách KOL và dự án hiện 2 chữ cái của tên, không còn dấu @. Thẻ đang chọn có viền đậm. Popup chi tiết giữ header và footer, chỉ cuộn nội dung. Hai nút footer và icon với chữ trên nút được kéo gần lại.
- Lời gọi Sorsa trong Khám phá theo tài liệu API v3: bài viết đọc `full_text`, bỏ retweet có `retweeted_status`, mentions gửi handle không có `@`, lỗi chỉ lấy `message`, và thử lại khi 429 hoặc 5xx.
- Tab Phong cách bài viết khi tạo mới thêm username KOL và username dự án. Phân tích gọi Sorsa lấy bài của KOL về dự án đó, rồi điền văn phong. Bài viết không hiện ra. Để trống hai ô thì vẫn tự mô tả như trước.
- Tạo dự án từ brief Nucleus không gắn phong cách KOL mặc định. Mở dự án đã có marker Nucleus cũng bỏ KOL dựng sẵn và style `category: kol`. Phong cách bài viết hoặc dự án vẫn tự khớp.
- Ô tạo bài xoá text ngay khi gửi. Câu vừa gửi hiện ở khung xem như một lượt chat, sau đó là nội dung AI. Gửi khi ô trống dùng rule và tài liệu, đồng thời bám style nếu đang chọn. Không có style, rule và tài liệu thì báo vui lòng nhập chủ đề hoặc ý tưởng.
- Thư viện `/styles` tách phong cách đã lưu thành Phong cách KOL, Phong cách bài viết và Phong cách dự án. Tạo từ username X lưu `category: kol`. Tự mô tả giọng viết lưu `category: writing`. Lưu từ Khám phá lưu `category: project`.
- Tab Phong cách trên sidebar hiện nút X khi đang chọn một phong cách để bỏ chọn ngay, không cần mở thư viện.
- Sửa upload ảnh prompt dựng sẵn: ô chọn file phủ kín vùng thả (không dùng `sr-only`), nhận file kể cả khi MIME trống hoặc không phải `instanceof File`, lưu vào `data/uploads/prompts` và trả ảnh qua `GET /uploads/prompts/[file]`.
- Sửa và thêm prompt dựng sẵn mở trong popup, không còn form đẩy danh sách xuống phía dưới.
- Tab admin đổi URL thành `/admin/user`, `/admin/prompts`, `/admin/keys`. Tải lại trang giữ đúng tab. `/admin` chuyển về `/admin/user`.

## 2026-09-22

- Form tạo phong cách trên `/styles` thêm ô username. Sau access code, Sorsa lấy bài `from:username`, AI (provider, model và API key đã lưu trên client) phân tích tối đa 12 bài thành tên, mô tả và hướng dẫn. Lưu `kind: discovered` kèm tối đa 20 bài mẫu.
- Thư viện và hộp chi tiết chỉ hiện tên phong cách và hướng dẫn văn phong. Không hiện nội dung bài Sorsa.
- Phong cách đã lưu sửa được tên, mô tả và hướng dẫn qua `PATCH /api/styles/[styleId]`. Nút bút chì trên thẻ và nút Sửa trong hộp chi tiết. KOL dựng sẵn không sửa tại đây.

## 2026-09-21

- Bỏ tracking `next-env.d.ts` và thêm file này vào `.gitignore` theo khuyến nghị của Next.js 16.3.5; file tiếp tục được Next.js tự sinh khi dev/build/typegen.

## 2026-09-20

- Thay icon Atom bằng logo chính thức của Nucleus (`/nucleus-logo.png`) ở tab Nucleus trong sidebar và header/trạng thái trống trang Nucleus.
- Sửa lỗi avatar dự án bị banner đè ở trang chi tiết Nucleus: gán `relative z-10` cùng `shrink-0` và `bg-white` cho khối avatar thumbnail để nổi trên banner.
- Cải thiện UI header chi tiết dự án Nucleus: định vị avatar nổi bật trên mép banner, đưa tiêu đề và mô tả xuống hoàn toàn dưới nền thẻ trắng để khắc phục triệt để lỗi chữ đè lên ảnh banner; tăng kích thước và viền ring cho avatar; bổ sung chấm chỉ báo pulse cho badge trạng thái; tăng độ tương phản và khoảng cách dòng cho mô tả, hỗ trợ bố cục responsive trên desktop và mobile.
- Bỏ section giới thiệu card trắng ("Dự án đang chạy trên Nucleus") ở danh sách dự án Nucleus để giao diện gọn gàng, hiển thị ngay tiêu đề "Chiến dịch InfoFi" và lưới danh sách dự án.
- Đổi giao diện nút chuyển chế độ Viết mới / Viết lại từ tone đen nặng sang tone sáng: vỏ bọc nền xám nhạt có viền mềm mại, nút đang chọn đổi sang màu trắng nổi bật với bóng đổ nhẹ và chữ xám đậm tương phản tự nhiên với header.
- Bỏ viền active ở tab Phong cách; thư viện chỉ còn icon check khi chọn. Cài đặt gọn hơn, thêm nút Kiểm tra API, bỏ mô tả lưu key trên trình duyệt.
- Thêm portal xem chi tiết phong cách và `ConfirmDialog` thay `window.confirm` khi xoá phong cách/dự án.
- Aside desktop có thể thu gọn còn hàng icon; trạng thái được persist.
- Đăng ký tài khoản phải nhập access code (`REGISTER_ACCESS_CODE`) qua portal trước khi hiện form tạo tài khoản.
- Thêm `PORT` trong env (mặc định 3004) và `deploy.sh` để build/chạy production trên server bằng PM2.
- Login/register/admin dùng Cloudflare Turnstile. Trang `/admin` (user/pass trong env) quản lý user, API key hệ thống và style prompt.
- Access code chuyển từ đăng ký sang tab Khám phá: bấm Tìm bài viết thì mở portal, API `/api/discover` kiểm tra lại mã.
- Thêm `src/middleware.ts` xác thực JWT trên API (user/admin) trước khi vào route handler.

- Tab Khám phá chỉ bắt buộc một trong hai: username tác giả hoặc tên dự án. Tìm theo @handle dự án dùng `POST /v3/mentions` sắp theo bài nhiều bình luận nhất.
- Gọi Sorsa bằng HTTPS IPv4, timeout 45s; nếu `/mentions` lỗi thì fallback `search-tweets`. Form bỏ chữ “một trong hai”, placeholder dự án là `@PlayOnMint`.

- Sửa ảnh Nucleus: `next.config.mjs` nhận host S3 `prod-nucleus-project-thumbnail.s3.us-east-2.amazonaws.com` và wildcard `*.s3.us-east-2.amazonaws.com`; UI dùng `<img>` trực tiếp để không phụ thuộc image optimizer.
- Khi banner/thumbnail/ảnh chi tiết Nucleus lỗi (S3 chặn), hiển thị ảnh mặc định `/nucleus-fallback.svg`.
- Cache Nucleus bằng TanStack Query: stale 5 phút, giữ 30 phút, prefetch list khi hover sidebar và prefetch chi tiết khi hover card.
- Chi tiết Nucleus dùng `slug`, nếu slug trống thì dùng `id` (API Nucleus nhận cả hai).
- `project_details` trên trang chi tiết Nucleus hiển thị đủ mọi mục dạng accordion thu gọn, có mở/thu tất cả; HTML giữ ảnh `https` và bảng.
- Thêm nút `Dùng làm brief` trên trang chi tiết Nucleus: chọn tạo dự án mới hoặc dự án có sẵn, ghi brief vào tài liệu tham khảo, rule bắt buộc lấy `project_details[0]`, từ khóa gắn username X.
- Thêm tab `Nucleus` trong sidebar để xem các chiến dịch InfoFi đang có trên Nucleus.
- Thêm route `/nucleus` và `/nucleus/[slug]`; danh sách dùng `GET https://api.nucleus.codes/v1/projects/` còn chi tiết nối slug vào cùng API.
- Proxy Nucleus qua `/api/nucleus/projects` với phân trang skip/limit, sanitize HTML, và bỏ payload `users_signed_up_details`.
- Dự án không có slug vẫn hiện trên danh sách nhưng không mở được trang chi tiết.

## 2026-09-19

- Thêm backend Next.js Route Handlers dùng MongoDB cho users, projects và generation history.
- Thêm đăng ký, đăng nhập, đăng xuất và current-user endpoint.
- Thêm JWT session trong cookie `httpOnly`; password được hash bằng bcryptjs.
- Thêm kiểm tra quyền sở hữu dự án ở toàn bộ API project và generation.
- Thêm TanStack Query cho server state, Zustand cho UI/preference state và React Hook Form + Zod cho form.
- Thay entrypoint bằng Content Studio có giao diện ba vùng lấy cảm hứng từ ChatGPT: sidebar dự án, lịch sử hội thoại, bảng tuỳ chọn.
- Khi provider tạo content thành công, lưu input, tuỳ chọn, output và thời gian vào project hiện tại.
- Thêm `.env.example` và cập nhật README cho MongoDB/auth setup.
- Cập nhật metadata và global style theo giao diện mới.
- Xác minh `npm run build` thành công.
- Nâng Next.js và eslint-config-next lên 16.3.5; kiểm tra `npm audit --omit=dev` không còn lỗ hổng production.
- Chuyển script lint từ `next lint` đã bị loại bỏ sang ESLint flat config.
- Thêm segmented tabs `Viết mới` / `Viết lại` ở giữa header workspace theo hướng giao diện ChatGPT.
- Lưu mode vào generation history; chế độ viết lại bắt buộc nội dung nguồn và dùng prompt riêng.
- Thêm `.env.local` cho môi trường local với MongoDB tại `127.0.0.1:27017` để xử lý lỗi thiếu `MONGODB_URI`.
- Thêm mục `Phong cách KOL` dưới nút `Dự án mới`, dialog tìm kiếm/chọn style và thao tác bỏ chọn nhanh.
- Inject style KOL đã chọn vào prompt, hiển thị KOL cạnh composer và lưu snapshot style trong generation history.
- Thêm tab `Khám phá` dùng Sorsa API để tìm bài công khai theo username tác giả và tên/@username dự án.
- Thêm phân trang cursor, chọn tối đa 8 bài mẫu và áp dụng style học từ các bài đã chọn vào composer.
- Giữ `SORSA_API_KEY` hoàn toàn phía server và thêm xử lý lỗi auth, quota, rate limit, timeout của Sorsa.
- Thêm MongoDB style library với API tạo, đọc và xoá có kiểm tra quyền sở hữu.
- Khi chọn bài Sorsa, hệ thống lưu thành phong cách `discovered` rồi tự động chọn trong composer.
- Thêm form tạo phong cách riêng bằng React Hook Form với hướng dẫn văn phong và bài mẫu tuỳ chọn.
- Nâng dialog phong cách thành thư viện gồm `Phong cách của bạn` và `KOL dựng sẵn`.
- Chuyển thư viện phong cách từ modal thành page `/styles` đầy đủ.
- Tách Projects, Discover, Styles, Settings, Profile và Help thành các route riêng.
- Tách `Viết mới` và `Viết lại` thành route `/projects/[id]/new` và `/projects/[id]/rewrite` để giữ trạng thái sau reload.
- Chuyển provider/model xuống cạnh nút gửi và chuyển API key lên đầu page `/settings`.
- Thêm profile popover cuối sidebar theo mẫu menu tài khoản, liên kết tới cá nhân hoá, hồ sơ, cài đặt, trợ giúp và đăng xuất.
- Sửa lỗi Sorsa không nhận key bằng cách bỏ khai báo `SORSA_API_KEY` rỗng trong `.env.local`, cho phép dùng giá trị đã cấu hình trong `.env`.
- Chuyển các lựa chọn ngôn ngữ, giọng điệu và độ dài xuống thanh điều khiển cạnh nút gửi; loại bỏ bản trùng trong bảng tuỳ chọn bên phải.
- Lưu provider/model vào Zustand ngay khi chọn trong composer để không trở về model mặc định khi chuyển route.
- Cho phép bỏ trống tên dự án trong Khám phá; lúc này Sorsa lấy các bài gần nhất của username và style lưu lại dùng nhãn `Bài viết gần đây`.
- Bỏ icon hội thoại trước tên dự án trong sidebar và thêm thao tác đổi tên dự án có validation, cập nhật MongoDB qua API hiện có.
- Thêm ô `Rule bắt buộc` và `Tài liệu tham khảo` trong bảng tuỳ chọn; nối cả hai vào prompt và lưu snapshot cùng generation trong MongoDB.
- Chỉ hiển thị nội dung nguồn ở chế độ Viết lại và xoá giá trị nguồn khi chuyển về Viết mới để tránh đưa dữ liệu ẩn vào prompt.
- Hiển thị từ khoá bắt buộc thành chip cạnh chip phong cách trong composer, tối đa sáu chip và một chỉ báo số lượng còn lại.
- Đổi nội dung chip từ khoá từ ký hiệu `#` sang nhãn `Từ khóa: ...` và chuẩn hoá các mục sidebar về chiều cao 44px, icon đầu dòng 16px, khoảng cách đồng nhất.
- Dùng icon thư mục cho dự án và rút mục Phong cách về một dòng để danh sách sidebar thẳng hàng.
- Thêm native select có ChevronDown riêng cho composer và Settings, thay mũi tên mặc định của trình duyệt.
- Thêm provider Anthropic, xAI và OpenRouter cùng model tương ứng; gom danh sách provider/model vào module dùng chung.
- Thêm API lưu tuỳ chọn nội dung theo từng project trong MongoDB và cơ chế autosave debounce 600ms, có trạng thái lưu trên UI.
- Chuyển font toàn ứng dụng sang Inter bằng `next/font`, có subset tiếng Việt.
- Mở rộng giọng điệu dựng sẵn từ 5 lên 15 lựa chọn.
- Thay icon lấp lánh ở logo sidebar và màn hình xác thực bằng chính favicon `icon.png`.

## 2026-07-15

- Tạo AGENTS.md và các tài liệu memory/backlog ban đầu.
- Hoàn thiện prompt builder client-side, theme, KOL selector và provider OpenAI/Gemini/DeepSeek.
- Thêm các script PM2 và deploy theo workflow hiện có.
- Điều chỉnh tham số request cho dòng model OpenAI mới.
