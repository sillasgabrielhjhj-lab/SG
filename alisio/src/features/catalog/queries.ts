import "server-only";
import { cache } from "react";
import { db } from "@/server/db";
import { isLiveEnvironment } from "@/server/env";
import type { BannerPlacement, DealCategory } from "@/generated/prisma/enums";

const demo = isLiveEnvironment ? { isDemo: false } : {};
const now = () => new Date();

export const getFeaturedDestinations = cache(() => db.destination.findMany({ where: { active: true, featured: true }, orderBy: { sort: "asc" }, take: 8 }));

export const listDestinations = cache((scope?: "NATIONAL" | "INTERNATIONAL", tag?: string) =>
  db.destination.findMany({ where: { active: true, ...(scope ? { scope } : {}), ...(tag ? { tags: { has: tag } } : {}) }, orderBy: [{ featured: "desc" }, { sort: "asc" }] }),
);

export const getDestination = cache((slug: string) =>
  db.destination.findFirst({
    where: { slug, active: true },
    include: {
      hotels: { where: { active: true, ...demo }, orderBy: { stars: "desc" }, take: 6, include: { rooms: { where: { active: true }, select: { baseRateCents: true } } } },
      activities: { where: { active: true, ...demo }, take: 6 },
      deals: { where: { active: true, ...demo, OR: [{ validUntil: null }, { validUntil: { gt: now() } }] }, take: 4 },
    },
  }),
);

export const getActiveDeals = cache((category?: DealCategory, take = 24) =>
  db.deal.findMany({
    where: { active: true, ...demo, ...(category ? { categories: { has: category } } : {}), AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: now() } }] }, { OR: [{ validUntil: null }, { validUntil: { gt: now() } }] }] },
    include: { destination: { select: { slug: true, name: true, artTheme: true, imageUrl: true } }, coupon: { select: { code: true, active: true } } },
    orderBy: [{ sort: "asc" }, { createdAt: "desc" }],
    take,
  }),
);

export const getDeal = cache((slug: string) =>
  db.deal.findFirst({ where: { slug, active: true, ...demo }, include: { destination: true, hotel: true, activity: true, coupon: { select: { code: true, description: true, active: true, endsAt: true } } } }),
);

export const getBanners = cache((placement: BannerPlacement) =>
  db.banner.findMany({ where: { placement, active: true, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now() } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now() } }] }] }, orderBy: { sort: "asc" }, take: 6 }),
);

export const getHotelBySlug = cache((slug: string) =>
  db.hotel.findFirst({
    where: { slug, active: true, ...demo },
    include: { destination: true, rooms: { where: { active: true }, orderBy: { baseRateCents: "asc" } }, reviews: { where: { status: "PUBLISHED" }, orderBy: { createdAt: "desc" }, take: 10 } },
  }),
);

export const getActivityBySlug = cache((slug: string) =>
  db.activity.findFirst({
    where: { slug, active: true, ...demo },
    include: { destination: true, reviews: { where: { status: "PUBLISHED" }, orderBy: { createdAt: "desc" }, take: 10 }, sessions: { where: { active: true, startsAt: { gt: now() } }, orderBy: { startsAt: "asc" }, take: 1 } },
  }),
);
