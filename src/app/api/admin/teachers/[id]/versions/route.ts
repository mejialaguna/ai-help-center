import { adminFromCookieHeader } from '@/lib/admin';
import { getDb } from '@/lib/db/client';
import { listTeacherVersions } from '@/lib/teachers/store';
import { uuidSchema } from '@/lib/validation';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** A teacher's saved versions, newest first. Admins only. */
export async function GET(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const id = uuidSchema.safeParse((await context.params).id);
  if (!id.success) {
    return Response.json({ error: 'Invalid request.' }, { status: 400 });
  }
  try {
    const db = await getDb();
    const admin = await adminFromCookieHeader(
      db,
      request.headers.get('cookie'),
    );
    if (!admin) {
      return Response.json({ error: 'Admins only.' }, { status: 403 });
    }
    const versions = await listTeacherVersions(db, id.data);
    return Response.json(
      {
        versions: versions.map((version) => ({
          ...version,
          createdAt: version.createdAt.getTime(),
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    // eslint-disable-next-line no-console -- server log for a failed read
    console.error('Teacher versions read failed', error);
    return Response.json(
      { error: 'The service is not available right now. Try again.' },
      { status: 503 },
    );
  }
}
