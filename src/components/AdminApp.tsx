"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, KeyRound, LogOut, Pencil, Plus, Sparkles, Trash2, Unlock, Users } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import TurnstileWidget from "@/components/TurnstileWidget";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { XProviderId } from "@/lib/api-keys";
import { apiRequest, ApiError } from "@/lib/http";
import PromptAvatar from "@/components/PromptAvatar";
import { kolAvatarSrc } from "@/lib/kol-styles";

type Tab = "users" | "keys" | "prompts";
interface AdminUser { id: string; name: string; email: string; disabled: boolean; createdAt: string | null }
interface PromptStyle {
  id: string;
  sourceId?: string | null;
  name: string;
  style: string;
  style_vi: string;
  content: string;
  profileImgUrl: string;
  isActive: boolean;
  origin?: "file" | "db";
}

export default function AdminApp() {
  const me = useQuery({ queryKey: ["admin-me"], queryFn: () => apiRequest<{ ok: true }>("/api/admin/me"), retry: false });
  if (me.isLoading) return <div className="grid min-h-screen place-items-center bg-[#f7f7f4]"><Sparkles className="h-7 w-7 animate-pulse text-emerald-600" /></div>;
  if (me.error instanceof ApiError && me.error.status === 401) return <AdminLogin />;
  if (me.error) return <div className="grid min-h-screen place-items-center px-6 text-sm text-red-600">{me.error.message}</div>;
  return <AdminDashboard />;
}

function AdminLogin() {
  const queryClient = useQueryClient();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);
  const login = useMutation({
    mutationFn: () => apiRequest<{ ok: true }>("/api/admin/login", { method: "POST", body: JSON.stringify({ username, password, turnstileToken }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-me"] }),
    onSettled: () => { setTurnstileToken(""); setTurnstileReset((value) => value + 1); },
  });

  return (
    <main className="grid min-h-screen place-items-center bg-[#f7f7f4] px-6">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <Image src="/icon.png" alt="Content Studio" width={40} height={40} className="h-10 w-10 rounded-xl object-cover" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">Admin</p>
            <h1 className="text-xl font-semibold">Đăng nhập quản trị</h1>
          </div>
        </div>
        <form className="mt-6 space-y-4" onSubmit={(event) => { event.preventDefault(); login.mutate(); }}>
          <label className="block text-sm font-medium">Tài khoản<Input className="mt-2 h-12 rounded-xl" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" /></label>
          <label className="block text-sm font-medium">Mật khẩu<Input className="mt-2 h-12 rounded-xl" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" /></label>
          <TurnstileWidget onToken={setTurnstileToken} resetKey={turnstileReset} />
          {login.error && <p className="text-sm text-red-600">{login.error.message}</p>}
          <Button className="h-12 w-full rounded-xl bg-slate-950 text-white hover:bg-slate-800" disabled={login.isPending}>{login.isPending ? "Đang đăng nhập..." : "Đăng nhập"}</Button>
        </form>
      </div>
    </main>
  );
}

const adminTabs: { id: Tab; href: string; label: string; icon: typeof Users }[] = [
  { id: "users", href: "/admin/user", label: "Người dùng", icon: Users },
  { id: "prompts", href: "/admin/prompts", label: "Prompt dựng sẵn", icon: Sparkles },
  { id: "keys", href: "/admin/keys", label: "API key", icon: KeyRound },
];

function tabFromPath(pathname: string): Tab {
  return adminTabs.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))?.id || "users";
}

function AdminDashboard() {
  const pathname = usePathname();
  const tab = tabFromPath(pathname);
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: () => apiRequest<{ ok: true }>("/api/admin/logout", { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-me"] }),
  });
  const title = adminTabs.find((item) => item.id === tab)?.label || "Người dùng";

  return (
    <div className="min-h-screen bg-[#f7f7f4] text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-30 flex w-[240px] flex-col bg-[#171717] text-white">
        <div className="flex h-16 items-center gap-2.5 px-4 font-semibold">
          <Image src="/icon.png" alt="" width={32} height={32} className="h-8 w-8 rounded-lg object-cover" />
          Admin
        </div>
        <nav className="flex-1 space-y-1 px-3 py-2">
          {adminTabs.map((item) => <SideItem key={item.id} href={item.href} active={tab === item.id} icon={item.icon} label={item.label} />)}
        </nav>
        <div className="border-t border-white/10 p-3">
          <button type="button" className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm text-slate-300 hover:bg-white/5 hover:text-white" onClick={() => logout.mutate()}>
            <LogOut className="h-4 w-4" />Đăng xuất
          </button>
        </div>
      </aside>
      <div className="ml-[240px]">
        <header className="flex h-16 items-center border-b border-slate-200 bg-white px-6">
          <h1 className="text-sm font-semibold">{title}</h1>
        </header>
        <div className="p-6">
          {tab === "users" && <UsersTab />}
          {tab === "keys" && <KeysTab />}
          {tab === "prompts" && <PromptsTab />}
        </div>
      </div>
    </div>
  );
}

