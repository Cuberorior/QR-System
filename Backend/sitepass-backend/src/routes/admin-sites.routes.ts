import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/prisma";
import { requireAdmin } from "../middleware/admin-auth";
import { authorizedSiteIds, canAccessSite } from "../utils/admin-access";

const router = Router(); router.use(requireAdmin);
// QR identities are intentionally derived rather than stored as image blobs.  A URL
// based on a site's immutable code is reproducible after a deployment or restart.
function qrConfigurations(siteCode: string) {
  const baseUrl = process.env.FRONTEND_URL?.trim().replace(/\/+$/, "");
  return (["entry", "exit"] as const).map((action) => ({
    action,
    label: action === "entry" ? "Scan to Enter" : "Scan to Exit",
    path: `/verify/${encodeURIComponent(siteCode)}/${action}`,
    url: baseUrl ? `${baseUrl}/verify/${encodeURIComponent(siteCode)}/${action}` : null,
  }));
}
const coordinates = z.object({ latitude: z.number().gte(-90).lte(90), longitude: z.number().gte(-180).lte(180) });
const coordinateValue = z.number().gte(-90).lte(90).nullable().optional();
const longitudeValue = z.number().gte(-180).lte(180).nullable().optional();
const siteFields = z.object({ siteCode: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(191), location: z.string().trim().max(191).optional(), latitude: coordinateValue, longitude: longitudeValue, geofenceRadius: z.number().int().min(10).max(10000).default(100), geofencingEnabled: z.boolean().default(false), isActive: z.boolean().default(true) });
const siteSchema = siteFields.superRefine((site, context) => { if (site.geofencingEnabled && (site.latitude == null || site.longitude == null)) context.addIssue({ code: "custom", path: [site.latitude == null ? "latitude" : "longitude"], message: "Latitude and longitude are required when GPS verification is enabled." }); });
const updateSchema = siteFields.partial().omit({ siteCode: true }).extend({ coordinates: coordinates.optional(), confirmDisableGps: z.boolean().optional(), confirmCoordinates: z.boolean().optional() });
const publicSiteSelect = { id: true, siteCode: true, name: true, location: true, isActive: true, geofencingEnabled: true, geofenceRadius: true, createdAt: true, updatedAt: true } as const;

