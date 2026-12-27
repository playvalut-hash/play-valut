import { redirect } from "next/navigation";

import { getAdminSession } from "../../../_actions";
import { getPromotionsOverview } from "../../../_promo-actions";
import PromotionsManager from "./promotions-manager";

/** Promotions page — bulk inbox/push/email with delivery stats. */
export default async function PromotionsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  const overview = await getPromotionsOverview(session.id);
  return <PromotionsManager admin={session} initial={overview} />;
}
