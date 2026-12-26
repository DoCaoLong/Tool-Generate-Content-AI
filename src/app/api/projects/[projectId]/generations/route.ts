import { z } from "zod";
import { generationInputSchema } from "@/lib/generation-schema";
import { getDb } from "@/lib/mongodb";
import { errorResponse, parseObjectId, requireUser } from "@/lib/server-utils";

type RouteContext = { params: Promise<{ projectId: string }> };

const createSchema = z.object({
  input: generationInputSchema,
  output: z.string().min(1).max(100000),
  truncated: z.boolean().default(false),
});

async function ownedProject(projectId: string, userId: string) {
  const id = parseObjectId(projectId);
  if (!id) return null;
  const db = await getDb();
  const project = await db.collection("projects").findOne({ _id: id, userId });
  return project ? { db, id } : null;
}

export async function GET(_: Request, context: RouteContext) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const project = await ownedProject((await context.params).projectId, auth.user.id);
  if (!project) return errorResponse("Không tìm thấy dự án.", 404);

  const generations = await project.db
    .collection("generations")
    .find({ userId: auth.user.id, projectId: project.id })
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();
  generations.reverse();

  return Response.json({
    generations: generations.map((item) => ({
      id: item._id.toHexString(),
      projectId: project.id.toHexString(),
      input: item.input,
      output: item.output,
      truncated: item.truncated === true,
      createdAt: item.createdAt.toISOString(),
    })),
  });
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const project = await ownedProject((await context.params).projectId, auth.user.id);
  if (!project) return errorResponse("Không tìm thấy dự án.", 404);

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return errorResponse(`Nội dung lưu lịch sử chưa hợp lệ. ${parsed.error.issues[0]?.message || ""}`.trim());

  const createdAt = new Date();
  const result = await project.db.collection("generations").insertOne({
    userId: auth.user.id,
    projectId: project.id,
    ...parsed.data,
    createdAt,
  });
  await project.db.collection("projects").updateOne(
    { _id: project.id, userId: auth.user.id },
    { $set: { updatedAt: createdAt } },
  );

  return Response.json(
    {
      generation: {
        id: result.insertedId.toHexString(),
        projectId: project.id.toHexString(),
        ...parsed.data,
        createdAt: createdAt.toISOString(),
      },
    },
    { status: 201 },
  );
}