function SideItem({ href, active, icon: Icon, label }: { href: string; active: boolean; icon: typeof Users; label: string }) {
  return <Link href={href} aria-current={active ? "page" : undefined} className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm ${active ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white"}`}><Icon className="h-4 w-4 shrink-0" />{label}</Link>;
}

function UsersTab() {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<AdminUser | null>(null);
  const query = useQuery({ queryKey: ["admin-users"], queryFn: () => apiRequest<{ users: AdminUser[] }>("/api/admin/users") });
  const toggle = useMutation({
    mutationFn: (user: AdminUser) => apiRequest(`/api/admin/users/${user.id}`, { method: "PATCH", body: JSON.stringify({ disabled: !user.disabled }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-users"] }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/admin/users/${id}`, { method: "DELETE" }),
    onSuccess: () => { setPending(null); queryClient.invalidateQueries({ queryKey: ["admin-users"] }); },
  });

  return (
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold">Người dùng</h2><p className="mt-1 text-xs text-slate-500">{query.data?.users.length || 0} tài khoản</p></div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400"><tr><th className="px-5 py-3">Tên</th><th className="px-5 py-3">Email</th><th className="px-5 py-3">Trạng thái</th><th className="px-5 py-3">Ngày tạo</th><th className="px-5 py-3 text-right">Thao tác</th></tr></thead>
          <tbody>
            {(query.data?.users || []).map((user) => (
              <tr key={user.id} className="border-t border-slate-100">
                <td className="px-5 py-3 font-medium">{user.name}</td>
                <td className="px-5 py-3 text-slate-500">{user.email}</td>
                <td className="px-5 py-3">{user.disabled ? <span className="text-red-600">Khoá</span> : <span className="text-emerald-600">Hoạt động</span>}</td>
                <td className="px-5 py-3 text-slate-400">{user.createdAt ? new Date(user.createdAt).toLocaleDateString("vi-VN") : "—"}</td>
                <td className="px-5 py-3">
                  <div className="flex justify-end gap-1">
                    <button type="button" title={user.disabled ? "Mở khoá" : "Khoá"} aria-label={user.disabled ? "Mở khoá" : "Khoá"} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900" onClick={() => toggle.mutate(user)}>
                      {user.disabled ? <Unlock className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
                    </button>
                    <button type="button" title="Xoá" aria-label="Xoá" className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600" onClick={() => setPending(user)}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmDialog open={Boolean(pending)} title="Xoá người dùng" description={`Xoá “${pending?.name}” và toàn bộ dự án, lịch sử, phong cách?`} confirmLabel="Xoá" destructive loading={remove.isPending} onConfirm={() => pending && remove.mutate(pending.id)} onOpenChange={(open) => { if (!open && !remove.isPending) setPending(null); }} />
    </section>
  );
}

function KeysTab() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["admin-keys"], queryFn: () => apiRequest<{ provider: XProviderId; sorsa: { set: boolean; fromEnv: boolean; hint: string }; twitterapis: { set: boolean; fromEnv: boolean; hint: string } }>("/api/admin/api-keys") });
  const [provider, setProvider] = useState<XProviderId | null>(null);
  const selected = provider ?? query.data?.provider ?? "sorsa";
  const [sorsa, setSorsa] = useState("");
  const [twitterapis, setTwitterapis] = useState("");
  const save = useMutation({
    mutationFn: () => apiRequest("/api/admin/api-keys", {
      method: "PUT",
      body: JSON.stringify({
        provider: selected,
        ...(sorsa.trim() ? { sorsa: sorsa.trim() } : {}),
        ...(twitterapis.trim() ? { twitterapis: twitterapis.trim() } : {}),
      }),
    }),
    onSuccess: () => {
      setSorsa("");
      setTwitterapis("");
      queryClient.invalidateQueries({ queryKey: ["admin-keys"] });
    },
  });
  const options: Array<{ id: XProviderId; title: string; host: string; value: string; setValue: (value: string) => void; placeholder: string; fromEnv: boolean; stored: boolean }> = [
    { id: "sorsa", title: "Sorsa", host: "api.sorsa.io", value: sorsa, setValue: setSorsa, placeholder: query.data?.sorsa.hint || "Nhập Sorsa API key", fromEnv: query.data?.sorsa.fromEnv === true, stored: Boolean(query.data?.sorsa.hint) },
    { id: "twitterapis", title: "TwitterAPIs", host: "api.twitterapis.com", value: twitterapis, setValue: setTwitterapis, placeholder: query.data?.twitterapis.hint || "Nhập TwitterAPIs API key", fromEnv: query.data?.twitterapis.fromEnv === true, stored: Boolean(query.data?.twitterapis.hint) },
  ];

  return (
    <section className="max-w-xl rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="font-semibold">API đọc bài trên X</h2>
      <p className="mt-1 text-xs text-slate-500">Chọn một API cho Khám phá, Radar và ảnh KOL. Ô key để trống thì giữ key đã lưu. Key AI của user vẫn nhập ở Cài đặt.</p>
      <div className="mt-5 space-y-3">
        {options.map((option) => (
          <label key={option.id} className={`block rounded-2xl border p-4 ${selected === option.id ? "border-slate-950" : "border-slate-200"}`}>
            <span className="flex items-start gap-3">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-slate-950" checked={selected === option.id} onChange={() => setProvider(option.id)} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{option.title}</span>
                <span className="mt-0.5 block text-xs text-slate-500">{option.host}{option.fromEnv ? (option.stored ? " · key Admin ưu tiên hơn key môi trường" : " · đang dùng key môi trường") : ""}</span>
                <Input className="mt-3 h-11 rounded-xl font-mono" type="password" placeholder={option.placeholder} value={option.value} onChange={(event) => option.setValue(event.target.value)} autoComplete="off" />
              </span>
            </span>
          </label>
        ))}
      </div>
      {save.error && <p className="mt-4 text-sm text-red-600">{save.error.message}</p>}
      {save.isSuccess && <p className="mt-4 text-sm text-emerald-600">Đã lưu. Khám phá sẽ dùng API đang chọn.</p>}
      <div className="mt-5 flex justify-end"><Button className="rounded-xl bg-slate-950 text-white hover:bg-slate-800" disabled={save.isPending || !query.data} onClick={() => save.mutate()}>{save.isPending ? "Đang lưu..." : "Lưu"}</Button></div>
    </section>
  );
}

function PromptsTab() {
  const queryClient = useQueryClient();
  const empty: Partial<PromptStyle> = { name: "", style: "", style_vi: "", content: "", profileImgUrl: "", isActive: true };
  const [editing, setEditing] = useState<Partial<PromptStyle> | null>(null);
  const [pending, setPending] = useState<PromptStyle | null>(null);
  const query = useQuery({ queryKey: ["admin-prompts"], queryFn: () => apiRequest<{ styles: PromptStyle[] }>("/api/admin/prompt-styles") });
  const save = useMutation({
    mutationFn: async () => {
      if (!editing) return;
      const payload = { name: editing.name || "", style: editing.style || "", style_vi: editing.style_vi || "", content: editing.content || "", profileImgUrl: editing.profileImgUrl || "", isActive: editing.isActive !== false, sourceId: editing.sourceId || undefined };
      if (editing.id) return apiRequest(`/api/admin/prompt-styles/${editing.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      return apiRequest("/api/admin/prompt-styles", { method: "POST", body: JSON.stringify(payload) });
    },
    onSuccess: () => { setEditing(null); queryClient.invalidateQueries({ queryKey: ["admin-prompts"] }); queryClient.invalidateQueries({ queryKey: ["prompt-styles"] }); },
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/admin/prompt-styles/${id}`, { method: "DELETE" }),
    onSuccess: () => { setPending(null); queryClient.invalidateQueries({ queryKey: ["admin-prompts"] }); queryClient.invalidateQueries({ queryKey: ["prompt-styles"] }); },
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/admin/uploads", { method: "POST", body, credentials: "same-origin" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.url !== "string") throw new Error(data.error || "Không thể tải ảnh.");
      return data as { url: string };
    },
    onSuccess: (data) => setEditing((current) => current ? { ...current, profileImgUrl: data.url } : current),
  });
  const openEditor = (style: Partial<PromptStyle>) => { upload.reset(); setEditing(style); };

  return (
    <div className="space-y-6">
      <div className="flex justify-end"><Button type="button" className="rounded-xl bg-slate-950 text-white hover:bg-slate-800" onClick={() => openEditor(empty)}><Plus className="mr-2 h-4 w-4" />Thêm prompt</Button></div>
      <Dialog open={Boolean(editing)} onOpenChange={(open) => { if (!open && !save.isPending && !upload.isPending) setEditing(null); }}>
        <DialogContent
          className="max-h-[85vh] overflow-y-auto rounded-2xl sm:max-w-3xl"
          onFocusOutside={(event) => event.preventDefault()}
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          {editing && (
            <>
              <DialogHeader>
                <DialogTitle>{editing.id ? "Sửa prompt" : "Prompt mới"}</DialogTitle>
                <DialogDescription>Cập nhật ảnh, mô tả và nội dung prompt.</DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 md:grid-cols-[10rem_1fr]">
                <div>
                  <p className="text-sm font-medium">Ảnh đại diện</p>
                  <div
                    className="group relative mt-2 h-28 w-28"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) upload.mutate(file); }}
                  >
                    <div className="pointer-events-none flex h-full w-full items-center justify-center overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-slate-50">
                      <PromptAvatar src={kolAvatarSrc({ profileImgUrl: editing.profileImgUrl, text: editing.content })} name={editing.name || ""} className="grid h-full w-full place-items-center text-2xl font-bold tracking-wide text-slate-400" />
                      <span className={`absolute inset-0 grid place-items-center bg-slate-950/55 text-center text-[11px] font-medium text-white transition ${upload.isPending ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
                        {upload.isPending ? "Đang tải..." : editing.profileImgUrl ? "Đổi ảnh" : "Tải ảnh lên"}
                      </span>
                    </div>
                    <input className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" type="file" accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif" disabled={upload.isPending} onChange={(event) => { const file = event.target.files?.[0]; if (file) upload.mutate(file); event.target.value = ""; }} />
                  </div>
                  <p className="mt-2 text-[11px] leading-4 text-slate-400">JPG, PNG, WEBP, GIF. Tối đa 2MB.</p>
                  {editing.profileImgUrl && <button type="button" className="mt-1 text-[11px] font-medium text-slate-500 hover:text-red-600" onClick={() => setEditing({ ...editing, profileImgUrl: "" })}>Gỡ ảnh</button>}
                  {upload.error && <p className="mt-1 text-xs text-red-600">{upload.error.message}</p>}
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <label className="text-sm font-medium">Tên<Input className="mt-2 rounded-xl" value={editing.name || ""} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></label>
                  <label className="text-sm font-medium">Mô tả (VI)<Input className="mt-2 rounded-xl" value={editing.style_vi || ""} onChange={(event) => setEditing({ ...editing, style_vi: event.target.value })} /></label>
                  <label className="text-sm font-medium md:col-span-2">Mô tả (EN)<Input className="mt-2 rounded-xl" value={editing.style || ""} onChange={(event) => setEditing({ ...editing, style: event.target.value })} /></label>
                  <label className="text-sm font-medium md:col-span-2">Prompt / content<Textarea className="mt-2 min-h-40 rounded-xl" value={editing.content || ""} onChange={(event) => setEditing({ ...editing, content: event.target.value })} /></label>
                </div>
              </div>
              {save.error && <p className="text-sm text-red-600">{save.error.message}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" className="rounded-xl" disabled={save.isPending} onClick={() => setEditing(null)}>Huỷ</Button>
                <Button type="button" className="rounded-xl bg-slate-950 text-white hover:bg-slate-800" disabled={save.isPending || upload.isPending} onClick={() => save.mutate()}>{save.isPending ? "Đang lưu..." : "Lưu"}</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="font-semibold">Danh sách prompt</h2>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {(query.data?.styles || []).map((style) => (
            <article key={style.id} className="flex gap-3 rounded-2xl border border-slate-200 p-4">
              <PromptAvatar src={kolAvatarSrc({ profileImgUrl: style.profileImgUrl, text: style.content })} name={style.name} className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-emerald-100 text-xs font-bold text-emerald-800" />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="truncate text-sm font-semibold">{style.name}</h3>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-500">{style.style_vi || style.style || "Không có mô tả"}</p>
                  </div>
                  <div className="flex gap-1">
                    <button type="button" title="Sửa" className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => openEditor(style)}><Pencil className="h-4 w-4" /></button>
                    <button type="button" title="Xoá" className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => setPending(style)}><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>
              </div>
            </article>
          ))}
          {!query.data?.styles.length && <p className="text-sm text-slate-500">Chưa có prompt.</p>}
        </div>
      </section>
      <ConfirmDialog open={Boolean(pending)} title="Xoá prompt" description={`Xoá “${pending?.name}”?`} confirmLabel="Xoá" destructive loading={remove.isPending} onConfirm={() => pending && remove.mutate(pending.id)} onOpenChange={(open) => { if (!open && !remove.isPending) setPending(null); }} />
    </div>
  );
}