router.get("/", async (req, res) => { const ids = await authorizedSiteIds(req.admin!.sub, req.admin!.role); const sites = await prisma.constructionSite.findMany({ where: { deletedAt: null, ...(ids ? { id: { in: ids } } : {}) }, select: publicSiteSelect, orderBy: { name: "asc" } }); return res.json({ success: true, sites }); });
router.get("/:siteId/qr-codes", async (req, res) => { const site = await prisma.constructionSite.findFirst({ where: { id: req.params.siteId, deletedAt: null }, select: { id: true, siteCode: true, name: true } }); if (!site) return res.status(404).json({ success: false, message: "Construction site not found." }); if (!(await canAccessSite(req.admin!.sub, req.admin!.role, site.id))) return res.status(403).json({ success: false, message: "You are not authorized to view this site." }); return res.json({ success: true, site, qrCodes: qrConfigurations(site.siteCode) }); });
router.get("/:siteId", async (req, res) => { const site = await prisma.constructionSite.findFirst({ where: { id: req.params.siteId, deletedAt: null }, include: { adminAssignments: { include: { admin: { select: { id: true, fullName: true, email: true, role: true, isActive: true } } } } } }); if (!site) return res.status(404).json({ success: false, message: "Construction site not found." }); if (!(await canAccessSite(req.admin!.sub, req.admin!.role, site.id))) return res.status(403).json({ success: false, message: "You are not authorized to view this site." }); return res.json({ success: true, site: { id: site.id, siteCode: site.siteCode, name: site.name, location: site.location, latitude: site.latitude, longitude: site.longitude, geofenceRadius: site.geofenceRadius, geofencingEnabled: site.geofencingEnabled, isActive: site.isActive, administrators: site.adminAssignments.map((item) => item.admin), qrCodes: qrConfigurations(site.siteCode) } }); });
router.post("/", async (req, res) => { const parsed = siteSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid construction site data.", errors: parsed.error.issues }); try { const site = await prisma.$transaction(async (tx) => { const created = await tx.constructionSite.create({ data: parsed.data, select: publicSiteSelect }); const assignmentCount = await tx.adminSiteAssignment.count({ where: { adminId: req.admin!.sub } }); if (assignmentCount) await tx.adminSiteAssignment.create({ data: { adminId: req.admin!.sub, siteId: created.id } }); await tx.auditLog.create({ data: { actorId: req.admin!.sub, actorType: "ADMINISTRATOR", action: "SITE_CREATED", entityType: "ConstructionSite", entityId: created.id, details: { siteCode: created.siteCode, qrActions: ["ENTRY", "EXIT"] } } }); return created; }); return res.status(201).json({ success: true, site, qrCodes: qrConfigurations(site.siteCode) }); } catch (error) { return res.status(409).json({ success: false, message: "Site code is already registered or site data is invalid." }); } });
router.patch("/:siteId", async (req, res) => { const current = await prisma.constructionSite.findFirst({ where: { id: req.params.siteId, deletedAt: null }, select: { id: true, siteCode: true, latitude: true, longitude: true, geofencingEnabled: true, geofenceRadius: true } }); if (!current) return res.status(404).json({ success: false, message: "Construction site not found." }); if (!(await canAccessSite(req.admin!.sub, req.admin!.role, current.id))) return res.status(403).json({ success: false, message: "You are not authorized to modify this site." }); const parsed = updateSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ success: false, message: "Invalid construction site update.", errors: parsed.error.issues }); if (parsed.data.geofencingEnabled === false && current.geofencingEnabled && parsed.data.confirmDisableGps !== true) return res.status(409).json({ success: false, message: "Explicit confirmation is required before disabling GPS verification." }); const nextGeofencingEnabled = parsed.data.geofencingEnabled ?? current.geofencingEnabled; const nextLatitude = parsed.data.coordinates ? parsed.data.coordinates.latitude : parsed.data.latitude !== undefined ? parsed.data.latitude : current.latitude; const nextLongitude = parsed.data.coordinates ? parsed.data.coordinates.longitude : parsed.data.longitude !== undefined ? parsed.data.longitude : current.longitude; if (nextGeofencingEnabled && (nextLatitude == null || nextLongitude == null)) return res.status(400).json({ success: false, message: "Latitude and longitude are required when GPS verification is enabled." }); const coordinatesChanged = (nextLatitude !== current.latitude) || (nextLongitude !== current.longitude); if (nextGeofencingEnabled && coordinatesChanged && parsed.data.confirmCoordinates !== true) return res.status(409).json({ success: false, message: "Explicit confirmation is required before changing GPS coordinates." }); const data: any = { ...parsed.data }; delete data.confirmDisableGps; delete data.confirmCoordinates; if (parsed.data.coordinates) { data.latitude = parsed.data.coordinates.latitude; data.longitude = parsed.data.coordinates.longitude; delete data.coordinates; } const updated = await prisma.$transaction(async (tx) => { const result = await tx.constructionSite.update({ where: { id: current.id }, data, select: publicSiteSelect }); await tx.auditLog.create({ data: { actorId: req.admin!.sub, actorType: "ADMINISTRATOR", action: "GPS_SETTINGS_CHANGED", entityType: "ConstructionSite", entityId: result.id, details: { siteCode: result.siteCode, previousGeofencingEnabled: current.geofencingEnabled, newGeofencingEnabled: result.geofencingEnabled, previousGeofenceRadius: current.geofenceRadius, newGeofenceRadius: result.geofenceRadius, previousLatitude: current.latitude, newLatitude: nextLatitude, previousLongitude: current.longitude, newLongitude: nextLongitude } } }); return result; }); return res.json({ success: true, site: updated }); });
router.patch("/:siteId/status", async (req, res) => { const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body); if (!parsed.success) return res.status(400).json({ success: false, message: "isActive must be a boolean." }); const site = await prisma.constructionSite.findFirst({ where: { id: req.params.siteId, deletedAt: null }, select: { id: true, siteCode: true } }); if (!site) return res.status(404).json({ success: false, message: "Construction site not found." }); if (!(await canAccessSite(req.admin!.sub, req.admin!.role, site.id))) return res.status(403).json({ success: false, message: "You are not authorized to modify this site." }); const updated = await prisma.$transaction(async (tx) => { const result = await tx.constructionSite.update({ where: { id: site.id }, data: { isActive: parsed.data.isActive }, select: publicSiteSelect }); await tx.auditLog.create({ data: { actorId: req.admin!.sub, actorType: "ADMINISTRATOR", action: parsed.data.isActive ? "SITE_ACTIVATED" : "SITE_DEACTIVATED", entityType: "ConstructionSite", entityId: site.id, details: { siteCode: site.siteCode } } }); return result; }); return res.json({ success: true, site: updated }); });
router.delete("/:siteId", async (req, res) => {
  const site = await prisma.constructionSite.findFirst({ where: { id: req.params.siteId, deletedAt: null }, select: { id: true, siteCode: true, name: true } });
  if (!site) return res.status(404).json({ success: false, message: "Construction site not found." });
  if (!(await canAccessSite(req.admin!.sub, req.admin!.role, site.id))) return res.status(403).json({ success: false, message: "You are not authorized to delete this site." });

  const confirmEmployeeUnassignment = z.object({ confirmEmployeeUnassignment: z.literal(true).optional() }).safeParse(req.body).data?.confirmEmployeeUnassignment === true;
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const [openAttendance, checkedInVisitors, employeeCount] = await Promise.all([
      tx.attendanceRecord.count({ where: { siteId: site.id, status: "OPEN", exitTime: null } }),
      tx.visitorVisit.count({ where: { siteId: site.id, visitStatus: "CHECKED_IN" } }),
      tx.employee.count({ where: { siteId: site.id, archivedAt: null } }),
    ]);
    if (openAttendance || checkedInVisitors || (employeeCount > 0 && !confirmEmployeeUnassignment)) return { deleted: false, openAttendance, checkedInVisitors, employeeCount, confirmationRequired: employeeCount > 0 && !confirmEmployeeUnassignment };

    // QR codes are derived from the site code. Revoking all sessions and hiding
    // the site makes existing printed QR links unusable immediately.
    await tx.verificationSession.deleteMany({ where: { siteId: site.id } });
    await tx.employeeSiteAccess.updateMany({ where: { siteId: site.id, revokedAt: null }, data: { revokedAt: now } });
    await tx.employee.updateMany({ where: { siteId: site.id }, data: { siteId: null } });
    await tx.constructionSite.update({ where: { id: site.id }, data: { isActive: false, deletedAt: now } });
    await tx.auditLog.create({ data: { actorId: req.admin!.sub, actorType: "ADMINISTRATOR", action: "SITE_DELETED", entityType: "ConstructionSite", entityId: site.id, details: { siteCode: site.siteCode, name: site.name, deletedAt: now.toISOString(), employeesUnassigned: employeeCount, qrAccessRevoked: true } } });
    return { deleted: true, employeeCount };
  });

  if (!result.deleted) {
    if (result.confirmationRequired) return res.status(409).json({ success: false, message: `This site has ${result.employeeCount} employee${result.employeeCount === 1 ? "" : "s"}. Confirm deletion to unassign ${result.employeeCount === 1 ? "that employee" : "those employees"} while preserving all historical records.`, employeesUnassigned: result.employeeCount, confirmationRequired: true });
    return res.status(409).json({ success: false, message: `Close ${result.openAttendance} open attendance session${result.openAttendance === 1 ? "" : "s"} and check out ${result.checkedInVisitors} visitor${result.checkedInVisitors === 1 ? "" : "s"} before deleting this site.` });
  }
  return res.json({ success: true, message: `${site.name} was deleted. QR access was revoked and ${result.employeeCount} employee${result.employeeCount === 1 ? " was" : "s were"} unassigned.`, employeesUnassigned: result.employeeCount });
});
export default router;
