import { NextResponse } from 'next/server'
// Not lib/supabase-server: that client uses PKCE, whose ?code= links the
// /auth/reset-password page can't read. This one sends #access_token links.
import { supabase } from '@/lib/supabase'
import {
    ValidationError,
    validateRequired,
    validateEmailFormat,
} from '@/lib/validators'
import { checkRateLimit } from '@/lib/rate-limit'

const MAX_REQUESTS_PER_HOUR = 10

/**
 * @swagger
 * /api/auth/forgot-password:
 *   post:
 *     summary: Request a password reset email
 *     description: Emails a password reset link that opens /auth/reset-password. Does not require authentication. The response is the same whether or not the email is registered.
 *     tags:
 *       - Authentication
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 description: User's email address
 *                 example: user@example.com
 *     responses:
 *       200:
 *         description: Request accepted
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: If an account exists for this email, a password reset link has been sent.
 *       400:
 *         description: Bad request - missing or invalid email
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: Invalid email format
 *       429:
 *         description: Too many requests from this IP address in the last hour
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: Failed to send password reset email
 */
export async function POST(request: Request) {
    try {
        const body = await request.json().catch(() => {
            throw new ValidationError('Invalid JSON body', 400)
        })

        const email = typeof body?.email === 'string' ? body.email.trim() : ''

        validateRequired(email, 'email')
        validateEmailFormat(email)

        const rateLimitError = await checkRateLimit(request, 'forgot-password', MAX_REQUESTS_PER_HOUR)
        if (rateLimitError) return rateLimitError

        const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? new URL(request.url).origin

        const { error } = await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: `${siteUrl}/auth/reset-password`,
        })

        if (error) {
            // Status 0 means Supabase was unreachable, whatever the email.
            if (error.status === 0) throw error

            // Other errors (e.g. rate limits) can occur only for registered
            // emails, so returning them would reveal which accounts exist.
            console.error('Forgot password error:', error)
        }

        return NextResponse.json({
            message: 'If an account exists for this email, a password reset link has been sent.',
        })
    } catch (error) {
        if (error instanceof ValidationError) {
            return NextResponse.json({ error: error.message }, { status: error.statusCode })
        }
        console.error('Forgot password error:', error)
        return NextResponse.json({ error: 'Failed to send password reset email' }, { status: 500 })
    }
}
