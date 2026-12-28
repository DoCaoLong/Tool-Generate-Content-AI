import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { providers } from "@/lib/providers";
import type { AiSettings, ApiKeys, Provider } from "@/lib/types";

const VERSION = "v1";

function encryptionKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET phải có ít nhất 32 ký tự.");
  return Buffer.from(hkdfSync("sha256", secret, "", "content-studio:account-ai-keys", 32));
}

// Gắn bản mã với đúng tài khoản và nhà cung cấp, chép sang chỗ khác thì không giải mã được.
function context(userId: string, provider: Provider) {
  return Buffer.from(`${userId}:${provider}`);
}

function encryptKey(value: string, userId: string, provider: Provider) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv).setAAD(context(userId, provider));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

function decryptKey(value: unknown, userId: string, provider: Provider) {
  if (typeof value !== "string") return "";
  const [version, iv, tag, data] = value.split(".");
  if (version !== VERSION || !iv || !tag || !data) return "";
  try {
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"), { authTagLength: 16 }).setAAD(context(userId, provider)).setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    // AUTH_SECRET đã đổi hoặc dữ liệu hỏng: coi như chưa có key để người dùng nhập lại.
    return "";
  }
}

function readSettings(stored: unknown, userId: string): AiSettings {
  const value = (stored && typeof stored === "object" ? stored : {}) as { provider?: unknown; model?: unknown; keys?: Record<string, unknown> };
  const keys: ApiKeys = {};
  for (const provider of providers) {
    const key = decryptKey(value.keys?.[provider], userId, provider);
    if (key) keys[provider] = key;
  }
  return {
    provider: providers.find((provider) => provider === value.provider) || null,
    model: typeof value.model === "string" ? value.model : null,
    keys,
  };
}

export async function readAiSettings(userId: string) {
  if (!ObjectId.isValid(userId)) return null;
  const account = await (await getDb()).collection("users").findOne({ _id: new ObjectId(userId), disabled: { $ne: true } }, { projection: { aiSettings: 1 } });
  return account ? readSettings(account.aiSettings, userId) : null;
}

// Chỉ đổi những key được gửi lên. Key rỗng nghĩa là xoá.
export async function writeAiSettings(userId: string, input: { provider: Provider; model: string; keys: ApiKeys }) {
  if (!ObjectId.isValid(userId)) return null;
  const set: Record<string, unknown> = { "aiSettings.provider": input.provider, "aiSettings.model": input.model, updatedAt: new Date() };
  const unset: Record<string, ""> = {};
  for (const provider of providers) {
    const key = input.keys[provider]?.trim();
    if (key === undefined) continue;
    if (key) set[`aiSettings.keys.${provider}`] = encryptKey(key, userId, provider);
    else unset[`aiSettings.keys.${provider}`] = "";
  }
  const account = await (await getDb()).collection("users").findOneAndUpdate(
    { _id: new ObjectId(userId), disabled: { $ne: true } },
    Object.keys(unset).length ? { $set: set, $unset: unset } : { $set: set },
    { returnDocument: "after", projection: { aiSettings: 1 } },
  );
  return account ? readSettings(account.aiSettings, userId) : null;
}
