// Off-site growth: where the shop should be listed, unique articles for other platforms with a
// verified link back, and whether AI assistants can read and recommend the shop.
import { notFound, redirect } from "next/navigation";
import { project } from "@/lib/projects";
import { currentUser } from "@/lib/server/current-user";
import { role } from "@/lib/auth";
import { q } from "@/lib/db";
import { overview } from "@/lib/offsite/channels";
import * as outreach from "@/lib/offsite/outreach";
import * as ai from "@/lib/offsite/ai-search";
import { OffsiteClient } from "./offsite-client";
import * as backlinks from "@/lib/backlinks";
import { lastLocal } from "@/lib/offsite/local";
import { bingKey } from "@/lib/indexing-auto";

export const dynamic = "force-dynamic";

export default async function OffsiteTab({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { projectId } = await params;
  const { tab = "channels" } = await searchParams;
  const p = project(projectId);
  if (!p) notFound();
  const user = await currentUser();
  if (!user) redirect("/login");
  const r = role(user, projectId);
  const canEdit = r === "admin" || r === "editor";
  const users = q<{ id: number; name: string }>(
    "SELECT id, name FROM users WHERE active=1 AND (is_admin=1 OR id IN (SELECT user_id FROM members WHERE project_id=? AND role='editor')) ORDER BY name", projectId,
  );

  return (
    <div>
      <div className="page-head"><div className="head-title"><h1>حضور بیرون سایت</h1></div></div>
      <p className="page-note">مشتری فقط از گوگل نمی‌آید: موتورهای مقایسه قیمت، بازارهای آنلاین، نقشه‌ها، مقاله در سایت‌های دیگر و پاسخ دستیارهای هوش مصنوعی هم خریدار می‌آورند. این صفحه کارهای لازم برای هر کدام را نشان می‌دهد و آنچه قابل بررسی است را خودش هفتگی بررسی می‌کند.</p>
      <OffsiteClient
        projectId={projectId} domain={p.domain} canEdit={canEdit} initialTab={tab} users={users}
        channels={overview(projectId)} outreach={outreach.list(projectId)} platforms={outreach.PLATFORMS} statusFa={outreach.STATUS_FA}
        targets={outreach.targets(projectId)}
        readiness={ai.readiness(projectId)} checks={ai.checks(projectId)} summary={ai.summary(projectId)} prompts={ai.prompts(p)}
        engines={ai.ENGINES} llms={ai.llmsFile(p)}
        backlinks={{ ...backlinks.summary(projectId), sync: backlinks.lastSync(projectId), hasKey: !!bingKey(projectId) }} local={lastLocal(projectId)}
      />
    </div>
  );
}
