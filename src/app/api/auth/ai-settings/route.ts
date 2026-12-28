import { z } from "zod";
import { readAiSettings, writeAiSettings } from "@/lib/account-ai";
import { providers } from "@/lib/providers";
import { errorResponse, requireUser } from "@/lib/server-utils";
import type { AiSettings, Provider } from "@/lib/types";
import { assertAppRequest } from "@/lib/x-api-guard";

const providerSchema = z.enum(providers as [Provider, ...Provider[]]);

const schema = z.object({
  provider: providerSchema,
  model: z.string().trim().min(1).max(120),
  keys: z.record(providerSchema, z.string().max(1000)).default({}),
});

// Trả key cho đúng chủ tài khoản, vì trình duyệt gọi thẳng nhà cung cấp AI.
function settingsResponse(settings: AiSettings | null) {
  if (!settings) return errorResponse("Tài khoản không hợp lệ.", 401);
  return Response.json(settings, { headers: { "Cache-Control": "no-store" } });
}

export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  return settingsResponse(await readAiSettings(auth.user.id));
}

export async function PUT(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const blocked = assertAppRequest(request);
  if (blocked) return blocked;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse("Cài đặt AI chưa hợp lệ. API key tối đa 1.000 ký tự.");
  return settingsResponse(await writeAiSettings(auth.user.id, parsed.data));
}
