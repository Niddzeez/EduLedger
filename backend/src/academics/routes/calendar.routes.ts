import { Router, Request, Response } from "express";

const router = Router();

router.get("/holidays", async (req: Request, res: Response) => {
    const year = typeof req.query.year === "string" ? req.query.year : "";
    const apiKey = process.env.CALENDARIFIC_API_KEY;
    if (!/^\d{4}$/.test(year)) {
        res.status(400).json({ error: "'year' must be a four-digit year" });
        return;
    }
    if (!apiKey) {
        res.json({ holidays: [] });
        return;
    }

    try {
        const upstream = await fetch(
            `https://calendarific.com/api/v2/holidays?api_key=${encodeURIComponent(apiKey)}&country=IN&year=${year}`
        );
        if (!upstream.ok) {
            res.status(502).json({ error: "Holiday provider unavailable" });
            return;
        }
        const data = await upstream.json() as {
            response?: { holidays?: Array<{ name: string; date: { iso: string } }> };
        };
        res.json({
            holidays: (data.response?.holidays ?? []).map((holiday) => ({
                name: holiday.name,
                date: holiday.date.iso,
            })),
        });
    } catch {
        res.status(502).json({ error: "Holiday provider unavailable" });
    }
});

export default router;
