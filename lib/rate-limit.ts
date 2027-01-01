import { createHmac } from 'crypto'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

const WINDOW_MS = 60 * 60 * 1000

/**
 * Counts one request for this action and IP address.
 * Returns a 429 response once the hourly limit is passed, otherwise null.
 */
export async function checkRateLimit(
    request: Request,
    action: string,
    maxPerHour: number
): Promise<NextResponse | null> {
    try {
        // Vercel overwrites this header, so clients can't fake it there.
        const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'

        // Keyed, so the stored value can't be traced back to an IP address.
        const key = `${action}:${createHmac('sha256', process.env.DATABASE_URL!).update(ip).digest('hex')}`
        const now = new Date()
        const windowExpiry = new Date(now.getTime() - WINDOW_MS)

        // One statement, so parallel requests can't slip past the limit.
        const [{ count }] = await prisma.$queryRaw<{ count: number }[]>`
            INSERT INTO "public"."Rate_Limits" AS r (key, window_start, count)
            VALUES (${key}, ${now}, 1)
            ON CONFLICT (key) DO UPDATE SET
                count = CASE WHEN r.window_start < ${windowExpiry} THEN 1 ELSE r.count + 1 END,
                window_start = CASE WHEN r.window_start < ${windowExpiry} THEN ${now} ELSE r.window_start END
            RETURNING count`

        if (count === 1) {
            await prisma.rateLimits.deleteMany({ where: { window_start: { lt: windowExpiry } } })
        }

        if (count <= maxPerHour) return null
    } catch (error) {
        // A broken counter must not block real users.
        console.error('Rate limit error:', error)
        return null
    }

    return NextResponse.json(
        { error: 'Too many requests. Please try again later.' },
        { status: 429 }
    )
}
