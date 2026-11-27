import { Badge } from "@/components/ui/badge";
import { ITEM_STATUS_LABELS, ORDER_STATUS_LABELS } from "@/features/travel/labels";

export const OrderBadge = ({ status }: { status: string }) => <Badge tone={ORDER_STATUS_LABELS[status]?.tone ?? "neutral"} size="xs">{ORDER_STATUS_LABELS[status]?.label ?? status}</Badge>;
export const ItemBadge = ({ status }: { status: string }) => <Badge tone={ITEM_STATUS_LABELS[status]?.tone ?? "neutral"} size="xs">{ITEM_STATUS_LABELS[status]?.label ?? status}</Badge>;
